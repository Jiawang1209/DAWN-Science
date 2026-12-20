import {describe, expect, it} from 'vitest'
import {getBuiltinModel} from '@earendil-works/pi-ai/providers/all'
import {streamSimple} from '@earendil-works/pi-ai/compat'
import {normalizeContext, getCurrentTools, Type} from '@earendil-works/pi-ai'
import {projectTools} from '../../src/runtime/tool-demand.js'
import type { AgentSession } from '@earendil-works/pi-coding-agent'
import {quickRequest, isQuickChat, RequestTimer, responsePolicy} from '../../src/runtime/response-latency.js'
import {terminalRequestMessage} from '../../src/terminal/request.js'

const flash = getBuiltinModel('deepseek', 'deepseek-flash')!
const example = normalizeContext({systemPrompt:'rules', tools:[{name:'demo',description:'demo',parameters:Type.Object({})}],
  messages:[{role:'user',content:[{type:'text',text:'你好'}],timestamp:0}]})

it('projects live remote paths into model requests without overwriting history or tools', () => {
  const requests: typeof example[] = []
  const input = normalizeContext({ systemPrompt: 'rules',
    tools: [{name:'bash',description:'shell',parameters:Type.Object({})}],
    messages:[{role:'user',content:'执行命令 pwd',timestamp:0}] })
  const agent = { streamFunction(_model:unknown, ctx:typeof example) { requests.push(ctx) } }
  let cwd = '/work/project'
  responsePolicy({agent} as unknown as AgentSession, '', false, ()=>false, new Set(), undefined,
    { getProject:()=>'/work/project', get:()=>cwd, set:p=>{cwd=p} })
  agent.streamFunction(flash, input)
  cwd = '/tmp'
  agent.streamFunction(flash, input)
  expect(requests[0]!.messages[0]).toMatchObject({content:'rules', sections:{dawnRemotePaths:expect.stringContaining('"cwd":"/work/project"')}})
  expect(requests[1]!.messages[0]).toMatchObject({sections:{dawnRemotePaths:expect.stringContaining('"project":"/work/project","cwd":"/tmp"')}})
  expect(getCurrentTools(requests[1]!.messages)).toEqual(getCurrentTools(input.messages))
  expect(input.messages[0]).not.toHaveProperty('sections.dawnRemotePaths')
})

it.each(['plan','assess'] as const)('isolates a clarification from other calls in the same %s reply', async opening => {
  const deferred:string[]=[]
  const agent = {
    streamFunction(_model:unknown, _ctx:unknown) {},
    async beforeToolCall(_ctx:unknown):Promise<{block:boolean}|undefined>{ return undefined },
  }
  const session = {agent} as unknown as AgentSession
  let planningStarts = 0
  const book = {checklistOpening:opening, goalTool:undefined, beginModelTurn(){}, startPlanning(){planningStarts++}, deferUntilPlanned:(id:string)=>deferred.push(id)}
  responsePolicy(session, '', false, ()=>false, new Set(), ()=>book)
  agent.streamFunction(flash, normalizeContext({
    tools:['ask_user_question','todo_write','read'].map(name=>({name,description:name,parameters:Type.Object({})})),
    messages:[{role:'user',content:'先读取文件，再整理结果',timestamp:1}],
  }))
  expect(planningStarts).toBe(opening==='plan'?1:0)
  const content=['todo_write','ask_user_question','read','ask_user_question'].map((name,i)=>({type:'toolCall',id:String(i),name}))
  for(const toolCall of content){
    const result=await agent.beforeToolCall({assistantMessage:{content},toolCall})
    expect(result?.block).toBe(toolCall.id==='1'?undefined:true)
  }
  expect(deferred).toEqual(['0','2','3'])
  expect(await agent.beforeToolCall({assistantMessage:{content:[content[0]]},toolCall:content[0]})).toBeUndefined()
})

