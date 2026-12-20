import { posix } from 'node:path'
import { z } from 'zod'
import { ArtifactPath } from '../artifacts/model.js'
import { codeVersion, CodeDocumentConflict, CODE_DOCUMENT_MAX_BYTES } from '../files/code-document.js'
import { 单引号 as quote } from '../remote/ssh.js'
import { reportIndex } from './analysis-reports.js'
import { assetLimit, checkTarget, reportLimit, type RemoteReportTarget } from './remote-report-files.js'

// Only for a user-initiated Python rerun with a configured absolute interpreter.
// Isolated stdlib, no installation, no project imports. Paths and bytes go through stdin.
// Large / unusual trees use the regular SFTP traversal. Never retry an uncertain write.
const helper = String.raw`
import base64, hashlib, json, os, stat, sys, uuid

class Conflict(Exception): pass
class Fallback(Exception): pass

def need(ok):
    if not ok: raise Conflict()

def signature(s):
    return (s.st_dev,s.st_ino,s.st_mode,s.st_size,s.st_mtime_ns,s.st_ctime_ns)

def parent(path):
    fd = os.dup(root)
    try:
        for part in path.split('/')[:-1]:
            child = os.open(part, directory, dir_fd=fd)
            os.close(fd)
            fd = child
        return fd
    except:
        os.close(fd)
        raise

def read(fd,name,limit):
    f = os.open(name,os.O_RDONLY|os.O_NONBLOCK|os.O_NOFOLLOW,dir_fd=fd)
    with os.fdopen(f,'rb') as src:
        s = os.fstat(f)
        need(stat.S_ISREG(s.st_mode) and s.st_size <= limit)
        data = src.read(limit+1)
        need(len(data) == s.st_size and signature(s) == signature(os.stat(name,dir_fd=fd,follow_symlinks=False)))
        return data,s

def load(path,limit):
    fd = parent(path)
    try: return read(fd,os.path.basename(path),limit)
    finally: os.close(fd)

def digest(data): return hashlib.sha256(data).hexdigest()

def replace(q):
    path = q['path']
    name = os.path.basename(path)
    data = base64.b64decode(q['data'],validate=True)
    need(len(data) <= q['limit'] and digest(data) == q['next'])
    fd = parent(path)
    tmp = '.dawn-run-'+uuid.uuid4().hex
    owned = False
    try:
        old,s = read(fd,name,q['limit'])
        mode = s.st_mode & 0o777
        need(digest(old) == q['before'] and q.get('mode',mode) == mode)
        out = os.open(tmp,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600,dir_fd=fd)
        owned = True
        with os.fdopen(out,'wb') as stream:
            stream.write(data)
            stream.flush()
            os.fchmod(out,mode)
            staged = os.fstat(out)
            need(staged.st_size == len(data) and staged.st_mode & 0o777 == mode)
        # Recheck the path and both file identities before committing in this directory.
        need(os.path.realpath(q['root']) == q['root'] and os.path.samestat(os.stat(q['root']),os.fstat(root)))
        now = parent(path)
        try: need(os.path.samestat(os.fstat(now),os.fstat(fd)))
        finally: os.close(now)
        need(signature(staged) == signature(os.stat(tmp,dir_fd=fd,follow_symlinks=False)))
        need(signature(s) == signature(os.stat(name,dir_fd=fd,follow_symlinks=False)))
        os.replace(tmp,name,src_dir_fd=fd,dst_dir_fd=fd)
        owned = False
        return {'saved':q['next']}
    finally:
        try:
            if owned: os.unlink(tmp,dir_fd=fd)
        finally: os.close(fd)

def scan(q):
    ledger,s = load(q['index'],q['limit'])
    result = {'index':base64.b64encode(ledger).decode('ascii'),'mode':s.st_mode & 0o777,'files':[]}
    if 'script' in q:
        result['version'] = digest(load(q['script'],q['scriptLimit'])[0])
    todo = ['results','figures','data/processed']
    budget = 32*1024*1024
    count = 0
    for path in todo:
        try: fd = parent(path+'/child')
        except FileNotFoundError: continue
        try:
            with os.scandir(fd) as entries:
                for entry in entries:
                    if entry.name.startswith('.') or chr(92) in entry.name: continue
                    rel = path+'/'+entry.name
                    if rel == 'results/reports': continue
                    meta = entry.stat(follow_symlinks=False)
                    if stat.S_ISDIR(meta.st_mode):
                        if len(todo) >= 32: raise Fallback()
                        todo.append(rel)
                        continue
                    if not stat.S_ISREG(meta.st_mode) or len(result['files']) >= 512: raise Fallback()
                    size = meta.st_size
                    sha = None
                    if not rel.startswith('data/') and size <= q['assetLimit'] and os.path.splitext(rel)[1].lower() in q['extensions']:
                        count += 1
                        budget -= size
                        if count > 32 or budget < 0: raise Fallback()
                        data,checked = read(fd,entry.name,size)
                        need(signature(meta) == signature(checked))
                        sha = digest(data)
                    result['files'].append([rel,size,int(meta.st_mtime)*1000,sha])
        finally: os.close(fd)
    return result

q = json.load(sys.stdin)
try:
    if sys.version_info < (3,7) or os.name != 'posix': raise Fallback()
    directory = os.O_DIRECTORY|os.O_RDONLY|os.O_NOFOLLOW
    need(os.path.realpath(q['root']) == q['root'])
    root = os.open(q['root'],directory)
    try:
        if q['op'] == 'scan': answer = scan(q)
        elif q['op'] == 'replace': answer = replace(q)
        else: answer = {'ready':True}
    finally: os.close(root)
except Fallback: answer = {'fallback':True}
except (Conflict, FileNotFoundError, NotADirectoryError): answer = {'conflict':True}
print(json.dumps(answer,separators=(',',':')))
`

