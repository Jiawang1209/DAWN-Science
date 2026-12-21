import {createHash} from "node:crypto"
import {afterEach, beforeEach, expect, it, vi} from "vitest"
import type { ArtifactExecution } from "../../src/artifacts/model.js"
import { RemoteExecutor } from "../../src/remote/ssh.js"
import { 假口令, 造一台假服务器, 重置假机器 } from "../../src/remote/fake-ssh.js"
import { applyRemoteLayout, previewRemoteLayout } from "../../src/project/remote-layout.js"
import { beginRemoteAnalysis, remoteAnalysisForSession, type RemoteAnalysisScope } from "../../src/project/remote-analysis.js"
import { publishRemoteAnalysis } from "../../src/project/remote-publish.js"
import { publishAnalysis } from "../../src/project/publish-report.js"
import { renderAnalysisSummary } from "../../src/project/analysis-summary.js"
import { readIndex } from "../../src/project/remote-report-files.js"
import { reportIndex, summaryPath } from "../../src/project/analysis-reports.js"

const root = "/home/dawn/demo"
const script = 'analysis/scripts/01_均值.py'
const table = 'results/tables/mean.csv'
const read = async (path:string) => (await executor.readFile(root+'/'+path)).toString()
const write = (path:string, text:string) => executor.writeFile(root+'/'+path,text)
const reply = {model:'test',text:'## 分析方法\n计算三项数据的算术平均值。\n## 结果解读\n均值为 4。\n## 主要结论\n结果与中间一项相同。\n## 局限性\n本例仅作描述性统计。'}
const publish:typeof publishAnalysis = (root,ask,valid) => publishAnalysis(root,ask,valid,async path=>(await renderAnalysisSummary(path,[],true))!)
let executor:RemoteExecutor, target:RemoteAnalysisScope
beforeEach(async()=>{
  重置假机器()
  executor = new RemoteExecutor({config:{host:'h',username:'u',password:假口令},createClient:造一台假服务器})
  await executor.connect()
  await executor.mkdir(root)
  const history = new Map<string,ArtifactExecution>()
  target={executor,root,valid:()=>true,sessionId:'session',projectId:'temp',connectionId:'a',store:{
    putExecution(ex){history.set(ex.id,ex)},execution:(_,id)=>history.get(id),
  }}
})
afterEach(()=>executor.close())
async function init(){
  const plan=await previewRemoteLayout(executor,root)
  expect(plan.enableReports).toBe(true)
  await applyRemoteLayout(executor,root,plan.revision)
  expect((await previewRemoteLayout(executor,root)).enableReports).toBe(false)
}
async function run(toolCallId='tool'){
  await write(script,'print(4)')
  const notify=vi.fn()
  const capture=await beginRemoteAnalysis(target,{tool:'bash',code:JSON.stringify({command:'python3 '+script,description:'计算均值'}),toolCallId},notify)
  capture!.dispatched()
  await write(table,'group,mean\nA,4\n')
  await capture!.finish({failed:false,reportOutput:'mean = 4'})
  expect(notify.mock.calls).toEqual([[]])
}
it('普通目录、未派发的代码、检查操作和非脚本命令不产生步骤', async()=>{
  const request={tool:'run_code',code:'print(4)'}
  expect(await beginRemoteAnalysis(target,request,vi.fn())).toBeUndefined()
  await init()
  expect(await beginRemoteAnalysis(target,{...request,inspection:true},vi.fn())).toBeUndefined()
  expect(await beginRemoteAnalysis(target,{tool:'bash',code:'{"command":"ls"}'},vi.fn())).toBeUndefined()
  await (await beginRemoteAnalysis(target,request,vi.fn()))!.finish({failed:true})
  expect((await readIndex(target))?.index.steps).toHaveLength(0)
})
it('普通项目没有报告索引时仍然核对已保存脚本和待执行代码',async()=>{
  await init()
  await executor.unlink(root+'/'+reportIndex)
  const code='print(4)'
  const request={tool:'notebook',language:'python',code,inputPaths:[root+'/'+script]}
  const runtime={scriptVersion:createHash('sha256').update(code).digest('hex'),environment:{}}
  await write(script,code)
  expect(await beginRemoteAnalysis(target,request,vi.fn(),runtime)).toBeUndefined()
  await expect(beginRemoteAnalysis(target,{...request,code:'print(5)'},vi.fn(),runtime)).rejects.toThrow(/脚本已变化/)
  await write(script,'print(5)')
  await expect(beginRemoteAnalysis(target,request,vi.fn(),runtime)).rejects.toThrow(/脚本已变化/)
  expect(await readIndex(target)).toBeUndefined()
})
it('在服务器项目中生成报告、分步记录及快照，重复生成复用结果，保留人工说明',async()=>{
  await init()
  const original=await read('README.md')+'\n我的笔记\n'
  await write('README.md',original)
  await run()
  const step=(await readIndex(target))!.index.steps[0]!
  expect(step).toMatchObject({title:'均值',outputs:[table],script,attempts:1})
  expect(await remoteAnalysisForSession(target)).toMatchObject({hasProjectAnalysis:true,analysisSteps:[{tool:'tool',script:root+'/'+script,method:'计算均值',summary:'mean = 4'}]})
  expect(await remoteAnalysisForSession({...target,sessionId:'sibling'})).toEqual({hasProjectAnalysis:true,analysisSteps:[]})
  expect(await remoteAnalysisForSession({...target,connectionId:'other'})).toEqual({hasProjectAnalysis:false,analysisSteps:[]})
  expect(await read('README.md')).toBe(original)
  const ask=vi.fn(async()=>reply)
  expect(await publishRemoteAnalysis(target,ask,publish)).toMatchObject({called:true,path:summaryPath})
  expect(await read('README.md')).toContain('我的笔记')
  expect(await read('results/reports/01_均值.md')).toContain('mean = 4')
  expect(await read(summaryPath)).toContain('均值为 4')
  expect(await read('results/reports/assets/'+step.versions![table]+'.csv')).toEqual(await read(table))
  expect((await publishRemoteAnalysis(target,ask,publish)).called).toBe(false)
  expect(ask).toHaveBeenCalledTimes(1)
})
it('模型生成期间改写结果时中止发布，不覆盖 README 和原始记录', async()=>{
  await init()
  await run()
  const original=await read('README.md'), record=await read(reportIndex)
  await expect(publishRemoteAnalysis(target,async()=>{await write(table,'changed');return reply},publish)).rejects.toThrow(/已变化/)
  expect(await read('README.md')).toBe(original)
  expect(await read(reportIndex)).toBe(record)
  await expect(read(summaryPath)).rejects.toThrow()
})
it('并发的内核步骤与脚本互不覆盖，断线后不将记录写入其他项目',async()=>{
  await init()
  const notify=vi.fn()
  const handles=await Promise.all([1,2,3].map(i=>beginRemoteAnalysis(target,{tool:'run_code',code:'print('+i+')',language:'python'},notify)))
  handles.forEach(h=>h!.dispatched())
  await Promise.all(handles.slice(0,2).map(h=>h!.finish({failed:false})))
  target.valid=()=>false
  await handles[2]!.finish({failed:false})
  expect(notify.mock.calls.at(-1)?.[0]).toBeInstanceOf(Error)
  target.valid=()=>true
  expect((await readIndex(target))!.index.steps).toHaveLength(2)
})
it('从旧科研项目单独启用记录，保留自定义说明，拒绝损坏的索引',async()=>{
  await init()
  await executor.unlink(root+'/'+reportIndex)
  await write('AGENTS.md','原项目约定')
  const plan=await previewRemoteLayout(executor,root)
  expect(plan).toMatchObject({missing:[],enableReports:true,instructions:'custom'})
  await applyRemoteLayout(executor,root,plan.revision)
  expect(await read('AGENTS.md')).toBe('原项目约定')
  expect((await readIndex(target))!.index.steps).toEqual([])
  await write(reportIndex,'bad file')
  const conflict=await previewRemoteLayout(executor,root)
  expect(conflict.conflicts).toContain(reportIndex)
  await expect(applyRemoteLayout(executor,root,conflict.revision)).rejects.toThrow()
  expect(await read(reportIndex)).toBe('bad file')
})
it('只识别项目内的脚本绝对路径，既不会重复结算，也不信任被改写的步骤',async()=>{
  await init()
  const request=(path:string)=>({tool:'bash',code:JSON.stringify({command:'python3 "' + path + '"'})})
  expect(await beginRemoteAnalysis(target,request(root+'-other/'+script),vi.fn())).toBeUndefined()
  await write(script,'print(1)')
  const action=await beginRemoteAnalysis(target,request(root+'/'+script),vi.fn())
  action!.dispatched()
  await action!.finish({failed:false,reportOutput:'mean=1'})
  await action!.finish({failed:true})
  const index=(await readIndex(target))!.index
  expect(index.steps).toMatchObject([{script,attempts:1,failed:false}])
  const ask=vi.fn(async()=>reply)
  for(const field of ['pending','summary'] as const){
    await write(reportIndex,JSON.stringify({...index,steps:[{...index.steps[0],[field]:'altered'}]}))
    await expect(publishRemoteAnalysis(target,ask,publish)).rejects.toThrow(/执行历史不符/)
  }
  expect(ask).not.toHaveBeenCalled()
})
it('发布中途替换 README 失败会回滚本批次，重试成功后保留用户内容',async()=>{
  await init()
  await run()
  const original=await read('README.md')
  const before=await read(reportIndex)
  // The in-memory SSH fixture always returns 0644 on lstat, even after fchmod.
  // Mirror writeFileExclusive's 0600 for the two new reports only.
  const stat=executor.lstat.bind(executor)
  vi.spyOn(executor,'lstat').mockImplementation(async path=>{
    const entry=await stat(path)
    return path.startsWith(root+'/results/reports/') && path.endsWith('.md') ? {...entry,mode:0o100600} : entry
  })
  const rename=executor.replaceFileAtomic.bind(executor)
  const spy=vi.spyOn(executor,'replaceFileAtomic').mockImplementation(async(a,b)=>{
    if(b===root+'/README.md')throw Error('interrupted')
    await rename(a,b)
  })
  await expect(publishRemoteAnalysis(target,async()=>reply,publish)).rejects.toThrow(/interrupted/)
  spy.mockRestore()
  expect(await read(reportIndex)).toBe(before)
  expect(await read('README.md')).toBe(original)
  await expect(read(summaryPath)).rejects.toThrow()
  await expect(read('results/reports/01_均值.md')).rejects.toThrow()
  await publishRemoteAnalysis(target,async()=>reply,publish)
  expect(await read(summaryPath)).toContain('均值为 4')
})

