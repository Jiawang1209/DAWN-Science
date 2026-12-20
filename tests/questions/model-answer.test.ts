import { expect, it, vi } from 'vitest'
import { needsHuman, planningAnswer } from '../../src/questions/model-answer.js'
import { 消息转历史 } from '../../src/runtime/history.js'
import { createAskUserQuestionTool } from '../../src/tools/ask-user-question.js'

const question = { id: 'q', question: '交付格式？', options: [{ label: 'PPTX' }, { label: 'PDF' }] }
const answer = { id: 'q', selected: ['PDF'] }
const input = { question, previous: [], signal: new AbortController().signal }
it.each([
  ['请告诉我源文件位置。', false],
  ['Please provide the path to your input file.', false],
  ['Which file should I use?', false],
  ['先检查工作区里的数据表，若有多份候选再请用户指定。', true],
  ['按自然季度汇总，输出 CSV。', true],
] as const)('区别模型追问和可执行的默认方案：%s', async (custom, valid) => {
  const value = { id: 'q', selected: [], custom }
  const reply = planningAnswer('先整理活动记录，再做成图表', async () => ({ text: JSON.stringify({ answer: value }) }))!
  expect(await reply(input)).toEqual(valid ? value : undefined)
})

it('模型只能回答当前题，明确要求等待或代答结果需要人工时不猜答案', async () => {
  const ask = vi.fn(async () => ({ text: '{"wait":true}' }))
  expect(planningAnswer('先整理，再排版，等我确认后再做', ask)).toBeUndefined()
  expect(planningAnswer('', ask)).toBeUndefined()
  expect(ask).not.toHaveBeenCalled()
  const reply = planningAnswer('先汇总再排版', ask)!
  expect(await reply(input)).toBeUndefined()
  ask.mockResolvedValueOnce({ text: JSON.stringify({ answer }) })
  expect(await reply(input)).toEqual(answer)
})
it.each(['不要代答', '请勿替我做决定', '等我的回复', '别帮我回答', 'Wait for my answer', 'Do not answer for me'])('明确要求本人作答时不启用计时器：%s', text => {
  expect(planningAnswer(text, vi.fn())).toBeUndefined()
})
it.each([
  '选择此项即批准现在执行', '在计划批准后删除旧文件', '我在计划批准后检查并发送报告',
  '我在计划批准后检查资料，请授权导出。', '在方案批准后查看文件，请提供密码。',
])('选项中实际涉及批准、对外操作或凭证时仍保留人工确认：%s', description => {
  expect(needsHuman({ ...question, options: [{ label: 'PDF', description }] })).toBe(true)
})
it('选项说明里包含授权请求时也等待本人确认', async () => {
  const ask = vi.fn(async () => ({ text: JSON.stringify({ answer }) }))
  const reply = planningAnswer('先整理文档，再汇总', ask)!
  const options = [{ label: 'PDF', description: '选择后授权发送给外部收件人' }]
  expect(await reply({ ...input, question: { ...question, options } })).toBeUndefined()
  expect(ask).not.toHaveBeenCalled()
})
it('在工具结果和分叉历史中区分用户答案与模型假设', async () => {
  const questions = [question]
  const tool = createAskUserQuestionTool(async requestId => ({
    requestId, state:'answered', questions, answer: {answers: [answer]}, modelAnswerIds: ['q'],
  }))
  const result = await tool.execute('c', {questions})
  const text = result.content[0]!.text
  expect(JSON.parse(text)).toMatchObject({ modelAnswerIds: ['q'], answers:[answer] })
  expect(text).toContain('不代表用户授权')
  expect(消息转历史([
    {role:'assistant', content:[{type:'toolCall', id:'c', name:'ask_user_question', arguments:{questions}}]},
    {role:'toolResult', toolCallId:'c', toolName:'ask_user_question', content:[{type:'text',text}]},
  ])[0]).toMatchObject({kind:'question',question:{state:'answered',modelAnswerIds:['q'],answer:{answers:[answer]}}})
})

it('提问要求授权或索要凭证时不触发代答调用', async () => {
  const ask = vi.fn(async () => ({ text: JSON.stringify({ answer }) }))
  const reply = planningAnswer('先检查文档，再汇总', ask)!
  for (const text of ['是否允许我删除原始文件？','请输入 API Key','请确认是否授权发送邮件','Do you approve this transaction?']) {
    expect(await reply({ ...input, question:{ ...question, question:text } })).toBeUndefined()
  }
  expect(ask).not.toHaveBeenCalled()
})

it('优先沿用真人在别题填写的条件，不让未选的建议混入已确认信息', async () => {
  let prompt = '', payload = ''
  const reply = planningAnswer('先整理再交付', async request => {
    prompt = request.system
    payload = request.user
    return { text: JSON.stringify({ answer }) }
  })!
  const previous = [{ question:{ id:'who', question:'给谁看？', options:[{label:'同事（推荐）'}] }, answer:{id:'who', selected:[],custom:'读者，交付 PDF'} }]
  await reply({...input,previous})
  expect(prompt).toContain('真人回答优先')
  expect(payload).toContain('读者，交付 PDF')
  expect(payload).not.toContain('同事（推荐）')
})
