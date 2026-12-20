import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {test,expect,在项目里开会话,开一段临时会话} from './fixtures.js'

type Body = {tools?:{function:{name:string,description:string}}[],messages:{role:string,content:unknown}[]}
const names = (body:Body)=>body.tools?.map(t=>t.function.name) ?? []

test.describe('按需加载工具',()=>{
  test.use({dawnOptions:{builtinFlash:true,toolCall:[
    {toolName:'load_tools',args:{groups:['files']},when:'补充能力'},
    {toolName:'read',args:{path:'demand.txt'},duringTask:'补充能力'},
  ]}})
  test('先发现，下一步使用真实工具，换任务后移除，手动推理也按需加载',async({dawn})=>{
    const {page,requests}=dawn
    writeFileSync(join(dawn.workspace,'demand.txt'),'isolated-read-verified')
    await 在项目里开会话(page)
    const work=page.locator('.composer [data-config="thought_level"]')
    await work.locator('.sess-config-trigger').click()
    await work.getByRole('menuitemradio',{name:'高',exact:true}).click()
    const box=page.locator('textarea.composer-field')
    const send=async (text:string,n:number)=>{
      await box.fill(text)
      await box.press('Enter')
      await expect(page.locator('.turn.agent .bubble').nth(n)).toContainText('假模型已应答')
    }
    await send('需要补充能力，内容是什么？',0)
    const body=(i:number)=>(requests[i] as {body:Body}).body
    expect(requests).toHaveLength(3)
    const opening=['ask_user_question','create_goal','todo_write','load_tools']
    expect(names(body(0)).sort()).toEqual([...opening].sort())
    expect(body(0).tools!.find(t=>t.function.name==='load_tools')!.function.description).toContain('files')
    const afterLoad=['read','create_goal','todo_write','load_tools'].sort()
    expect(names(body(1)).sort()).toEqual(afterLoad)
    expect(names(body(2)).sort()).toEqual(afterLoad)
    expect(JSON.stringify(body(2).messages.findLast(m=>m.role==='tool'))).toContain('isolated-read-verified')
    await send('查找文献并制作 PPT',1)
    expect(names(body(3))).toEqual(expect.arrayContaining(['openalex_search','crossref_search','pptx_create']))
    expect(names(body(3))).not.toContain('read')
    expect(names(body(3))).not.toContain('browser_open')
    await send('请使用浏览器打开网页',2)
    expect(names(body(4))).toContain('browser_open')
    expect(names(body(4)).every(t=>t.startsWith('browser_')||opening.includes(t))).toBe(true)
    await send('你好',3)
    expect(names(body(5))).toEqual([])
    expect(requests).toHaveLength(6)
    console.log('tools per request',requests.map((_,i)=>[names(body(i)).length,Buffer.byteLength(JSON.stringify(body(i).tools??[]))]))
  })
})

test.describe('工具目录覆盖',()=>{
  const multi='用 shell 命令检查环境并修改脚本'
  test.use({dawnOptions:{builtinFlash:true,toolCall:{
    when:multi, toolName:'todo_write',args:{todos:[
      {content:'检查环境',status:'in_progress'},{content:'修改脚本',status:'pending'},
    ]},
  }}})
  test('分任务取得原有能力，每次只发送匹配的工具',async({dawn},info)=>{
    const {page,requests}=dawn
    await 开一段临时会话(page)
    const probes=[
      ['读取 CSV 完成回归分析','read','run_code'],
      [multi,'bash','edit','write'],
      ['把 Excel 转成 Word','xlsx_read','docx_create'],
      ['从 PDF 制作 PPT','pdf_read','pptx_create'],
      ['查文献','openalex_search','crossref_search'],
      ['查 GEO、SRA、UniProt','geo_search','sra_search','uniprot_search'],
      ['打开浏览器','browser_open'],
      ['检查终端','terminal_list'],
      ['派子智能体','subagent','start_subagent'],
      ['组织团队协作','team_status','bot_list'],
      ['启动科研流程和科研批次','start_science_batch','start_science_pipeline'],
      ['检索技能和记忆','use_skill','memory_list'],
      ['向我提问并确认分析路线','ask_user_question','get_analysis_route'],
    ] as const
    const inventory=new Set<string>()
    const report=[]
    const box=page.locator('textarea.composer-field')
    for (const [i,[text,...required]] of probes.entries()) {
      const start=requests.length
      await box.fill(text)
      await box.press('Enter')
      await expect(page.locator('.turn.agent .bubble').nth(i)).toContainText('假模型已应答')
      expect(requests.length-start).toBe(text===multi?2:1)
      if(text===multi){
        const first=(requests[start] as {body:Body}).body
        expect(names(first).sort()).toEqual(['ask_user_question','create_goal','todo_write'])
      }
      const body=(requests.at(-1) as {body:Body}).body
      const sent=names(body)
      expect(sent).toEqual(expect.arrayContaining([...required,'load_tools']))
      expect(sent.length).toBeLessThan(20)
      // Session controls must not inflate coverage of on-demand tools.
      for(const name of sent) if(!['load_tools','todo_write','create_goal'].includes(name)) inventory.add(name)
      report.push({text,tools:sent,bytes:Buffer.byteLength(JSON.stringify(body.tools))})
    }
    writeFileSync(info.outputPath('inventory.json'),JSON.stringify({count:inventory.size,report},null,2))
    // Every tool in this fixture belongs to a known group. An unclassified
    // definition remains discoverable by name, but must be reviewed here.
    expect(inventory.size).toBeGreaterThanOrEqual(89)
  })
})