it('项目子目录的相对脚本按真实工作目录记录，切换目录后仍能定位原脚本',async()=>{
  await init()
  await write(script,'print(4)')
  await write('01_均值.py','print(99)')
  const cwd=root+'/analysis/scripts'
  const req={tool:'bash',code:JSON.stringify({command:'python3 01_均值.py'}),toolCallId:'first'}
  const inside={...target,cwd}
  const action=await beginRemoteAnalysis(inside,req,vi.fn())
  action!.dispatched()
  await action!.finish({failed:false,reportOutput:'4'})
  expect((await readIndex(target))!.index.steps[0]?.script).toBe(script)
  const result=await remoteAnalysisForSession(target)
  expect(result?.analysisSteps[0]).toMatchObject({script:root+'/'+script,version:expect.stringMatching(/^[a-f0-9]{64}$/)})
  const outside={...target,cwd:root+'-other'}
  expect(await beginRemoteAnalysis(outside,req,vi.fn())).toBeUndefined()
  expect(await beginRemoteAnalysis(inside,{...req,code:JSON.stringify({command:'python3 ../../../other.py'})},vi.fn())).toBeUndefined()
})

it('重跑时不能将远端被改写的待发布内容带入新记录',async()=>{
  await init()
  await run()
  const index=(await readIndex(target))!.index
  index.steps[0]!.pending='篡改的旧步骤'
  await write(reportIndex,JSON.stringify(index))
  await run()
  const step=(await readIndex(target))!.index.steps[0]!
  expect(step.pending).not.toContain('篡改的旧步骤')
  expect(step.pending).toContain('mean = 4')
})

