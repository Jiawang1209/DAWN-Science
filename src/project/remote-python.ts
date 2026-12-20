import {randomUUID} from 'node:crypto'
import {posix} from 'node:path'
import {ArtifactPath} from '../artifacts/model.js'
import {codeBytes, codeVersion, CODE_DOCUMENT_MAX_BYTES} from '../files/code-document.js'
import {单引号 as quote} from '../remote/ssh.js'
import {beginRemoteAnalysis, type RemoteAnalysisScope} from './remote-analysis.js'
import {checkTarget} from './remote-report-files.js'

interface ScriptRequest {
  language: string
  inputPaths?: string[] | undefined
  scriptVersion?: string | undefined
  expectedCellId?: string | undefined
  previewOnly?: boolean | undefined
}

function projectScript(root:string, path:string) {
  const relative = posix.relative(root,path)
  return root !== '/' && posix.isAbsolute(path) && posix.normalize(path) === path &&
    /\.py$/i.test(path) && !relative.startsWith('data/') && ArtifactPath.safeParse(relative).success
}

export function isSavedRemotePython(request:ScriptRequest, root:string) {
  return request.language === 'python' && !request.previewOnly && !request.expectedCellId &&
    !!request.scriptVersion && request.inputPaths?.length === 1 && projectScript(root,request.inputPaths[0]!)
}

// Open once, verify the actual bytes that will be executed and keep ordinary script
// imports, argv and __main__. Never interpolate source text into a shell command.
const launcher = [
  'def _dawn_run():',
  '    import sys',
  // -c adds the working directory to the import path. Do not run project
  // modules while checking the saved script. Restore normal script imports below.
  '    prepend = bool(sys.path and sys.path[0] == "")',
  '    if prepend: del sys.path[0]',
  '    import os, hashlib',
  '    path, expected, marker, limit = sys.argv[1:]',
  '    if os.path.realpath(path) != path or not os.path.isfile(path):',
  '        sys.exit("远端脚本路径已变化，请重新打开")',
  '    with open(path, "rb") as f:',
  '        source = f.read(int(limit) + 1)',
  '    if hashlib.sha256(source).hexdigest() != expected:',
  '        sys.exit("远端脚本已变化，请重新打开后再运行")',
  '    print(marker + sys.version.split()[0], file=sys.stderr, flush=True)',
  '    sys.argv[:] = [path]',
  '    if prepend: sys.path.insert(0, os.path.dirname(path))',
  '    ns = vars(sys.modules["__main__"])',
  '    ns.pop("_dawn_run")',
  '    ns.update(__file__=path, __cached__=None)',
  '    exec(compile(source, path, "exec"), ns)',
  '_dawn_run()',
].join('\n')

export function pythonScriptCommand(interpreter:string, path:string, version:string, marker:string) {
  return [interpreter,'-u','-c',launcher,path,version,marker,String(CODE_DOCUMENT_MAX_BYTES)].map(quote).join(' ')
}

interface Run {
  target:RemoteAnalysisScope
  interpreter:string
  path:string
  code:string
  version:string
  runId?:string | undefined
  signal:AbortSignal
  notify:(error?:unknown)=>void
  phase:(stage:'checking'|'executing'|'recording')=>void
  output:(stream:'stdout'|'stderr',text:string)=>void
}

export async function runRemotePython({target,interpreter,path,code,version,runId,signal,notify,phase,output}:Run) {
  checkTarget(target)
  if (!projectScript(target.root,path) || codeVersion(codeBytes(code)) !== version)
    throw Error('脚本路径或版本已变化，请重新打开后再运行')
  signal.throwIfAborted()
  phase('checking')
  const environment:{version?:string} = {}
  const capture = await beginRemoteAnalysis(target,{
    tool:'notebook',language:'python',code,runId,inputPaths:[path],
  },notify,{scriptVersion:version,environment})
  signal.throwIfAborted()
  checkTarget(target)
  const marker = 'DAWN_PYTHON_'+randomUUID()+'='
  phase('executing')
  capture?.dispatched()
  try {
    const result = await target.executor.exec(pythonScriptCommand(interpreter,path,version,marker),{
      cwd:target.cwd ?? target.root,signal,streamLimit:1024*1024,
    })
    const stderr = result.stderr.replace(new RegExp('^'+marker+'([0-9][a-zA-Z0-9.]{0,32})\\r?\\n','m'),
      (_,v:string)=>{environment.version=v;return ''})
    const failed = result.code !== 0 || signal.aborted
    const error = signal.aborted ? '运行已中断' : stderr || (failed ? 'Python '+(result.signal || '退出码 '+(result.code ?? '未知')) : '')
    if (result.stdout) output('stdout',result.stdout)
    if (error) output('stderr',error)
    const text = [result.stdout,error].filter(Boolean).join('\n').trim()
    if (capture) {
      phase('recording')
      await capture.finish({failed,logText:text,reportOutput:failed ? text : result.stdout})
    }
    return {failed,text,reason:failed ? error.slice(0,480) : undefined}
  } catch (err) {
    await capture?.finish({failed:true,logText:String(err)})
    throw err
  }
}