describe('按模型能力选择快速回答', () => {
  it('区分隐藏的模型切换提示和连续用户指令，保留原始提示', () => {
    const change = {role:'custom' as const, customType:'dawn-model-change', display:false, timestamp:1, content:'[system] model changed'}
    const encoded = {role:'user' as const, content:[{type:'text' as const, text:change.content}], timestamp:1}
    const system = {role:'system' as const, content:'rules', timestamp:2}
    const user = {role:'user' as const, content:'你好', timestamp:3}
    const context = normalizeContext({messages:[system,encoded,user]})
    const result = quickRequest(flash, context, {}, [change,system,user])
    expect(result?.context.messages.at(-2)).toEqual(encoded)
    expect(quickRequest(flash, context, {}, [encoded,system,user])).toBeUndefined()
    expect(quickRequest(flash, context, {}, [{...change,customType:'other'},system,user])).toBeUndefined()
    const queued = normalizeContext({messages:[system,user,encoded,user]})
    expect(quickRequest(flash, queued, {}, [user,change,system,user])).toBeUndefined()
  })
  it('指定终端的操作即使正文是问候也保留控制工具', () => {
    const context = normalizeContext({
      tools:['bash','run_code','terminal_list','terminal_execute','load_tools'].map(name=>({name,description:name,parameters:Type.Object({})})),
      messages:[{role:'user',content:terminalRequestMessage('你好','selected-terminal'),timestamp:1}],
    })
    expect(quickRequest(flash,context)).toBeUndefined()
    expect(getCurrentTools(projectTools(context).messages).map(t=>t.name).sort()).toEqual(['load_tools','terminal_execute','terminal_list'])
  })
  const cases = [
    [flash, undefined, {thinking:{type:'disabled'}}],
    [getBuiltinModel('deepseek','deepseek-v4-pro'), undefined, {thinking:{type:'disabled'}}],
    [getBuiltinModel('openai','o3-mini'), 'low', {reasoning:{effort:'low'}}],
    [getBuiltinModel('anthropic','claude-sonnet-4-6'), undefined, {thinking:{type:'disabled'}}],
    [getBuiltinModel('google','gemini-3.1-pro-preview'), 'low', {config:{thinkingConfig:{thinkingLevel:'LOW'}}}],
    [getBuiltinModel('kimi-coding','kimi-for-coding'), 'low', {output_config:{effort:'low'}}],
    [getBuiltinModel('groq','llama-3.1-8b-instant'), undefined, {}],
  ] as const
  for (const [model] of cases) it(model.id+' 编码后也只带本轮选中的工具定义',async()=>{
    const context=normalizeContext({
      tools:['xlsx_read','browser_click','team_create','load_tools'].map(name=>({
        name,description:'schema for '+name,parameters:Type.Object({path:Type.String()}),
      })),
      messages:[{role:'user',content:'看看 Excel',timestamp:0}],
    })
    let payload=''
    const stream=streamSimple({...model,baseUrl:'http://127.0.0.1:1'},projectTools(context),{
      apiKey:'stub',onPayload:p=>{payload=JSON.stringify(p);throw Error('captured')},
    })
    expect((await stream.result()).errorMessage).toContain('captured')
    expect(payload).toContain('xlsx_read')
    expect(payload).toContain('load_tools')
    expect(payload).not.toContain('browser_click')
    expect(payload).not.toContain('team_create')
  })
  for (const [model, effort,expected] of cases) it(model.id+' 在 SDK 编码后只发支持的档位',async()=>{
    const request = quickRequest(model,example,{reasoning:'high',maxTokens:512})!
    expect(request.options.reasoning).toBe(effort)
    expect(request.options.maxTokens).toBe(512)
    expect(getCurrentTools(request.context.messages)).toEqual([])
    let wire:unknown
    // No provider request. Stop each real adapter at its payload callback.
    const stream=streamSimple({...model,baseUrl:'http://127.0.0.1:1'},request.context,{
      ...request.options,apiKey:'stub',onPayload:p=>{wire=p;throw Error('captured')},
    })
    expect((await stream.result()).errorMessage).toContain('captured')
    expect(wire).toMatchObject(expected)
    expect(JSON.stringify(wire)).not.toContain('demo')
    expect(JSON.stringify(wire)).toContain('rules')
    expect(JSON.stringify(wire)).toContain('你好')
  })
  it.each(['你好！','谢谢你','Hi','你是谁？','你觉得这样合理吗？','是的，所以我设置这个白名单限制，你觉得可以吗？'])('普通对话 %s', text => {
    expect(isQuickChat(text)).toBe(true)
  })
  it.each(['好','继续','是的，执行吧','画图','做回归分析，你觉得可以吗？','这个统计模型合理吗？','请查文献，你觉得怎么样？',
    '先检查文件再告诉我这样可以吗？','你觉得删除目录可以吗？','你觉得这段代码可以吗？','/help','你觉得这样可以吗？\n请开始',
    '帮我设置白名单，你觉得可以吗？','解释一下这个结果','明天的天气怎么样？','你好，读取数据','请认真思考，你觉得这样可以吗？'])('保留完整请求 %s', text => {
    expect(isQuickChat(text)).toBe(false)
  })
  it('只改变待发送的这一次请求，保留系统约束、上下文与之后的工具调用', () => {
    const quick = quickRequest(flash,example,{reasoning:'high'})!
    expect(quick.context.messages.at(-1)).toBe(example.messages.at(-1))
    expect(getCurrentTools(example.messages)).toHaveLength(1)
    const user = example.messages.at(-1)!
    for (const messages of [[user,user], [{role:'toolResult' as const,toolName:'read',toolCallId:'t',content:[],isError:false,timestamp:1}],
      [{role:'user' as const,timestamp:1,content:[{type:'text' as const,text:'你好'},{type:'image' as const,mimeType:'image/png',data:'x'}]}]]) {
      expect(quickRequest(flash,normalizeContext({messages}))).toBeUndefined()
    }
  })
})
it('按请求分别记录准备、响应头、首段思考、首段正文与结束，无思考和中止时不捏造时间', () => {
  let now = 100
  const timer = new RequestTimer(()=>now)
  timer.begin()
  now+=20
  timer.send(90,false)
  now+=200
  timer.headers()
  now+=100
  timer.delta('thinking_delta','x')
  now+=60
  timer.delta('thinking_delta','y')
  now+=180
  timer.delta('text_delta','')
  now+=50
  timer.delta('text_delta','z')
  now+=30
  expect(timer.end('stop')).toEqual({tools:90,quick:false,prepareMs:20,headersMs:220,firstThinkingMs:320,firstTextMs:610,totalMs:640,stop:'stop'})
  expect(timer.end('stop')).toBeUndefined()
  timer.send(0,true)
  now+=40
  expect(timer.end('aborted')).toEqual({tools:0,quick:true,prepareMs:0,totalMs:40,stop:'aborted'})
})
