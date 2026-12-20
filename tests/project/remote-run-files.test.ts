import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { codeVersion, CodeDocumentConflict } from '../../src/files/code-document.js'
import type { RemoteExecutor, ExecOptions } from '../../src/remote/ssh.js'
import { reportIndex } from '../../src/project/analysis-reports.js'
import { remoteRunFiles } from '../../src/project/remote-run-files.js'

const python = execFileSync('python3',['-c','import sys;print(sys.executable)'],{encoding:'utf8'}).trim()
const script = "analysis/scripts/例 ' 1.py"
const table = 'results/tables/mean.csv'
const scriptBytes=Buffer.from('print(123)\n')
const index=Buffer.from('{"version":1,"steps":[]}\n')
const exec=vi.fn(async (cmd:string, options:ExecOptions={})=>{
  const r=spawnSync('/bin/bash',['-c',cmd],{input:options.stdin,encoding:'utf8',maxBuffer:5*1024*1024})
  if(r.error) throw r.error
  return {code:r.status??1,stdout:r.stdout,stderr:r.stderr}
})
let root:string
const target=()=>({root,connectionId:'server',valid:()=>true,executor:{exec} as unknown as RemoteExecutor})
const files=()=>remoteRunFiles(target(),python)!
beforeEach(async()=>{
  exec.mockClear()
  root=await realpath(await mkdtemp(join(tmpdir(),"dawn test ' ")))
  for (const dir of ['analysis/scripts','results/tables','results/reports','data/raw','data/processed'])
    await mkdir(join(root,dir),{recursive:true})
  await writeFile(join(root,script),scriptBytes)
  await writeFile(join(root,reportIndex),index)
  await writeFile(join(root,table),'4,6')
})
afterEach(async()=>{await rm(root,{recursive:true,force:true})})

it('one bounded request reads the current ledger and computes remote hashes without returning data',async()=>{
  await writeFile(join(root,'data/raw/private.csv'),'private')
  await writeFile(join(root,'data/processed/count.csv'),'processed')
  await writeFile(join(root,'results/reports/old.csv'),'old report')
  const snap=await files().scan(script)
  expect(exec).toHaveBeenCalledTimes(1)
  expect(snap?.original.bytes).toEqual(index)
  expect(snap?.version).toEqual(codeVersion(scriptBytes))
  expect(snap?.files.get(table)?.sha256).toBe(codeVersion(Buffer.from('4,6')))
  expect([...snap!.files.keys()].sort()).toEqual(['data/processed/count.csv',table])
  expect(snap?.files.get('data/processed/count.csv')?.sha256).toBeUndefined()
  const out=(await exec.mock.results[0]!.value).stdout
  for (const data of ['private','4,6','old report','print(123)']) expect(out).not.toContain(data)
  await writeFile(join(root,table),'4,7')
  expect((await files().scan())?.files.get(table)?.sha256).not.toBe(snap?.files.get(table)?.sha256)
})

it('preserves permissions, checks versions and never embeds file bytes in the command',async()=>{
  const file=join(root,script)
  await chmod(file,0o751)
  const replacement=Buffer.from('print("unique test source")\n')
  await files().replace(script,replacement,codeVersion(scriptBytes))
  expect(await readFile(file)).toEqual(replacement)
  expect((await stat(file)).mode & 0o777).toBe(0o751)
  expect(exec.mock.calls[0]![0]).not.toContain(replacement.toString('base64'))
  await expect(files().replace(script,scriptBytes,codeVersion(scriptBytes))).rejects.toBeInstanceOf(CodeDocumentConflict)
  expect(await readFile(file)).toEqual(replacement)
  expect(await readdir(join(root,'analysis/scripts'))).toEqual(["例 ' 1.py"])
  await chmod(join(root,reportIndex),0o600)
  await expect(files().replace(reportIndex,Buffer.from('other'),codeVersion(index),0o644)).rejects.toThrow()
  expect(await readFile(join(root,reportIndex))).toEqual(index)
})

it('does not follow links or write after a connection change, and fails closed on ambiguous writes',async()=>{
  await symlink(join(root,script),join(root,'alias.py'))
  await expect(files().replace('alias.py',index,codeVersion(scriptBytes))).rejects.toThrow()
  await expect(files().replace('../unknown.py',index,codeVersion(scriptBytes))).rejects.toThrow()
  expect(await readFile(join(root,script))).toEqual(scriptBytes)
  const stale=remoteRunFiles({...target(),valid:()=>false},python)!
  await expect(stale.replace(script,index,codeVersion(scriptBytes))).rejects.toThrow()
  exec.mockClear()
  exec.mockRejectedValueOnce(Error('disconnect'))
  await expect(files().replace(script,index,codeVersion(scriptBytes))).rejects.toThrow()
  expect(exec).toHaveBeenCalledTimes(1)
})