const hash = z.string().regex(/^[a-f0-9]{64}$/)
const response = z.object({
  index:z.base64(), mode:z.int().min(0).max(0o777), version:hash.optional(),
  files:z.array(z.tuple([ArtifactPath,z.int().nonnegative(),z.int(),hash.nullable()])).max(512),
})
const allowedScript = (path:string) => ArtifactPath.safeParse(path).success && !path.startsWith('data/') && /\.py$/i.test(path)
export const chartExtensions = ['.csv','.tsv','.xlsx','.png','.jpg','.jpeg','.svg','.webp','.gif']
export type RemoteOutput = {stamp:string; size:number; sha256?:string}

export function remoteRunFiles(target:RemoteReportTarget, python:string | undefined) {
  if (!python || !posix.isAbsolute(python)) return
  const cmd=[python,'-I','-S','-B','-c',helper].map(quote).join(' ')
  async function request(body:Record<string,unknown>) {
    checkTarget(target)
    const result=await target.executor.exec(cmd,{
      stdin:Buffer.from(JSON.stringify({...body,root:target.root})),timeoutSec:20,streamLimit:4*1024*1024,
    })
    checkTarget(target)
    if (result.code!==0) throw Error('服务器未能完成文件操作，请检查路径与权限。')
    return JSON.parse(result.stdout) as unknown
  }
  return {
    async available() {
      const value=await request({op:'ready'}).catch(()=>null)
      checkTarget(target)
      return z.object({ready:z.literal(true)}).safeParse(value).success
    },
    async scan(script?:string) {
      if (script && !allowedScript(script)) return
      const value=await request({op:'scan',script,index:reportIndex,limit:reportLimit,scriptLimit:CODE_DOCUMENT_MAX_BYTES,
        assetLimit,extensions:chartExtensions}).catch(()=>null)
      checkTarget(target)
      const parsed=response.safeParse(value)
      if (!parsed.success || (script && !parsed.data.version)) return
      const {index,mode,version}=parsed.data
      const bytes=Buffer.from(index,'base64')
      if(bytes.length>reportLimit) return
      const files=new Map<string,RemoteOutput>()
      for(const [path,size,mtime,sha] of parsed.data.files) {
        if(!/^(results|figures|data\/processed)\//.test(path) || path.startsWith('results/reports/') || files.has(path)) return
        files.set(path,{stamp:size+':'+mtime,size,...(sha ? {sha256:sha} : {})})
      }
      return {original:{bytes,mode},files,version}
    },
    async replace(path:string,bytes:Buffer,before:string,mode?:number) {
      const limit=path===reportIndex ? reportLimit : CODE_DOCUMENT_MAX_BYTES
      if ((path!==reportIndex && !allowedScript(path)) || bytes.length>limit || !hash.safeParse(before).success)
        throw Error('远端文件路径、版本或大小不符合要求。')
      const next=codeVersion(bytes)
      const value=await request({op:'replace',path,limit,mode,before,next,data:bytes.toString('base64')})
      if (z.object({conflict:z.literal(true)}).safeParse(value).success)
        throw new CodeDocumentConflict('远端文件已改变，请重新打开后再保存。')
      if (!z.object({saved:z.literal(next)}).safeParse(value).success)
        throw Error('无法确认远端保存结果，请重新打开文件核对。')
    },
  }
}