it('重算上游结果表后，已声明使用旧版本的下游步骤必须更新，禁止生成过期结论',async()=>{
  await init()
  await run()
  const consume=async()=>{
    const handle=await beginRemoteAnalysis(target,{
      tool:'run_code',language:'python',code:'# 汇总结果\nprint("ok")',inputPaths:[table],toolCallId:'downstream',
    },vi.fn())
    handle!.dispatched()
    await handle!.finish({failed:false,reportOutput:'ok'})
  }
  await consume()
  const producer=await beginRemoteAnalysis(target,{tool:'bash',code:JSON.stringify({command:'python3 '+script})},vi.fn())
  producer!.dispatched()
  await write(table,'group,mean\nA,7\n')
  await producer!.finish({failed:false,reportOutput:'mean = 7'})
  const steps=(await remoteAnalysisForSession(target))!.analysisSteps
  expect(steps).toHaveLength(2)
  expect(steps[1]).toMatchObject({stale:true,dependencies:[steps[0]!.execution]})
  const ask=vi.fn(async()=>reply)
  await expect(publishRemoteAnalysis(target,ask,publish)).rejects.toThrow(/上游数据版本/)
  expect(ask).not.toHaveBeenCalled()
  await consume()
  expect((await remoteAnalysisForSession(target))!.analysisSteps[1]?.stale).toBe(false)
})

