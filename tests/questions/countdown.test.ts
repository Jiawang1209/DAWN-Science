import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { QuestionRequests } from '../../src/questions/requests.js'
import { planningAnswer } from '../../src/questions/model-answer.js'
import { QuestionRecordSchema, type QuestionRecord } from '../../src/protocol/questions.js'

const qs = [
  { id: 'group', question: '怎么分组？', options: [{ label: '按月' }, { label: '按年' }] },
  { id: 'count', question: '如何计数？' },
  { id: 'format', question: '交付格式？' },
]
const year = { id: 'group', selected: ['按年'] }
const count = { id: 'count', selected: [], custom: '去重人数' }
const format = { id: 'format', selected: [], custom: 'CSV' }
const result = [year, count, format]
let dir: string, book: QuestionRequests, events: QuestionRecord[]
beforeEach(() => {
  vi.useFakeTimers()
  dir = mkdtempSync(join(tmpdir(), 'dawn-countdown-'))
  events = []
  book = new QuestionRequests('s', dir, r => events.push(QuestionRecordSchema.parse(r)))
})
afterEach(() => {
  book.interrupt()
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const step = () => events.at(-1)?.step
it('模型反问文件位置时仍等本人作答，不能拿追问作为已确认答案继续列清单', async () => {
  const request = '请整理活动记录，统计各期的参与情况，再做成图表交付。'
  const source = { id: 'source', question: '活动记录在哪里？' }
  const custom = '请提供活动记录文件路径或直接粘贴表格内容（需包含期次/批次、参与者等字段），以便统计各期参与人次并制作图表。'
  const model = planningAnswer(request, async () => ({
    text: JSON.stringify({ answer: { id: 'source', selected: [], custom } }),
  }))
  const pending = book.ask('r', [source], undefined, model)
  await advance(60000)
  expect(step()).toEqual({ index: 0, timer: 'manual', answers: [] })
  expect(events.at(-1)?.state).toBe('pending')
  const answer = { id: 'source', selected: [], custom: 'attendance.csv' }
  book.step('s', 'r', 'source', { answer })
  const done = await pending
  expect(done.answer?.answers).toEqual([answer])
  expect(done.modelAnswerIds).toBeUndefined()
})

it('选项描述在计划批准后查看资料，来源题和后续题仍各有 60 秒', async () => {
  const source = {
    id: 'source', question: '这次以哪份活动记录为准？',
    options: [
      { label: '使用工作区现有记录', description: '我在计划批准后检查工作区；若只有一份明确的活动记录就直接使用，若有多份再列出请你确认。' },
      { label: '我指定文件或路径' },
    ],
  }
  const pending = book.ask('r', [source, qs[1]!], undefined, async () => count)
  expect(step()?.timer).toBe(Date.now() + 60000)
  await advance(12000)
  book.step('s', 'r', 'source', { answer: { id: 'source', selected: ['使用工作区现有记录'] } })
  expect(step()?.timer).toBe(Date.now() + 60000)
  await advance(60000)
  expect(await pending).toMatchObject({ modelAnswerIds: ['count'] })
})

it('每题独立等待 60 秒，保留真人回答，模型只能依次代答当前题，最后整组落盘', async () => {
  const model = vi.fn(async ({ question }) => question.id === 'count' ? count : format)
  const pending = book.ask('r', qs, undefined, model)
  expect(step()).toMatchObject({ index: 0, timer: Date.now() + 60000 })
  await advance(55000)
  book.step('s', 'r', 'group', { answer: year })
  expect(step()).toMatchObject({ index: 1, timer: Date.now() + 60000 })
  await advance(59999)
  expect(model).not.toHaveBeenCalled()
  await advance(1)
  expect(model.mock.calls[0]![0]).toMatchObject({ question: qs[1], previous: [{ question: qs[0], answer: year }] })
  expect(step()).toMatchObject({ index: 2, timer: Date.now() + 60000, answers: [year, count] })
  expect(events.every(r => r.state === 'pending')).toBe(true)
  await advance(59999)
  expect(model).toHaveBeenCalledTimes(1)
  await advance(1)
  const done = await pending
  expect(done).toMatchObject({ state: 'answered', answer: { answers: result }, modelAnswerIds: ['count', 'format'] })
  expect(done.step).toBeUndefined()
  expect(new QuestionRequests('s', dir, () => {}).get('r')).toEqual(done)
})
it('三道题全程无人操作，生成时长不占下一题的秒数', async () => {
  const model = vi.fn(async ({ question }) => {
    await new Promise(resolve => setTimeout(resolve, 3000))
    return result.find(x => x.id === question.id)
  })
  const pending = book.ask('r', qs, undefined, model)
  await advance(60000)
  expect(step()?.timer).toBe('generating')
  await advance(3000)
  expect(step()?.timer).toBe(Date.now() + 60000)
  await advance(125999)
  expect(events.at(-1)?.state).toBe('pending')
  await advance(1)
  expect(await pending).toMatchObject({ modelAnswerIds: ['group', 'count', 'format'], answer: { answers: result } })
})
it('用户开始作答本题就暂停，翻回修改和跳过均生效，旧题和跨会话请求被拒绝', async () => {
  const model = vi.fn(async () => year)
  const pending = book.ask('r', qs, undefined, model)
  await advance(60000)
  expect(() => book.step('s', 'r', 'group', 'pause')).toThrow()
  expect(() => book.step('other', 'r', 'count', 'pause')).toThrow()
  book.step('s', 'r', 'count', 'pause')
  await advance(70000)
  expect(model).toHaveBeenCalledTimes(1)
  book.step('s', 'r', 'count', 'back')
  book.step('s', 'r', 'group', 'pause')
  book.step('s', 'r', 'group', { answer: { ...year, selected: ['按月'] } })
  expect(step()?.timer).toBe('paused')
  book.step('s', 'r', 'count', { answer: { id: 'count', selected: [] } })
  expect(step()?.timer).toBe(Date.now() + 60000)
  book.step('s', 'r', 'format', { answer: format })
  const done = await pending
  expect(done.modelAnswerIds).toBeUndefined()
  expect(done.answer?.answers).toEqual([{ ...year, selected: ['按月'] }, { id: 'count', selected: [] }, format])
})
it('回改前题后撤回依赖旧答案的代答，重新给足 60 秒并使用改后的条件', async () => {
  const month = { ...year, selected: ['按月'] }
  const model = vi.fn(async ({ previous }) => ({ ...count, custom: previous[0].answer.selected[0] + '去重' }))
  const pending = book.ask('r', qs, undefined, model)
  book.step('s', 'r', 'group', { answer: year })
  await advance(60000)
  book.step('s', 'r', 'format', 'back')
  book.step('s', 'r', 'count', 'back')
  expect(events.at(-1)?.modelAnswerIds).toEqual(['count'])
  book.step('s', 'r', 'group', 'pause')
  book.step('s', 'r', 'group', { answer: month })
  expect(step()).toEqual({ index: 1, timer: Date.now() + 60000, answers: [month] })
  expect(events.at(-1)?.modelAnswerIds).toBeUndefined()
  await advance(60000)
  book.step('s', 'r', 'format', { answer: format })
  expect(await pending).toMatchObject({
    answer: { answers: [month, { ...count, custom: '按月去重' }, format] }, modelAnswerIds: ['count'],
  })
})
it('乱序答题后改为跳过，按确认顺序撤回依赖项，保留真人填写的其他答案', async () => {
  const pending = book.ask('r', qs, undefined, async () => year)
  book.step('s', 'r', 'group', 'forward')
  book.step('s', 'r', 'count', { answer: count })
  book.step('s', 'r', 'format', 'back')
  book.step('s', 'r', 'count', 'back')
  await advance(60000)
  book.step('s', 'r', 'format', 'back')
  const skip = { id: 'count', selected: [] }
  book.step('s', 'r', 'count', { answer: skip })
  expect(step()?.answers).toEqual([skip])
  book.step('s', 'r', 'format', { answer: format })
  book.step('s', 'r', 'group', { answer: year })
  expect((await pending).answer?.answers).toEqual([year, skip, format])
})
it('回改首题不影响其他已确认的真人回答', () => {
  void book.ask('r', qs, undefined, async () => year)
  book.step('s', 'r', 'group', { answer: year })
  book.step('s', 'r', 'count', { answer: count })
  book.step('s', 'r', 'format', 'back')
  book.step('s', 'r', 'count', 'back')
  book.step('s', 'r', 'group', 'pause')
  expect(step()?.answers).toEqual([count])
})
it('暂停目标时保留已填答案，撤销正在生成的代答，并停止后续题的倒计时', async () => {
  let finish!: () => void, signal!: AbortSignal
  const pending = book.ask('r', qs, undefined, async input => {
    signal = input.signal
    await new Promise<void>(resolve => { finish = resolve })
    return count
  })
  book.step('s', 'r', 'group', { answer: year })
  await advance(60000)
  book.pauseCountdowns()
  expect(signal.aborted).toBe(true)
  finish()
  await advance(60000)
  expect(step()).toEqual({ index: 1, timer: 'paused', answers: [year] })
  book.step('s', 'r', 'count', { answer: count })
  expect(step()?.timer).toBe('paused')
  book.step('s', 'r', 'format', { answer: format })
  expect((await pending).answer?.answers).toEqual(result)
})
it('真人在补充答案里要求后续等待自己确认时停止代答', async () => {
  const model = vi.fn(async () => count)
  void book.ask('r', qs, undefined, model)
  book.step('s', 'r', 'group', { answer: { id: 'group', selected: [], custom: '按年分组，剩下的等我确认' } })
  expect(step()?.timer).toBe('manual')
  await advance(60000)
  expect(model).not.toHaveBeenCalled()
})
it.each(['pause', 'cancel', 'answer', 'abort'])('生成中 %s 让迟到的模型结果失效', async mode => {
  let finish!: () => void, signal!: AbortSignal
  const controller = new AbortController()
  const pending = book.ask('r', qs.slice(0, 1), controller.signal, async input => {
    signal = input.signal
    await new Promise<void>(resolve => { finish = resolve })
    return year
  })
  await advance(60000)
  if (mode === 'pause') book.step('s', 'r', 'group', 'pause')
  if (mode === 'cancel') book.answer('s', 'r')
  if (mode === 'answer') book.answer('s', 'r', { answers: [{ ...year, selected: ['按月'] }] })
  if (mode === 'abort') controller.abort()
  expect(signal.aborted).toBe(true)
  finish()
  await advance(61000)
  if (mode === 'pause') {
    expect(step()?.timer).toBe('paused')
    book.answer('s', 'r')
  }
  expect((await pending).state).toBe(mode === 'abort' ? 'interrupted' : mode === 'answer' ? 'answered' : 'cancelled')
  expect(events.filter(r => r.state !== 'pending')).toHaveLength(1)
  expect(events.at(-1)?.modelAnswerIds).toBeUndefined()
})
it.each([undefined, { ...year, selected: [] }, count, { ...year, selected: ['不存在'] }])('拒答或非法答案不默认选首项，继续等待真人 %#', async value => {
  const model = vi.fn(async () => value)
  const pending = book.ask('r', qs.slice(0, 1), undefined, model)
  await advance(120000)
  expect(model).toHaveBeenCalledTimes(1)
  expect(step()?.timer).toBe('manual')
  book.step('s', 'r', 'group', { answer: year })
  expect((await pending).answer).toEqual({ answers: [year] })
})

it('向后浏览不能误交未答的题，回到当前题时只有一个有效计时器', async () => {
  const model = vi.fn(async () => year)
  const pending = book.ask('r', qs.slice(0,2), undefined, model)
  await advance(45000)
  book.step('s', 'r', 'group', 'forward')
  expect(step()?.timer).toBe(Date.now()+60000)
  await advance(16000)
  expect(model).not.toHaveBeenCalled()
  book.step('s', 'r', 'count', { answer: count })
  expect(step()?.index).toEqual(0)
  await advance(60000)
  expect(await pending).toMatchObject({ answer: { answers: [year,count] }, modelAnswerIds:['group'] })
  expect(model).toHaveBeenCalledTimes(1)
})