it('falls back before any write on unsupported servers and oversized trees',async()=>{
  expect(remoteRunFiles(target(),undefined)).toBeUndefined()
  expect(remoteRunFiles(target(),'python3')).toBeUndefined()
  exec.mockResolvedValueOnce({code:127,stdout:'',stderr:'no python'})
  expect(await files().available()).toBe(false)
  for(let i=0;i<33;i++)await writeFile(join(root,'results/tables/'+i+'.csv'),'x')
  expect(await files().scan(script)).toBeUndefined()
})

it('records real before/after fingerprints and replaces only the current ledger in three requests',async()=>{
  const {beginRemoteAnalysis}=await import('../../src/project/remote-analysis.js')
  const scope={...target(),python,projectId:'p',sessionId:'s',store:{putExecution:vi.fn(),execution:vi.fn()}}
  const notify=vi.fn()
  const open=()=>beginRemoteAnalysis(scope,{tool:'notebook',language:'python',code:scriptBytes.toString(),inputPaths:[join(root,script)]},notify,
    {scriptVersion:codeVersion(scriptBytes),environment:{version:'3.10.12'}})
  const run=await open()
  run!.dispatched()
  await writeFile(join(root,table),'4,7')
  await run!.finish({failed:false,reportOutput:'7'})
  expect(notify.mock.calls).toEqual([[]])
  expect(exec).toHaveBeenCalledTimes(3)
  const saved=JSON.parse(await readFile(join(root,reportIndex),'utf8'))
  expect(saved.steps[0]).toMatchObject({attempts:1,script,environment:'Python · 3.10.12',outputs:[table]})
  await writeFile(join(root,script),'print(999)\n')
  await expect(open()).rejects.toThrow(/脚本已变化/)
})

it('reads the ledger again under the project lock, retaining changes made while the script ran',async()=>{
  const {beginRemoteAnalysis}=await import('../../src/project/remote-analysis.js')
  const other='analysis/scripts/other.py'
  await writeFile(join(root,other),'print(7)')
  const history=new Map<string,import('../../src/artifacts/model.js').ArtifactExecution>()
  const scope={...target(),python,projectId:'p',sessionId:'s',store:{
    putExecution(ex:import('../../src/artifacts/model.js').ArtifactExecution){history.set(ex.id,ex)},
    execution(_project:string,id:string){return history.get(id)},
  }}
  const notify=vi.fn()
  const start=(path:string,code:string)=>beginRemoteAnalysis(scope,
    {tool:'notebook',language:'python',code,inputPaths:[join(root,path)]},notify)
  const first=await start(script,scriptBytes.toString())
  const second=await start(other,'print(7)')
  first!.dispatched()
  second!.dispatched()
  await Promise.all([first!.finish({failed:false,reportOutput:'123'}),second!.finish({failed:false,reportOutput:'7'})])
  expect(notify.mock.calls).toEqual([[],[]])
  const state=JSON.parse(await readFile(join(root,reportIndex),'utf8'))
  expect(state.steps).toHaveLength(2)
  expect(state.steps).toEqual(expect.arrayContaining([expect.objectContaining({script}),expect.objectContaining({script:other})]))
})

it('ignores an unrelated Python module in the project, and refuses to replace through a linked directory',async()=>{
  await writeFile(join(root,'json.py'),'raise RuntimeError("no project imports")')
  expect(await files().available()).toBe(true)
  await symlink(join(root,'analysis/scripts'),join(root,'linked'))
  await expect(files().replace("linked/例 ' 1.py",Buffer.from('other'),codeVersion(scriptBytes))).rejects.toThrow()
  expect(await readFile(join(root,script))).toEqual(scriptBytes)
})

it('never overwrites an external edit made between reading the analysis ledger and committing it',async()=>{
  const {beginRemoteAnalysis}=await import('../../src/project/remote-analysis.js')
  const scope={...target(),python,projectId:'p',sessionId:'s',store:{putExecution:vi.fn(),execution:vi.fn()}}
  const notify=vi.fn()
  const run=await beginRemoteAnalysis(scope,{tool:'notebook',language:'python',code:scriptBytes.toString(),inputPaths:[join(root,script)]},notify)
  const normal=exec.getMockImplementation()!
  const external='{"version": 1, "steps": []}\n'
  exec.mockImplementationOnce(normal).mockImplementationOnce(async(cmd,options)=>{
    await writeFile(join(root,reportIndex),external)
    return normal(cmd,options)
  })
  run!.dispatched()
  await run!.finish({failed:false,reportOutput:'123'})
  expect(notify).toHaveBeenCalledWith(expect.any(CodeDocumentConflict))
  expect(await readFile(join(root,reportIndex),'utf8')).toBe(external)
  expect(exec).toHaveBeenCalledTimes(3)
})

it('uses the same size limits for report updates and refuses out-of-scope inputs',async()=>{
  const batch=files()
  await expect(batch.replace(reportIndex,Buffer.alloc(2*1024*1024+1),codeVersion(index))).rejects.toThrow()
  await expect(batch.replace('data/raw/should-not-edit.py',scriptBytes,codeVersion(index))).rejects.toThrow()
  expect(await batch.scan('data/raw/never-read.py')).toBeUndefined()
  expect(exec).not.toHaveBeenCalled()
})