it('核对脚本与输出并行，同一份脚本只读一次',async()=>{
  await init()
  await write(script,'print(1)')
  const stat=vi.spyOn(executor,'lstat')
  const readSpy=vi.spyOn(executor,'readFileBounded')
  const scan=executor.readdir.bind(executor)
  let started=false
  vi.spyOn(executor,'readdir').mockImplementation(async path=>{
    if(path===root+'/results') started=stat.mock.calls.some(([p])=>p===root+'/'+script)
    return scan(path)
  })
  const h=await beginRemoteAnalysis(target,{tool:'notebook',language:'python',code:'print(1)',inputPaths:[root+'/'+script]},vi.fn())
  expect(started).toBe(true)
  expect(readSpy.mock.calls.filter(([p])=>p===root+'/'+script)).toHaveLength(1)
  expect(h).toBeDefined()
})

it('远端脚本直接重跑保留历史，提前送出输出，等待报告记录落盘',async()=>{
  const {runRemotePython}=await import('../../src/project/remote-python.js')
  await init()
  await run()
  const code='print(6)\n'
  await write(script,code)
  const exec=vi.spyOn(executor,'exec').mockImplementation(async(cmd,opts)=>{
    expect(opts?.cwd).toBe(root)
    expect(cmd).toContain("'/bin/python3'")
    await write(table,'group,mean\nA,6\n')
    return {stdout:'6\n',stderr:'',code:0}
  })
  const seen:string[]=[]
  const request={target,path:root+'/'+script,interpreter:'/bin/python3',code,
    version:(await import('node:crypto')).createHash('sha256').update(code).digest('hex'),
    signal:new AbortController().signal,notify:vi.fn(),phase:(s:string)=>seen.push(s),output:(stream:string,text:string)=>seen.push(stream+':'+text.trim())}
  await expect(runRemotePython(request)).resolves.toMatchObject({failed:false})
  expect(seen).toEqual(['checking','executing','stdout:6','recording'])
  expect((await remoteAnalysisForSession(target))?.analysisSteps).toMatchObject([{attempts:2,version:request.version,failed:false,outputs:[table]}])
  await expect(runRemotePython({...request,version:'0'.repeat(64)})).rejects.toThrow()
  await expect(runRemotePython({...request,path:'/home/other/demo.py'})).rejects.toThrow()
  await write(script,'print(99)')
  await expect(runRemotePython(request)).rejects.toThrow()
  expect(exec).toHaveBeenCalledTimes(1)
})

it('取消或校验失败时不转交内核重试，脚本失败时保持错误状态',async()=>{
  const {runRemotePython}=await import('../../src/project/remote-python.js')
  await init()
  const code='raise ValueError("test")'
  const version=(await import('node:crypto')).createHash('sha256').update(code).digest('hex')
  await write(script,code)
  const exec=vi.spyOn(executor,'exec').mockResolvedValue({code:1,stdout:'',stderr:'ValueError: test'})
  const request={target,interpreter:'python3',path:root+'/'+script,version,code,
    notify:vi.fn(),phase:vi.fn(),output:vi.fn()}
  await expect(runRemotePython({...request,signal:AbortSignal.abort()})).rejects.toThrow()
  expect(exec).not.toHaveBeenCalled()
  const signal=new AbortController().signal
  await expect(runRemotePython({...request,signal})).resolves.toMatchObject({failed:true,reason:'ValueError: test'})
  expect(exec).toHaveBeenCalledTimes(1)
  expect(request.output).toHaveBeenCalledWith('stderr','ValueError: test')
  expect((await remoteAnalysisForSession(target))?.analysisSteps).toMatchObject([{failed:true,attempts:1,version}])
})

it('图形进入服务器会话的产出记录，保留项目内路径、工具 ID 和绝对脚本路径',async()=>{
  await init()
  await write(script,'print(4)')
  const capture=await beginRemoteAnalysis(target,{tool:'bash',code:JSON.stringify({command:'python3 '+script}),toolCallId:'plot-id'},vi.fn())
  capture!.dispatched()
  const path='figures/样本 PCA.svg'
  await write(path,'<svg xmlns="http://www.w3.org/2000/svg"/>')
  await capture!.finish({failed:false})
  expect((await remoteAnalysisForSession(target))?.analysisSteps).toMatchObject([
    {tool:'plot-id',outputs:[path],script:root+'/'+script},
  ])
  expect((await remoteAnalysisForSession({...target,sessionId:'another'}))?.analysisSteps).toEqual([])
})

it('同一远端分析步骤重跑后保留原调用和最近调用',async()=>{
  await init()
  await run('first')
  await run('retry')
  expect((await remoteAnalysisForSession(target))?.analysisSteps).toMatchObject([
    {tool:'first',latestTool:'retry',attempts:2}
  ])
})
