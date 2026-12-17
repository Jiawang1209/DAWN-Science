import {getCurrentTools,normalizeContext,Type,type Message} from '@earendil-works/pi-ai'
import {expect,it} from 'vitest'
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
