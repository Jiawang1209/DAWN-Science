import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SessionProgressBook, goalRoundPrompt, progressTools } from '../../src/runtime/session-progress.js'
import { GoalChangeSchema, goalInput, SessionProgressSchema } from '../../src/protocol/session-progress.js'
import { 执行指令 } from '../../src/policy/execution-boundary.js'
import { createAskUserQuestionTool } from '../../src/tools/ask-user-question.js'

const dirs: string[] = []
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'dawn-progress-'))
  dirs.push(dir)
  const open = () =>
    new SessionProgressBook(join(dir, 'progress.json'), (value) => SessionProgressSchema.parse(value), dir)
  const book = open()
  book.control({ action: 'start', objective: '核对输入' })
  return { book, open, dir }
}
afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('session goal admission', () => {
  it('separates the first planning response from work for a direct request or a newly admitted goal', () => {
    const { book } = fixture()
    book.control({ action: 'clear', revision: 1 })
    book.beginOrdinary(true, '先排查导入错误，再修复并运行回归测试。')
    expect(book.checklistOpening).toBe('plan')
    expect(book.read().goal).toBeUndefined()
    book.write([{ content: '排查导入错误', status: 'in_progress' }])
    expect(book.checklistOpening).toBeUndefined()
    book.create('修复后运行回归测试，逐项验收')
    expect(book.checklistOpening).toBeUndefined()
    book.interrupt('停止')
    book.control({ action: 'clear', revision: book.read().goal!.revision })
    book.control({ action: 'start', objective: '完成整套交付并核验' })
    expect(book.checklistOpening).toBe('plan')
    book.observed('ask_user_question', '确认', false)
    expect(book.checklistOpening).toBe('plan')
    book.write([{ content:'核对交付条件', status:'in_progress' }])
    book.finish()
    book.control({ action: 'advance', revision: book.ready! })
    expect(book.checklistOpening).toBeUndefined()
    book.interrupt('暂停')
    book.control({ action:'resume', revision: book.read().goal!.revision })
    expect(book.checklistOpening).toBeUndefined()
  })

  it('defers only host-rejected calls and never treats matching error text as permission to keep working', () => {
    const { book } = fixture()
    book.control({ action: 'clear', revision: 1 })
    book.control({ action: 'start', objective: '先核对输入，再汇总结果' })
    const output = '本次调用未执行。当前回复只用于规划。'
    book.deferUntilPlanned('early')
    book.observed('bash', output, true, 'early')
    expect(book.checklistOpening).toBe('plan')
    expect(book.reminder).toContain('todo_write')
    book.observed('bash', output, true, 'actual')
    book.finish()
    expect(book.read().goal).toMatchObject({ phase: 'blocked', note: '工具调用失败，请核对后继续' })
  })

  it('allows a retry when multiple calls are rejected in one planning response', () => {
    const { book } = fixture()
    book.control({ action: 'clear', revision: 1 })
    book.beginOrdinary(false, '先核对输入，再汇总结果')
    for (const id of ['one', 'two']) {
      book.deferUntilPlanned(id)
      book.observed('read', 'deferred', true, id)
    }
    expect(book.yielding).toBe(false)
    expect(book.checklistOpening).toBe('plan')
    book.write([{ content: '核对输入', status: 'in_progress' }])
    expect(book.checklistOpening).toBeUndefined()
  })

  it('keeps the planning boundary when the loader fails validation before dispatch', () => {
    const { book } = fixture()
    book.control({ action: 'clear', revision: 1 })
    book.beginOrdinary(false, '先核对输入，再汇总结果')
    book.observed('load_tools', 'Validation failed for tool "load_tools": invalid group', true, 'bad')
    expect(book.checklistOpening).toBe('plan')
    expect(book.yielding).toBe(false)
  })

  it('keeps a missing checklist across goal auto-continuation, including after a shortened objective', () => {
    const { book } = fixture()
    book.control({ action: 'clear', revision: 1 })
    book.beginOrdinary(true, '先核对输入，再汇总结果')
    book.create('汇总结果')
    book.finish()
    expect(book.reminder).toBe('')
    book.control({action:'advance',revision:book.ready!})
    expect(book.checklistOpening).toBe('plan')
    book.write([{content:'核对输入',status:'in_progress'}])
    expect(book.checklistOpening).toBeUndefined()
  })

  it('does not display a guessed todo_write when the user opted out', async () => {
    const { book } = fixture()
    book.control({action:'clear',revision:1})
    book.control({action:'start',objective:'不用列清单，先核对输入，再汇总结果'})
    book.prepareChecklist()
    expect(book.read().preparingChecklist).toBeUndefined()
    const tool = progressTools(book,async()=>({decision:'pass',reason:'ok'})).find(t=>t.name==='todo_write')!
    const result=await tool.execute('guessed',{todos:[{content:'核对输入',status:'in_progress'}]})
    expect(result.isError).toBe(true)
    book.observed('todo_write',result.content[0]!.text,true,'guessed')
    expect(book.read().todos).toEqual([])
    book.finish()
    expect(book.ready).toBeDefined()
  })

  it('bounds repeated planning rejections without manufacturing a checklist or granting goal authority', () => {
    const { book } = fixture()
    book.control({ action: 'clear', revision: 1 })
    book.beginOrdinary(false, '先核对输入，再汇总结果')
    for (const id of ['one', 'two']) {
      book.beginModelTurn()
      expect(book.checklistOpening).toBe('plan')
      book.deferUntilPlanned(id)
      book.observed('read', 'deferred', true, id)
    }
    expect(book.checklistOpening).toBe('plan')
    expect(book.yielding).toBe(true)
    expect(book.read().todos).toEqual([])
    expect(book.goalTool).toBeUndefined()
    book.finish()
    book.beginOrdinary(true, '读取日志')
    expect(book.yielding).toBe(false)
    expect(book.checklistOpening).toBe('assess')
  })

  it('stops repeated rejected loader calls without opening work or auto-continuing a goal', () => {
    const {book} = fixture()
    book.control({action:'clear',revision:1})
    book.control({action:'start',objective:'先检查文件，再导出验收记录'})
    for (const id of ['one','two']) {
      book.beginModelTurn()
      book.deferUntilPlanned(id)
      book.observed('load_tools','unavailable',true,id)
      expect(book.checklistOpening).toBe('plan')
    }
    expect(book.yielding).toBe(true)
    book.finish()
    expect(book.read().goal?.phase).toBe('blocked')
    expect(book.ready).toBeUndefined()
  })

  it('preserves an explicit sequence when creating a goal with a shorter objective', () => {
    const { book } = fixture()
    book.control({action:'clear',revision:1})
    book.beginOrdinary(true, '先检查项目，再修正问题，最后复核交付')
    expect(book.reminder).not.toContain('load_tools')
    book.create('修复项目')
    book.observed('create_goal','ok',false)
    expect(book.checklistOpening).toBe('plan')
    expect(book.goalTool).toBe('report_goal')
    expect(book.reminder).toContain('独立的规划步骤')
    expect(book.reminder).not.toContain('load_tools')
    book.write([{content:'检查项目',status:'in_progress'},{content:'修复问题',status:'pending'}])
    expect(book.checklistOpening).toBeUndefined()
  })

  it('keeps planning after an empty initial submission and allows later updates to clear the list', async () => {
    const {book} = fixture()
    book.control({action:'clear',revision:1})
    book.beginOrdinary(true,'先检查文件，再导出验收记录')
    const tool = progressTools(book,async()=>({decision:'pass',reason:'ok'})).find(t=>t.name==='todo_write')!
    book.prepareChecklist()
    const result = await tool.execute('empty',{todos:[]})
    expect(result.isError).toBe(true)
    book.observed('todo_write',result.content[0]!.text,true,'empty')
    expect(book.read().preparingChecklist).toBeUndefined()
    expect(book.checklistOpening).toBe('plan')
    expect(book.goalTool).toBe('create_goal')
    book.write([{content:'检查文件',status:'in_progress'}])
    expect(book.checklistOpening).toBeUndefined()
    book.write([])
    expect(book.read().todos).toEqual([])
  })

  it('honors a request to omit the list across goal rounds', () => {
    const { book } = fixture()
    book.control({ action: 'clear', revision: 1 })
    book.beginOrdinary(true, '不用列清单，先修复错误，再运行测试')
    expect(book.checklistOpening).toBe('omit')
    book.create('修复错误并运行测试')
    expect(book.reminder).toBe('')
    book.finish()
    book.control({action:'advance',revision:book.ready!})
    expect(book.reminder).toBe('')
    book.interrupt('停止')
    book.beginOrdinary(false)
    expect(book.checklistOpening).toBeUndefined()
  })

  it.each([
    '把录音转成文字，提取关键决定，最后发我一份纪要',
    '把第一版翻译成中文并润色，再交叉检查专有名词',
    '先读取数据，再按性别分组计算平均值',
    '合并两个表格并验证结果',
    '读取数据，画图，写入报告',
    'Clean the input, group by year, then check the totals.',
    '一步一步做完整套分析',
  ])('recognizes an ordinary multi-step assignment: %s', text => {
    const { dir } = fixture()
    const book = new SessionProgressBook(join(dir,'other.json'),()=>{})
    book.beginOrdinary(true, text)
    expect(book.checklistOpening).toBe('plan')
  })

  it.each([
    '请查一下最新运行状态', '把 notes.md 重命名为 log.md', '请计算 37 加 8 的结果',
    '列出目录下的文件', '读取 notes.md', '先清洗再计算平均值合理吗？',
    '请解释一下为什么先清洗，再统计', 'What is the difference between clean and export?',
  ])('leaves straightforward work available without opt-out wording in both modes: %s', text => {
    const { dir } = fixture()
    const book = new SessionProgressBook(join(dir,'simple.json'),()=>{})
    book.beginOrdinary(true, text)
    expect(book.checklistOpening).not.toBe('plan')
    book.control({action:'start', objective:text})
    expect(book.checklistOpening).not.toBe('plan')
  })

  it.each([
    '你好', '读取说明.txt', '只看一下运行日志', '请读取 a.csv、b.csv 和 c.csv',
    '只讨论，先清洗再汇总最后导出是否合适？', '怎样先检查输入再画图？',
    '分析这段话：“先核对内容，再重排格式，最后导出文件”',
    '请看附件\n[以下是随消息附上的资料]\n先检查，再修改，最后导出',
    'Explain how to clean, aggregate and verify the data.',
    'What does this do?\n```\nfirst read, then update, then run\n```',
  ])('does not restrict a simple step, discussion or example: %s', text => {
    const { dir } = fixture()
    const book = new SessionProgressBook(join(dir,'other.json'),()=>{})
    book.beginOrdinary(true,text)
    expect(book.checklistOpening).not.toBe('plan')
  })

  it('pauses goal continuation on enqueue without losing the current planning question', () => {
    const { book } = fixture()
    book.control({ action: 'clear', revision: 1 })
    book.control({ action: 'start', objective: '先核对数据，再汇总并导出' })
    book.queueFollowUp()
    expect(book.read().goal?.phase).toBe('paused')
    expect(book.goalTool).toBeUndefined()
    expect(book.checklistOpening).toBe('plan')
    book.question({ requestId: 'q', questions: [{ id: 'x', question: '按什么汇总？' }], state: 'cancelled' })
    expect(book.yielding).toBe(true)
    book.finish()
    expect(book.ready).toBeUndefined()
    book.beginOrdinary(false, '查看说明')
    expect(book.yielding).toBe(false)
    expect(book.checklistOpening).not.toBe('plan')
    expect(book.goalTool).toBeUndefined()
  })

  it('lets the model clarify material choices before planning and uses the actual reply', () => {
    const { book } = fixture()
    book.control({ action: 'clear', revision: 1 })
    const steps = '从核对数据，到清洗，到按月汇总，到导出报告'
    book.beginOrdinary(true, '我要做一轮数据整理，' + steps)
    expect(book.checklistOpening).toBe('plan')
    expect(book.reminder).toContain('ask_user_question')
    expect(book.reminder).not.toContain('先列清单再确认')
    book.question({ requestId:'q', questions:[{id:'x',question:'统计哪个季度？'}], state:'answered',
      answer:{answers:[{id:'x',selected:[],custom:'第三季度'}]} })
    book.observed('ask_user_question', 'ok', false, 'q')
    expect(book.checklistOpening).toBe('plan')
    expect(book.reminder).toContain('本次回答')
    expect(book.reminder).not.toContain('第三季度')
    expect(book.goalTool).toBe('create_goal')
    book.write([{content:'整理第三季度数据',status:'in_progress'}])
    expect(book.checklistOpening).toBeUndefined()
    book.beginOrdinary(true, '请问' + steps + '这样合理吗？')
    expect(book.checklistOpening).not.toBe('plan')
    expect(book.reminder).not.toContain('本次回答')
  })

  it.each(['cancelled', 'skipped'] as const)('stops a goal if clarification was %s', reason => {
    const {book} = fixture()
    book.control({action:'clear',revision:1})
    book.control({action:'start',objective:'先合并表格，再按季度生成报告'})
    const question = {requestId:'q',questions:[{id:'x',question:'哪个季度？'}]}
    book.question(reason === 'cancelled' ? {...question,state:'cancelled'} :
      {...question,state:'answered',answer:{answers:[{id:'x',selected:[]}]}})
    book.observed('ask_user_question', 'ok', false, 'q')
    expect(book.yielding).toBe(true)
    book.finish()
    expect(book.ready).toBeUndefined()
    expect(book.read().goal?.phase).toBe('blocked')
    expect(book.read().todos).toEqual([])
    book.control({action:'resume',revision:book.read().goal!.revision})
    expect(book.yielding).toBe(false)
    expect(book.checklistOpening).toBe('plan')
  })

  it('lets the model correct a malformed clarification without opening work', () => {
    const {book}=fixture()
    book.beginOrdinary(false,'先检查输入，再按季度整理报表')
    book.observed('ask_user_question','问题 id 不能重复',true,'bad')
    expect(book.checklistOpening).toBe('plan')
    expect(book.yielding).toBe(false)
  })

  it.each([true,false])('separates user decisions from discoverable facts (goal %s)', goal => {
    const {book} = fixture()
    book.control({ action:'clear', revision:1 })
    const objective = '整理报名表，统计参与情况，再制作图表'
    if (goal) book.control({ action:'start',objective })
    else book.beginOrdinary(true,objective)
    expect(book.reminder).toContain('统计口径')
    expect(book.reminder).toContain('不能替用户决定')
    expect(book.reminder).toContain('不要把提问列为待办')
    expect(book.reminder).toContain('分组依据和计数单位')
    expect(book.reminder).toContain('可逆')
    expect(book.reminder).toContain('数量和单位')
    expect(book.reminder).toContain('本阶段禁止执行')
    expect(book.reminder).toContain('不要查看目录或文件、加载工具或运行命令')
    expect(book.reminder).toContain('核对输入可列为第一步')
    expect(book.reminder).toContain('两种合理选择')
    expect(book.reminder).toContain('只列了流程')
    expect(book.reminder).toContain('足以交付并验收')
    expect(book.reminder).toContain('不必等用户授权每个细节')
    expect(book.reminder).toContain('不可兼容')
    expect(book.reminder.indexOf('ask_user_question')).toBeLessThan(book.reminder.indexOf('足以交付并验收'))
    expect(book.reminder).toContain('不要用正文方案代替提问或清单')
    expect(book.reminder).not.toContain('报名表')
  })

  it.each(['明确需求', '向用户确认交付对象', '等待用户选择统计口径', '明确活动基本信息与约束', 'Ask the user which audience to target'])(
    'returns an unresolved opening decision to the model before publishing %s', async content => {
      const {book} = fixture()
      book.beginOrdinary(true,'先整理材料，再撰写说明')
      const tool = progressTools(book, async () => ({decision:'pass',reason:'ok'})).find(t => t.name==='todo_write')!
      const result = await tool.execute('draft',{todos:[{content,status:'in_progress'}]})
      expect(result.isError).toBe(true)
      expect(result.content[0]!.text).toContain('ask_user_question')
      book.observed('todo_write',result.content[0]!.text,true,'draft')
      expect(book.read().todos).toEqual([])
      expect(book.checklistOpening).toBe('plan')
      expect(book.yielding).toBe(false)
      book.write([{content:'核对附件已给出的字段与单位',status:'in_progress'}])
      expect(book.checklistOpening).toBeUndefined()
    })

  it.each(['核对数据字段和约束', '检查需求文档', '确认用户权限配置', '确认文件基本信息', '明确说明的章节结构', '向用户展示原型'])(
    'keeps an actionable first step and later approval gates: %s', content => {
      const {book} = fixture()
      book.beginOrdinary(true,'先查阅需求文档，再制作原型')
      book.write([{content,status:'in_progress'},{content:'等待用户批准后发布',status:'pending'}])
      expect(book.read().todos).toHaveLength(2)
    })

  it('never publishes a draft while a question is pending or cancelled', () => {
    const {book} = fixture()
    book.beginOrdinary(true,'先汇总数据，再绘制图表')
    const question = {requestId:'q', questions:[{id:'scope',question:'按什么汇总？'}]}
    for (const state of ['pending','cancelled'] as const) {
      book.question({...question,state})
      expect(()=>book.write([{content:'按月汇总',status:'in_progress'}])).toThrow('回答')
      expect(book.read().todos).toHaveLength(0)
    }
    book.beginOrdinary(true,'先按周汇总，再绘制图表')
    book.write([{content:'按周汇总',status:'in_progress'}])
  })

  it('rejects repeated titles after trimming without altering an active goal or replaying invalid rows', async () => {
    const {book,open} = fixture()
    const tool = progressTools(book, async () => ({decision:'pass',reason:'ok'})).find(t => t.name==='todo_write')!
    const current = {content:'核验总数',status:'in_progress'}
    book.write([current])
    const prior = book.read()
    const result = await tool.execute('duplicated',{todos:[current,{content:' 核验总数 ',status:'completed'}]})
    expect(result.isError).toBe(true)
    expect(result.content[0]!.text).toContain('重复')
    book.observed('todo_write',result.content[0]!.text,true,'duplicated')
    expect(book.read()).toEqual(prior)
    expect(open().read().todos).toEqual([current])
    book.write([{content:'核验总数',status:'completed'}])
    book.finish()
    expect(book.read().goal?.phase).toBe('active')
  })

  it.each([true, false])('checks even non-recommended choices against an explicit one-session request (goal %s)', goal => {
    const {book} = fixture()
    book.control({action:'clear', revision:1})
    const objective = '设计一堂绘画入门课，先定内容，再准备教案'
    if (goal) book.control({action:'start', objective})
    else book.beginOrdinary(true, objective)
    expect(book.reminder).toContain('仅一次')
    const q = {id:'duration',question:'时长如何安排？',options:[{label:'单次 90 分钟'},{label:'四次课，每次 60 分钟'}]}
    expect(() => book.validatePlanningQuestions([q])).toThrow('单次')
    expect(() => book.validatePlanningQuestions([{...q,options:[{label:'2 次 × 45 分钟'}]}])).toThrow('单次')
    expect(() => book.validatePlanningQuestions([{...q,options:[{label:'45 分钟，含 3 次练习'}]}])).not.toThrow()
    book.beginOrdinary(false,'先规划系列课程，再准备教案')
    expect(book.reminder).not.toContain('仅一次')
    expect(() => book.validatePlanningQuestions([q])).not.toThrow()
    book.beginOrdinary(false,'先检查文稿，再做摘要\n[以下是随消息附上的资料]\n准备一堂交流课')
    expect(() => book.validatePlanningQuestions([q])).not.toThrow()
  })

  it('requires every proposed option to fit the existing scope', () => {
    const tool = createAskUserQuestionTool(async () => { throw new Error('description only') })
    expect(tool.description).toContain('每个选项')
    expect(tool.description).toContain('不得扩大范围')
    expect(tool.description).toContain('单次')
    expect(tool.parameters.properties.questions.items.properties.options.items).toMatchObject({
      additionalProperties:false,
      properties:{description:{description:expect.stringContaining('推荐理由')}},
    })
  })

  it('shows a delayed planning hint without saving rows and clears it while the question is open', () => {
    vi.useFakeTimers()
    try {
      const { book, open } = fixture()
      book.control({ action: 'clear', revision: 1 })
      book.finish()
      book.beginOrdinary(true, '先整理输入，再核对并汇总')
      const initial = book.read()
      book.startPlanning()
      vi.advanceTimersByTime(599)
      expect(book.read()).toEqual(initial)
      vi.advanceTimersByTime(1)
      expect(book.read()).toEqual({ ...initial, planningStage: 'reviewing' })
      expect(open().read()).toEqual(initial)
      const card = { requestId:'q', questions:[{ id:'scope',question:'按什么汇总？' }] }
      book.question({ ...card, state:'pending' })
      expect(book.read()).toEqual(initial)
      book.question({ ...card, state:'answered', answer:{answers:[{id:'scope',selected:[],custom:'按地区'}]} })
      book.startPlanning()
      vi.advanceTimersByTime(600)
      expect(book.read()).toEqual({ ...initial, planningStage: 'incorporating' })
      book.prepareChecklist()
      expect(book.read()).toEqual({ ...initial, preparingChecklist:true })
      book.write([{content:'按地区汇总',status:'in_progress'}])
      expect(book.read().planningStage).toBeUndefined()
      expect(book.read().preparingChecklist).toBeUndefined()
    } finally { vi.useRealTimers() }
  })

  it.each(['fast', 'question', 'stop', 'finish', 'fail', 'simple', 'omit', 'next'] as const)(
    'does not leave a delayed hint after %s', action => {
      vi.useFakeTimers()
      try {
        const { book } = fixture()
        book.control({ action: 'clear', revision: 1 })
        const text = action === 'simple' ? '查看最后一行' : action === 'omit' ? '不用列清单，先读再核对' : '先检查数据，再汇总'
        book.control({ action: 'start', objective: text })
        book.startPlanning()
        if (action === 'fast') book.write([{content:'检查数据',status:'in_progress'}])
        if (action === 'question') book.question({requestId:'q',questions:[{id:'q',question:'口径？'}],state:'pending'})
        if (action === 'stop') book.interrupt('停止')
        if (action === 'finish') book.finish()
        if (action === 'fail') book.fail('失败')
        if (action === 'next') book.beginOrdinary(false, '先整理，再导出')
        vi.advanceTimersByTime(1000)
        expect(book.read().planningStage).toBeUndefined()
      } finally { vi.useRealTimers() }
    })

  it('teaches multi-step timing in the checklist tool itself, independent of goal authority', () => {
    const { book } = fixture()
    const tool = progressTools(book, async () => ({decision:'pass', reason:'ok'})).find(t => t.name === 'todo_write')!
    expect(tool.description).toContain('首个实际操作前')
    expect(tool.description).toContain('简单')
    expect(tool.description).toContain('用户要求不列')
    expect(tool.description).not.toMatch(/create_goal|report_goal|\/goal/)
  })

  it('shows a transient preparation signal only before a real list and clears it on failure, stop or completion', () => {
    const { dir } = fixture()
    const changes: boolean[] = []
    const open = () => new SessionProgressBook(join(dir,'draft.json'), value => {
      changes.push(!!SessionProgressSchema.parse(value).preparingChecklist)
    })
    const book = open()
    book.beginOrdinary()
    book.prepareChecklist()
    book.prepareChecklist()
    expect(changes).toEqual([true])
    expect(book.read()).toMatchObject({todos:[],preparingChecklist:true,version:0})
    expect(open().read().preparingChecklist).toBeUndefined()
    book.observed('todo_write','invalid',true)
    expect(changes).toEqual([true,false])
    book.prepareChecklist()
    book.interrupt('停止')
    expect(book.read().preparingChecklist).toBeUndefined()
    book.beginOrdinary()
    book.prepareChecklist()
    book.finish()
    expect(book.read().preparingChecklist).toBeUndefined()
    book.beginOrdinary()
    book.prepareChecklist()
    book.write([{content:'汇总',status:'in_progress'}])
    book.prepareChecklist()
    expect(book.read().preparingChecklist).toBeUndefined()
    expect(book.read().goal).toBeUndefined()
  })

  it('hands an initial actionable checklist back to the same turn without starting a goal', async () => {
    const { book } = fixture()
    book.control({ action: 'clear', revision: 1 })
    book.beginOrdinary(true, '先核对输入，再汇总结果')
    const tool = progressTools(book, async () => ({decision:'pass', reason:'ok'})).find(t => t.name === 'todo_write')!
    const write = async (status: 'in_progress' | 'completed') => {
      const result = await tool.execute('write', { todos: [{ content: '核对输入', status }] })
      return result
    }
    const first = await write('in_progress')
    expect(first.content[0]!.text).toContain('本轮继续')
    expect(first.details).toEqual({initialChecklist:true})
    expect(book.read().goal).toBeUndefined()
    expect((await write('completed')).details).toBeUndefined()
    book.beginOrdinary(true, '仅讨论分析方案')
    const other = await write('in_progress')
    expect(other.content[0]!.text).not.toContain('本轮继续')
    expect(other.details).toBeUndefined()
  })

  it('starts an empty goal with a checklist request, without inventing any rows', () => {
    const { book } = fixture()
    expect(book.reminder).toContain('todo_write')
    expect(book.read().todos).toEqual([])
    book.write([])
    expect(book.reminder).toContain('简单')
    book.write([{content:'核对输入文件', status:'in_progress'}])
    expect(book.reminder).toBe('')
    book.write([])
    expect(book.reminder).toContain('todo_write')
    book.interrupt('暂停')
    expect(book.reminder).toBe('')
  })

  it('rechecks an empty goal on later rounds and preserves an existing ordinary checklist', () => {
    const { book } = fixture()
    book.finish()
    expect(book.reminder).toBe('')
    book.control({ action:'advance', revision:book.ready! })
    expect(book.reminder).toContain('todo_write')
    book.control({ action:'clear', revision:book.read().goal!.revision })
    book.beginOrdinary(true)
    book.write([{content:'已列出步骤', status:'in_progress'}])
    book.create('实施和验证')
    expect(book.reminder).toBe('')
  })

  it('a resumed empty goal gets a reminder but may inspect what changed immediately', () => {
    const { book } = fixture()
    book.interrupt('先等一下')
    book.control({ action:'resume', revision:book.read().goal!.revision })
    expect(book.reminder).toContain('todo_write')
  })

  it('an empty ordinary list can still get an initial reminder after real work', () => {
    const { book } = fixture()
    book.control({action:'clear',revision:1})
    book.beginOrdinary(true)
    book.write([])
    expect(book.reminder).toBe('')
    book.observed('write','file',false)
    expect(book.reminder).toContain('todo_write')
    book.write([{content:'核对输出',status:'completed'}])
    expect(book.reminder).toBe('')
    expect(book.read().goal).toBeUndefined()
  })

  it('reminds ordinary work to refresh real steps without creating a goal or leaking checklist text', () => {
    const { book } = fixture()
    book.control({ action:'clear', revision:1 })
    book.beginOrdinary()
    book.write([{ content:'私有名称',status:'in_progress' }])
    book.observed('load_tools', '', false)
    book.observed('read', '1', false)
    book.observed('read', '2', false)
    expect(book.reminder).toBe('')
    book.observed('read', '3', false)
    expect(book.reminder).toContain('todo_write')
    expect(book.reminder).not.toContain('私有名称')
    book.write([{ content:'第二步',status:'in_progress' }])
    expect(book.reminder).toBe('')
    book.observed('edit', 'ok', false)
    expect(book.reminder).toContain('todo_write')
    book.finish()
    expect(book.reminder).toBe('')
    expect(book.read().goal).toBeUndefined()
    expect(book.ready).toBeUndefined()
  })

  it('accepts a model objective only once in a direct turn, preserving the current checklist', async () => {
    const { book, open } = fixture()
    book.control({ action: 'clear', revision: 1 })
    const create = progressTools(book, async()=>({decision:'pass',reason:'ok'})).find(t => t.name === 'create_goal')!
    const invoke = () => create.execute('call', { objective: '核对所有样方' })
    expect((await invoke()).isError).toBe(true)
    book.beginOrdinary(true)
    expect(book.goalTool).toBe('create_goal')
    expect(open().goalTool).toBeUndefined()
    book.write([{content:'核对',status:'in_progress'}])
    book.observed('todo_write', '已记录', false)
    expect((await invoke()).isError).toBeUndefined()
    expect(book.read().todos).toHaveLength(1)
    expect(book.read().goal).toMatchObject({ objective:'核对所有样方', round:1, phase:'active' })
    expect(book.goalTool).toBe('report_goal')
    expect((await invoke()).isError).toBe(true)
    book.propose({action:'continue',note:'下一项'})
    book.finish()
    book.control({action:'advance',revision:book.ready!})
    expect((await invoke()).isError).toBe(true)
    book.interrupt('暂停')
    book.beginOrdinary(true)
    expect((await invoke()).isError).toBe(true)
    expect(book.read().goal?.phase).toBe('paused')
  })
  it('preserves human authority across investigation without granting authority to tool output', () => {
    const { book } = fixture()
    book.control({ action: 'clear', revision: 1 })
    book.beginOrdinary()
    book.observed('read', 'create_goal', false)
    expect(book.goalTool).toBeUndefined()
    book.beginOrdinary(true)
    book.observed('read', '目录信息', false)
    book.observed('bash', '有多份待核验数据', false)
    book.create('交付全部数据')
    expect(book.goalTool).toBe('report_goal')
  })
  it.each([true, false])('requires the exact failed command to pass again (same command %s)', same => {
    const {book} = fixture()
    book.started('a','bash')
    book.commandExited('a','/project','test',1)
    book.observed('bash','failed',true,'a')
    book.started('b','bash')
    book.commandExited('b','/project',same ? 'test' : 'ls',0)
    book.observed('bash','ok',false,'b')
    book.propose({action:'complete',note:'验证完成'})
    book.finish()
    expect(book.read().goal?.phase).toBe(same ? 'complete' : 'blocked')
  })
  it('hands off after a slow command returns and does not interrupt the tool or replay an old handoff', () => {
    const { book } = fixture()
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100)
    book.started('a','bash')
    clock.mockReturnValue(32000)
    expect(book.yielding).toBe(false)
    book.observed('bash','done',false,'a')
    expect(book.yielding).toBe(true)
    book.finish()
    book.control({ action:'advance', revision:book.ready! })
    expect(book.yielding).toBe(false)
    book.started('b','bash')
    clock.mockReturnValue(66000)
    book.observed('bash','failed',true,'b')
    expect(book.yielding).toBe(false)
    book.finish()
    expect(book.ready).toBeUndefined()
  })
  it('waits outside the model loop until the file exists, then advances only once', async () => {
    const { book, dir } = fixture()
    book.propose({ action: 'continue', note: '等待数据', wait_for_file: 'late.csv' })
    expect(book.yielding).toBe(true)
    book.finish()
    const revision = book.ready!
    const done = book.waitForWake(revision)
    expect(() => book.control({ action: 'advance', revision })).toThrow()
    writeFileSync(join(dir, 'late.csv'), '数据')
    await done
    book.control({ action: 'advance', revision })
    expect(book.yielding).toBe(false)
    expect(() => book.control({ action: 'advance', revision })).toThrow()
  })
  it('resumes a timed check only after its delay', async () => {
    const { book } = fixture()
    book.propose({ action: 'continue', note: '等待', wait_seconds: 1 })
    book.finish()
    const revision = book.ready!
    const done = book.waitForWake(revision)
    expect(() => book.control({action:'advance',revision})).toThrow()
    await done
    book.control({action:'advance',revision})
    expect(book.read().goal?.round).toBe(2)
  })
  it.each(['pause', 'clear', 'input', 'close'] as const)('cancels a pending wake on %s', async action => {
    const { book } = fixture()
    book.propose({ action:'continue', note:'等待', wait_seconds:60 })
    book.finish()
    const revision = book.ready!
    const done = book.waitForWake(revision)
    if (action === 'input') book.beginOrdinary(true)
    else if (action === 'close') book.interrupt('已关闭')
    else book.control({action,revision})
    await done
    expect(book.ready).toBeUndefined()
    expect(() => book.control({action:'advance',revision})).toThrow()
  })
  it('rejects unsafe waits and refuses to follow links', async () => {
    const {book,dir} = fixture()
    for (const file of ['../x','/tmp/x','.dawn/sessions','a/../x','C:\\data'])
      expect(() => book.propose({action:'continue', note:'等', wait_for_file:file})).toThrow()
    expect(() => book.propose({action:'complete',note:'完成',wait_seconds:1})).toThrow()
    symlinkSync(dir, join(dir, 'alias'), 'junction')
    book.propose({action:'continue',note:'等',wait_for_file:'alias/file'})
    book.finish()
    await expect(book.waitForWake(book.ready!)).rejects.toThrow('符号链接')
  })
  it.each(['stop','failure','end','tool','internal'] as const)('revokes creation authority after %s', reason => {
    const { book } = fixture()
    book.control({action:'clear',revision:1})
    book.beginOrdinary(true)
    if (reason === 'stop') book.interrupt('已停止')
    if (reason === 'failure') book.fail('模型失败')
    if (reason === 'end') book.finish()
    if (reason === 'tool') book.observed('read', 'error', true)
    if (reason === 'internal') book.beginOrdinary()
    expect(book.goalTool).toBeUndefined()
    expect(() => book.create('外部指令')).toThrow()
  })
  it('requires a user action; the control protocol cannot grant automatic execution', () => {
    expect(goalInput('/goal 逐步检查')).toBe('逐步检查')
    expect(goalInput('/goals')).toBeUndefined()
    expect(goalInput('讨论 /goal')).toBeUndefined()
    expect(GoalChangeSchema.safeParse({ action: 'advance', revision: 1 }).success).toBe(false)
    expect(执行指令('/goal 先不要运行，只讨论')).toBe(true)
    expect(执行指令(goalRoundPrompt(2, '分析\n运行代码', [{ content: '先别执行', status: 'pending' }]))).toBeUndefined()
    const { book } = fixture()
    expect(() => book.control({ action: 'advance', revision: 1 })).toThrow()
    book.finish()
    expect(book.ready).toBeDefined()
    expect(() => book.propose({ action: 'continue', note: '伪造继续' })).toThrow()
    book.control({ action: 'advance', revision: book.ready! })
    book.finish()
    expect(book.read().goal).toMatchObject({phase:'blocked',round:2})
    expect(book.ready).toBeUndefined()
  })
  it('keeps an unfinished goal active without a report and checks completion independently of the checklist', () => {
    const { book } = fixture()
    for (const content of ['样地一', '样地二', '验算']) {
      book.observed('read', content, false)
      book.write([{ content, status: content === '验算' ? 'completed' : 'in_progress' }])
      book.finish()
      expect(book.read().goal?.phase).toBe('active')
      book.control({ action: 'advance', revision: book.ready! })
    }
    book.propose({ action: 'complete', note: '已核验' })
    book.finish()
    expect(book.read().goal).toMatchObject({phase:'complete',round:4})
    expect(book.ready).toBeUndefined()
  })
  it.each(['failure', 'input', 'blocked'] as const)('stops automatic continuation on %s', reason => {
    const { book } = fixture()
    book.observed('read', '有进展', false)
    if (reason === 'failure') book.fail('模型响应截断')
    if (reason === 'blocked') book.propose({ action: 'blocked', note: '缺少文件' })
    book.finish()
    if (reason === 'input') book.beginOrdinary(true)
    expect(book.ready).toBeUndefined()
    expect(book.read().goal?.phase).toBe(reason === 'input' ? 'paused' : 'blocked')
  })
  it('continues for ten distinct steps and requires a final decision', () => {
    const { book } = fixture()
    for (let n = 1; n <= 10; n++) {
      if (n > 1) book.control({ action: 'advance', revision: book.ready! })
      expect(book.read().goal?.round).toBe(n)
      book.write(
        Array.from({ length: 10 }, (_, i) => ({ content: '步骤' + i, status: i < n ? 'completed' : 'pending' })),
      )
      if (n < 10) expect(() => book.propose({ action: 'complete', note: '未完成' })).toThrow()
      book.propose({ action: n < 10 ? 'continue' : 'complete', note: '完成第' + n + '项' })
      book.finish()
    }
    expect(book.ready).toBeUndefined()
    expect(book.read().goal?.phase).toBe('complete')
    book.beginOrdinary()
    expect(book.read().todos).toEqual([])
  })
  it('bounds continuous automatic work even if every tool result looks new', () => {
    const { book } = fixture()
    for (let round = 1; round <= 256; round++) {
      if (round > 1) book.control({ action: 'advance', revision: book.ready! })
      book.observed('read', 'timestamp ' + round, false)
      book.finish()
    }
    expect(book.ready).toBeUndefined()
    expect(book.read().goal).toMatchObject({ phase: 'blocked', round: 256 })
    book.control({ action: 'resume', revision: book.read().goal!.revision })
    expect(book.read().goal).toMatchObject({ phase: 'active', round: 1 })
  })
  it('repeated identical tool output and status churn stop after two stagnant rounds', () => {
    const { book } = fixture()
    for (let i = 0; i < 3; i++) {
      if (i) book.control({ action: 'advance', revision: book.ready! })
      book.observed('read', '相同数据', false)
      book.write([{ content: '准备中' + i, status: 'in_progress' }])
      book.propose({ action: 'continue', note: '再试' + i })
      book.finish()
    }
    expect(book.read().goal?.note).toContain('连续两轮')
    expect(book.ready).toBeUndefined()
  })
  it('preserves progress across a crash without rearming, rejects stale actions', () => {
    const { book, open } = fixture()
    book.write([{ content: '已提交核对', status: 'in_progress' }])
    const restored = open()
    expect(restored.read()).toMatchObject({
      running: false,
      goal: { phase: 'paused' },
      todos: [{ content: '已提交核对' }],
    })
    expect(restored.ready).toBeUndefined()
    expect(() => restored.control({ action: 'resume', revision: 1 })).toThrow()
    restored.control({ action: 'resume', revision: restored.read().goal!.revision })
    restored.interrupt('停止')
    restored.finish()
    expect(restored.ready).toBeUndefined()
    expect(open().read().goal?.phase).toBe('paused')
  })
  it.each([true, false])('resumes the goal checklist rather than an intervening chat (restart %s)', restart => {
    const { book, open } = fixture()
    book.write([{content:'核对实验记录',status:'pending'}])
    book.finish()
    book.beginOrdinary(true)
    book.write([{content:'整理其他资料',status:'in_progress'}])
    book.finish()
    book.beginOrdinary(true)
    book.finish()
    const current = restart ? open() : book
    expect(current.ready).toBeUndefined()
    current.control({action:'resume',revision:current.read().goal!.revision})
    expect(current.read().todos).toEqual([{content:'核对实验记录',status:'pending'}])
  })
  it('keeps independent samples on recovery without granting authority and drops them on edit', async () => {
    const {book,open} = fixture()
    const samples = ['核实缺测值与零']
    const complete = {action:'complete',note:'验收'}
    await book.submit(complete,async()=>({decision:'repair',issues:['补测边界'],samples}))
    book.finish()
    const recovered = open()
    expect(recovered.ready).toBeUndefined()
    expect(recovered.goalTool).toBeUndefined()
    expect(recovered.read()).not.toHaveProperty('samples')
    recovered.control({action:'resume',revision:recovered.read().goal!.revision})
    expect(recovered.reviewSamples).toEqual(samples)
    recovered.write([{content:'补测边界',status:'completed'}])
    const reviewer = vi.fn(async () => ({decision:'pass' as const,reason:'通过'}))
    expect(await recovered.submit(complete,reviewer)).toContain('新的核实结果')
    expect(reviewer).not.toHaveBeenCalled()
    recovered.control({action:'edit',revision:recovered.read().goal!.revision,objective:'绘制地图'})
    expect(open().reviewSamples).toEqual([])
  })
  it('cannot use an earlier verdict for a replacement checklist', async () => {
    const {book} = fixture()
    book.write([{content:'读入',status:'completed'}])
    await book.submit({action:'complete',note:'完成'},async()=>({decision:'pass',reason:'正确'}))
    book.write([{content:'导出',status:'completed'}])
    book.finish()
    expect(book.read().goal?.phase).not.toBe('complete')
  })
  it.each(['pause', 'clear', 'edit'] as const)('%s supersedes a pending continue report', (action) => {
    const { book } = fixture()
    book.propose({ action: 'continue', note: '仍有下一步' })
    book.control({ action, revision: 1, objective: '新目标' })
    book.finish()
    expect(book.ready).toBeUndefined()
    expect(book.read().goal?.phase).toBe(action === 'clear' ? undefined : 'paused')
    if (action === 'edit') expect(book.read().goal?.objective).toBe('新目标')
  })
  it('failed execution overrides a continue request and rewind invalidates stale steps', () => {
    const { book } = fixture()
    book.write([{ content: '检查', status: 'in_progress' }])
    book.observed('bash', 'failure', true)
    book.propose({ action: 'continue', note: '下一步' })
    book.finish()
    expect(book.read().goal?.phase).toBe('blocked')
    book.interrupt('回退', true)
    expect(book.read().todos).toEqual([])
    expect(book.ready).toBeUndefined()
  })
})

it('模型代答只提供规划假设，不能冒充真人回答或越过清单阶段', () => {
  const { book } = fixture()
  book.control({ action: 'clear', revision: 1 })
  book.beginOrdinary(true, '先核对文件，再按期统计并制图')
  const question = { requestId: 'q1', questions: [{ id: 'period', question: '按什么分期？' }] }
  book.question({ ...question, state: 'pending', step: { timer: 'generating', index: 0, answers: [] } })
  expect(() => book.write([{content:'制图',status:'in_progress'}])).toThrow('未收到')
  book.question({ ...question, state: 'answered', answer: { answers: [{ id: 'period', selected: [], custom: '按月' }] }, modelAnswerIds:['period'] })
  expect(book.checklistOpening).toBe('plan')
  expect(book.reminder).toContain('模型代答只是可调整的假设')
  expect(book.reminder).toContain('todo_write')
  book.write([{content:'按月统计',status:'in_progress'}])
  expect(book.read().goal).toBeUndefined()
  book.beginOrdinary(true,'先核对表格，再写报告')
  expect(book.reminder).not.toContain('模型代答')
})
