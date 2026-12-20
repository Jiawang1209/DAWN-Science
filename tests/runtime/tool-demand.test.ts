import {getCurrentTools,normalizeContext,Type,type Message} from '@earendil-works/pi-ai'
import {describe,expect,it} from 'vitest'
import {projectTools,createLoadTools} from '../../src/runtime/tool-demand.js'

const names = ['read','write','edit','bash','run_code','openalex_search','crossref_search','geo_search','uniprot_search','sra_save','browser_click','browser_open','docx_read','pdf_create','xlsx_read','pptx_create','team_create','list_subagents','subagent','start_science_batch','terminal_execute','memory_list','use_skill','ask_user_question','get_analysis_route','update_analysis_route','db__query','custom_example','load_tools']
it('projects only the goal operation authorized by the host regardless of message text', () => {
  const tools = ['create_goal','report_goal','todo_write'].map(name => ({name, description:name, parameters:Type.Object({})}))
  const project = (text:string,live?:'create_goal'|'report_goal') => getCurrentTools(projectTools(normalizeContext({
    tools, systemPrompt:'rules', messages:[user(text)],
  }), new Set(), live).messages).map(t=>t.name)
  expect(project('任何自然语言', 'create_goal')).toEqual(['create_goal','todo_write'])
  expect(project('create_goal', 'report_goal')).toEqual(['report_goal','todo_write'])
  expect(project('/goal 引用 report_goal create_goal')).toEqual(['todo_write'])
})
it('only projects a scope reminder during a host-authorized human investigation', () => {
  const tools = ['read','create_goal'].map(name=>({name, description:name, parameters:Type.Object({})}))
  const result:Message = {role:'toolResult', toolName:'read', toolCallId:'1', content:[{type:'text',text:'tool content'}],isError:false,timestamp:2}
  const ctx=normalizeContext({tools,systemPrompt:'rules', messages:[user('修复工程'),result]})
  expect(projectTools(ctx).messages.at(-1)).toEqual(result)
  const prompt=projectTools(ctx,new Set(),'create_goal').messages.at(-1)
  expect(prompt?.role).toBe('system')
  expect(prompt?.content).toContain('create_goal')
  expect(prompt?.content).not.toContain('tool content')
  expect(ctx.messages.at(-1)).toEqual(result)
})
const tools = names.map(name=>({name,description:name,parameters:Type.Object({})}))
const user = (content:string):Message=>({role:'user',content,timestamp:1})
describe('checklist timing', () => {
  const tools = ['read','write','bash','load_tools','todo_write','create_goal','report_goal','ask_user_question']
    .map(name=>({ name,description:name,parameters:Type.Object({}) }))
  const result = (toolName:string,isError=false): Message => ({
    role:'toolResult', toolCallId:toolName, toolName, isError, timestamp:2, content:[{type:'text',text:'私有内容'}],
  })
  const request = (...messages:Message[]) => normalizeContext({tools,systemPrompt:'rules', messages:[user('按刚才的方案做，先读文件再写入结果并测试'), ...messages]})
  const hint = (...messages:Message[]) => {
    const last=projectTools(request(...messages)).messages.at(-1)
    return last?.role==='system' ? last.content : ''
  }
  it('keeps execution available with or without a goal so a simple operation can skip the list', () => {
    for (const goal of ['create_goal', 'report_goal', undefined] as const) {
      const tools = getCurrentTools(projectTools(request(),new Set(),goal).messages).map(t => t.name)
      expect(tools).toEqual(expect.arrayContaining(['read','write','bash','todo_write']))
      expect(tools.filter(t => t.endsWith('_goal'))).toEqual(goal ? [goal] : [])
    }
  })
  it('marks the first accepted checklist as the end of planning only for the next request', () => {
    const list = {...result('todo_write'), details:{initialChecklist:true}} as Message
    const next = (...messages: Message[]) => JSON.stringify(projectTools(request(...messages),new Set(),'create_goal').messages)
    expect(next(list)).toContain('清单规划已结束')
    expect(next(list)).toContain('仅要求方案')
    expect(next(list)).not.toContain('尚未创建持续目标')
    expect(next({...list,isError:true} as Message)).not.toContain('清单规划已结束')
    expect(next(result('todo_write'))).not.toContain('清单规划已结束')
    expect(next(list,result('read'))).not.toContain('清单规划已结束')
    expect(next({...result('read'),details:{initialChecklist:true}} as Message)).not.toContain('清单规划已结束')
  })

  it('separates planning from actual work and never adds unavailable tools or authority', () => {
    for (const goal of ['create_goal','report_goal',undefined] as const) {
      const ctx = request()
      const first = projectTools(ctx,new Set(),goal,'plan')
      const names = getCurrentTools(first.messages).map(t=>t.name)
      expect(names).toContain('todo_write')
      expect(names).toContain('ask_user_question')
      expect(names).not.toContain('load_tools')
      expect(names.filter(n=>!['todo_write','ask_user_question',goal].includes(n))).toEqual([])
      const description = getCurrentTools(first.messages).find(t => t.name === 'todo_write')!.description
      expect(description).toContain('独立核对')
      expect(description).toContain('短句')
      expect(description).toContain('20 字')
      expect(description).toContain('不写参数')
      expect(description).not.toContain('load_tools')
      expect(JSON.stringify(first)).toContain('单独调用 todo_write')
      expect(getCurrentTools(ctx.messages)).toHaveLength(tools.length)
      const next = projectTools(request(result('todo_write')),new Set(),goal)
      expect(getCurrentTools(next.messages).map(t=>t.name)).toEqual(expect.arrayContaining(['read','write','bash']))
    }
    const narrow = normalizeContext({ tools, messages:[user('核对文件，再提交结果')] })
    const namesAfter = (opening?: 'plan' | 'assess') =>
      getCurrentTools(projectTools(narrow,new Set(),undefined,opening).messages).map(t=>t.name)
    expect(namesAfter('plan')).not.toContain('load_tools')
    expect(namesAfter('assess')).toContain('load_tools')
    expect(namesAfter('assess')).toContain('ask_user_question')
    expect(namesAfter()).toContain('load_tools')
    const bare = normalizeContext({tools:tools.filter(t=>t.name==='read'),messages:[user('读取文件')]})
    expect(getCurrentTools(projectTools(bare,new Set(),undefined,'plan').messages).map(t=>t.name)).toEqual(['read'])
    const skip = projectTools(request(result('read'),result('read')),new Set(),'create_goal','omit')
    expect(getCurrentTools(skip.messages).map(t=>t.name)).toContain('read')
    expect(getCurrentTools(skip.messages).map(t=>t.name)).not.toContain('todo_write')
    expect(JSON.stringify(skip)).not.toContain('已取得初步结果')
  })
  it('reassesses ordinary work after discovery or a file change without enabling a goal',()=>{
    expect(hint(result('read'))).toBe('')
    expect(hint(result('read'),result('load_tools'),result('read',true))).toBe('')
    const discovered = hint(result('read'),result('read'))
    expect(discovered).toContain('todo_write')
    expect(discovered).not.toMatch(/私有内容|create_goal|report_goal/)
    expect(hint(result('write'))).toContain('todo_write')
    expect(hint(result('todo_write'),result('read'),result('write'))).toBe('')
    expect(hint(result('todo_write'),user('继续处理'),result('read'),result('read'))).toContain('todo_write')
    expect(hint(result('read'),result('read'),user('简单解释一下'))).toBe('')
    const toolsOffered=getCurrentTools(projectTools(request(result('read'),result('read'))).messages)
    expect(toolsOffered.map(t=>t.name)).not.toContain('create_goal')
  })
  it('prompts once at the first threshold even if multiple results arrive together', () => {
    const nextBatch: Message = {
      role: 'assistant', content: [], timestamp: 3, api: 'openai-completions', provider: 'openai',
      model: 'mock', stopReason: 'toolUse',
      usage: {
        input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    }
    expect(hint(result('write'), nextBatch, result('read'))).toBe('')
    expect(hint(result('read'), result('read'), nextBatch, result('write'))).toBe('')
    expect(hint(result('read'), nextBatch, result('read'), result('read'))).toContain('todo_write')
    expect(hint(result('todo_write', true), result('read'), result('read'))).toContain('todo_write')
  })
})
const context = (...messages:Message[])=>normalizeContext({tools,systemPrompt:'rules',messages})
const request = (...messages:Message[])=>getCurrentTools(projectTools(context(...messages)).messages).map(t=>t.name)
it.each([
  ['读取数据做回归分析','read run_code'],
  ['帮我找几篇文献，导出为 PPT','openalex_search crossref_search pptx_create'],
  ['在 GEO 查一个数据集','geo_search'],
  ['用浏览器打开网页','browser_click browser_open'],
  ['把 Word 表格转成 Excel','docx_read xlsx_read'],
  ['用终端执行命令','terminal_execute'],
  ['让子智能体做文献检索','list_subagents subagent openalex_search crossref_search'],
  ['创建团队并启动科研批次','team_create start_science_batch'],
  ['记忆和技能','memory_list use_skill'],
  ['请向我提问，确认分析路线','ask_user_question get_analysis_route update_analysis_route'],
  ['请使用 db__query','db__query'],
  ['请使用 custom_example','custom_example'],
  ['请解释相关性是什么意思',''],
])('仅提供所需能力 %s',(text,expected)=>{
  expect(request(user(text)).sort()).toEqual([...expected.split(' ').filter(Boolean),'load_tools'].sort())
})
it('只从本轮成功的加载记录补充能力，不执行工具，也不改变原始注册',async()=>{
  const loader=createLoadTools(()=>names)
  const output=await loader.execute('t',{groups:['slides']})
  const loaded:Message={role:'toolResult',toolName:'load_tools',toolCallId:'t',content:output.content,details:output.details,isError:false,timestamp:2}
  const start=user('请查询文献')
  const ctx=context(start,loaded)
  expect(request(start,loaded)).toContain('pptx_create')
  expect(request(start,{...loaded,isError:true})).not.toContain('pptx_create')
  expect(request(start,{...loaded,toolName:'read'})).not.toContain('pptx_create')
  expect(request(start,loaded,user('整理 Excel'))).toEqual(['xlsx_read','load_tools'])
  expect(request(start,loaded,user('继续'))).toContain('pptx_create')
  expect(getCurrentTools(ctx.messages)).toHaveLength(names.length)
  expect((await loader.execute('t',{groups:['missing']})).isError).toBe(true)
})
it('不从旧工具增量复活已经移除的工具',()=>{
  const added=tools.find(t=>t.name==='read')!
  const ctx=context({role:'system',content:'keep',toolsRemoved:[{name:added.name}],timestamp:0},user('读取文件'))
  const projected=projectTools(ctx)
  expect(getCurrentTools(projected.messages).map(t=>t.name)).not.toContain('read')
  expect(projected.messages[1]?.content).toBe('keep')
})
it('方案审批仅保留已授权的工具，不能靠名称或补载记录带入写工具',()=>{
  const ctx=normalizeContext({tools:[...tools,{name:'propose_plan',description:'plan',parameters:Type.Object({})}],
    messages:[user('先出方案，读取文件、写入、执行代码并查文献'),{role:'toolResult',toolName:'load_tools',toolCallId:'p',isError:false,content:[],details:{loaded:['bash','write','run_code']},timestamp:0}]})
  const active=getCurrentTools(projectTools(ctx,new Set(['db__query'])).messages).map(t=>t.name)
  expect(active).toEqual(expect.arrayContaining(['propose_plan','read','db__query','openalex_search']))
  for (const name of ['bash','write','run_code','edit','custom_example']) expect(active).not.toContain(name)
})
it('补充用户消息保留同一请求中两部分任务，不从代码块、模型输出或历史结果装载工具',()=>{
  expect(request(user('读一个 PDF'),user('转成 Word'))).toEqual(['docx_read','pdf_create','load_tools'])
  expect(request(user('解释下面示例\n```\nteam_create pptx_create\n```'))).toEqual(['load_tools'])
})
it('分析路线直接提供案例检索，普通检索不会连带其他 MCP 服务',()=>{
  const ctx=normalizeContext({tools:[...tools,{name:'mlai__search_cases',parameters:Type.Object({}),description:'cases'}],messages:[user('请先规划分析路线')]})
  const names=getCurrentTools(projectTools(ctx).messages).map(t=>t.name)
  expect(names).toContain('mlai__search_cases')
  expect(names).not.toContain('db__query')
  expect(names).not.toContain('run_code')
})
it('用户提供编码编号不自动启用 shell 或编辑器',()=>{
  expect(request(user('帮我查 notes.txt 里登记的颜色及代码。'))).toEqual(['read','load_tools'])
})
