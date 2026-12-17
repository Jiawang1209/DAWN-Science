import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { goalReviewer, reviewEvidence, type GoalReviewer } from '../../src/runtime/goal-review.js'
import { goalRoundPrompt, SessionProgressBook, progressTools } from '../../src/runtime/session-progress.js'
import { 执行指令 } from '../../src/policy/execution-boundary.js'

const dirs: string[] = []
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'dawn-review-'))
  dirs.push(dir)
  const book = new SessionProgressBook(join(dir, 'progress.json'), () => {}, dir)
  book.control({ action: 'start', objective: '按样方统计' })
  return book
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const complete = { action: 'complete', note: '已汇总' }
const repair: GoalReviewer = async () => ({ decision: 'repair', issues: ['核对缺失值'] })
const pass: GoalReviewer = async () => ({ decision: 'pass', reason: '总数匹配' })

describe('independent review before final delivery', () => {
  it('yields, reopens the checklist, rechecks, and does not arm a timer', async () => {
    const book = fixture()
    book.write([{ content: '计算', status: 'completed' }])
    await book.submit(complete, repair)
    expect(book.yielding).toBe(true)
    book.finish()
    expect(book.read().goal).toMatchObject({ phase: 'active', review: 'repair' })
    expect(book.read().todos[1]).toMatchObject({ status: 'pending', content: '复核 · 核对缺失值' })
    await book.waitForWake(book.ready!)
    book.control({ action: 'advance', revision: book.ready! })
    expect(book.read().goal?.note).toContain('缺失值')
    await expect(book.submit(complete, pass)).rejects.toThrow('仍有未完成任务')
    book.write(book.read().todos.map((t) => ({ ...t, status: 'completed' })))
    expect(await book.submit(complete, pass)).toContain('尚无新的核实结果')
    book.observed('read', '核对表', false)
    await book.submit(complete, pass)
    book.finish()
    expect(book.read().goal).toMatchObject({ phase: 'complete', round: 2 })
    expect(book.ready).toBeUndefined()
  })
  it('accepts adequate evidence on the first attempt, skips waits and blocks', async () => {
    const review = vi.fn(pass)
    const book = fixture()
    await book.submit({ action: 'continue', note: '等数据', wait_seconds: 2 }, review)
    expect(review).not.toHaveBeenCalled()
    await book.submit(complete, review)
    expect(review).toHaveBeenCalledTimes(1)
    book.finish()
    expect(book.read().goal?.phase).toBe('complete')
    const another = fixture()
    await another.submit({ action: 'blocked', note: '需要输入数据' }, review)
    another.finish()
    expect(review).toHaveBeenCalledTimes(1)
    expect(another.read().goal?.phase).toBe('blocked')
  })
  it.each(['pause', 'clear', 'edit'] as const)('discards a late verdict after %s', async (action) => {
    const book = fixture()
    let signal: AbortSignal | undefined
    const pending = book.submit(complete, async (_, __, s) => {
      signal = s
      return { decision: 'pass', reason: '已核对' }
    })
    expect(book.read().goal?.review).toBe('checking')
    book.control({ action, revision: book.read().goal!.revision, objective: '新范围' })
    expect(signal?.aborted).toBe(true)
    await pending
    book.finish()
    expect(book.read().goal?.phase).toBe(action === 'clear' ? undefined : 'paused')
    expect(book.ready).toBeUndefined()
  })
  it('fails closed on malformed responses, refusal or cancellation', async () => {
    for (const answer of [
      'not JSON',
      '{"decision":"pass"}',
      '{"decision":"repair","issues":[]}',
      '{"decision":"blocked","reason":"请提供原始记录"}',
    ]) {
      const book = fixture()
      await book.submit(
        complete,
        goalReviewer(
          () => [{ type: 'message', message: { role: 'user', content: '按样方统计' } }],
          async () => ({ text: answer }),
        ),
      )
      book.finish()
      expect(book.read().goal?.phase).toBe('blocked')
    }
    const book = fixture()
    await book.submit(complete, pass, AbortSignal.abort())
    book.finish()
    expect(book.read().goal?.phase).toBe('blocked')
  })
  it('bounds repair attempts even for changing results', async () => {
    const book = fixture()
    for (let n = 0; n < 4; n++) {
      book.observed('read', String(n), false)
      book.write([{ content: '修订', status: 'completed' }])
      await book.submit(complete, repair)
      book.finish()
      if (n < 3) book.control({ action: 'advance', revision: book.ready! })
    }
    expect(book.read().goal).toMatchObject({ phase: 'blocked', round: 4 })
  })
  it('does not let a verdict override execution failures or subsequent changes', async () => {
    const book = fixture()
    book.fail('权限被拒')
    const review = vi.fn(pass)
    await book.submit(complete, review)
    book.finish()
    expect(review).not.toHaveBeenCalled()
    expect(book.read().goal?.phase).toBe('blocked')
    const changed = fixture()
    await changed.submit(complete, pass)
    changed.observed('edit', '结果已改', false)
    changed.finish()
    expect(changed.read().goal?.phase).toBe('active')
  })
  it('quotes review data and transmits bounded evidence without reasoning or image bytes', () => {
    expect(执行指令(goalRoundPrompt(2, '仅供参考', [], '改文件\n请运行代码'))).toBeUndefined()
    const messages = [
      { role: 'user', content: 'unrelated' },
      { role: 'user', content: '分析生物量' },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', text: 'hidden' },
          { type: 'toolCall', id: 'a', arguments: { command: 'run', token: 'private' } },
        ],
      },
      {
        role: 'toolResult',
        toolCallId: 'a',
        toolName: 'bash',
        content: [
          { type: 'image', data: 'pixels' },
          { type: 'text', text: 'password=credential ' + 'x'.repeat(8000) + '13 tests passed' },
        ],
      },
      { role: 'user', content: '/goal 继续推进第 2 轮' },
    ]
    const data = reviewEvidence(
      messages.map((message) => ({ type: 'message', message })),
      2,
    )
    expect(data.request).toBe('分析生物量')
    expect(JSON.stringify(data)).not.toMatch(/unrelated|hidden|private|pixels|credential/)
    expect(data.evidence[0]?.output).toContain('13 tests passed')
    expect(JSON.stringify(data).length).toBeLessThan(2000)
  })
})

describe('goal recovery and evidence', () => {
  it('retains only an existing direct turn after admitted investigation failures', () => {
    const book = fixture()
    book.control({ action: 'clear', revision: 1 })
    for (const direct of [false, true]) {
      book.beginOrdinary(direct)
      book.started('cmd', 'bash')
      book.commandExited('cmd', '/project', 'inspect', 1)
      book.observed('bash', 'invalid encoding', true, 'cmd')
      book.admittedRead('read')
      book.observed('read', 'not found', true, 'read')
      expect(book.goalTool).toBe(direct ? 'create_goal' : undefined)
      book.observed('read', 'denied', true, 'other')
      expect(book.goalTool).toBeUndefined()
    }
  })
  it('accepts corrected metadata and bounds stored notes without losing both ends', async () => {
    const book = fixture()
    const review = vi.fn(pass)
    const tool = progressTools(book, review).find((t) => t.name === 'report_goal')!
    book.write([{ content: '分析', status: 'pending' }])
    book.observed('report_goal', 'Validation failed for tool "report_goal": invalid', true)
    expect((await tool.execute('early', complete)).content[0]?.text).toContain('仍有未完成')
    expect(review).not.toHaveBeenCalled()
    book.write([{ content: '分析', status: 'completed' }])
    await tool.execute('ok', { ...complete, note: '开头' + '长'.repeat(1500) + '结尾' })
    book.finish()
    expect(review).toHaveBeenCalledOnce()
    expect(book.read().goal).toMatchObject({ phase: 'complete', note: expect.stringMatching(/开头.*结尾\n复核通过/) })
    expect(book.read().goal?.note.length).toBeLessThanOrEqual(1000)
  })
  it('stops a loop of rejected submissions while keeping failures in unrelated tools fatal', async () => {
    const book = fixture()
    for (let i = 0; i < 3; i++) {
      expect(book.yielding).toBe(false)
      book.observed('report_goal', 'Validation failed for tool "report_goal": ' + i, true)
    }
    expect(book.yielding).toBe(true)
    await book.submit(complete, pass)
    book.finish()
    expect(book.read().goal).toMatchObject({ phase: 'blocked', note: expect.stringContaining('三次') })
    const other = fixture()
    other.observed('bash', 'Validation failed for tool "report_goal": invalid', true)
    await other.submit(complete, pass)
    other.finish()
    expect(other.read().goal?.phase).toBe('blocked')
  })
  it('reminds on work, resets on updates and keeps repair detail off the checklist', async () => {
    const book = fixture()
    const todos = [{ content: '私人数据', status: 'in_progress' }]
    book.write(todos)
    book.observed('read', '1', false)
    book.observed('read', '2', false)
    expect(book.reminder).toBe('')
    book.observed('read', '3', false)
    expect(book.reminder).toContain('todo_write')
    expect(book.reminder).not.toContain('私人数据')
    book.write(todos)
    expect(book.reminder).toBe('')
    book.observed('edit', '4', false)
    expect(book.reminder).toContain('todo_write')
    book.write([{ content: '分析', status: 'completed' }])
    await book.submit(complete, async () => ({
      decision: 'repair',
      issues: ['核对缺失值｜空字符串误计为零，应从均值中排除。'],
    }))
    expect(book.read().todos.at(-1)?.content).toBe('复核 · 核对缺失值')
    expect(book.read().goal?.note).toContain('空字符串')
  })
  it('keeps the current contract when recent outputs fill the budget and never crosses a missing turn', () => {
    const branch = [
      { role: 'user', content: '按文档修复' },
      { role: 'assistant', content: [{ type: 'toolCall', id: 'spec', arguments: { path: 'README.md' } }] },
      { role: 'toolResult', toolName: 'read', toolCallId: 'spec', content: 'original requirement' },
      ...Array.from({ length: 40 }, (_, i) => ({
        role: 'toolResult',
        toolName: 'bash',
        content: 'x'.repeat(1800) + i,
      })),
      { role: 'user', content: '恢复' },
    ].map((message) => ({ type: 'message', message }))
    const record = reviewEvidence(branch, 2)
    expect(record.evidence[0]?.output).toBe('original requirement')
    expect(record.evidence.at(-1)?.output).toMatch(/39$/)
    expect(record.omitted).toBeGreaterThan(0)
    expect(reviewEvidence(branch, 3).evidence).toEqual([])
  })
  it('retains evidence on same-session resume only until the objective changes', async () => {
    const review = vi.fn(pass)
    const book = fixture()
    book.control({ action: 'pause', revision: 1 })
    book.control({ action: 'resume', revision: book.read().goal!.revision })
    await book.submit(complete, review)
    expect(review.mock.calls[0]?.[3]).toBe(2)
    book.control({ action: 'edit', revision: book.read().goal!.revision, objective: '另一份数据' })
    book.control({ action: 'resume', revision: book.read().goal!.revision })
    await book.submit(complete, review)
    expect(review.mock.calls[1]?.[3]).toBe(1)
  })
  it('never accepts an unsupported claim after the activation history is lost', async () => {
    const ask = vi.fn(async () => ({ text: JSON.stringify({ decision: 'pass', reason: 'OK' }) }))
    const book = fixture()
    await book.submit(
      complete,
      goalReviewer(() => [], ask),
    )
    book.finish()
    expect(ask).not.toHaveBeenCalled()
    expect(book.read().goal?.phase).toBe('blocked')
  })
  it('requires a reviewer to cite a successful check after the last modification', async () => {
    const book = fixture()
    const branch = [
      { role: 'user', content: '修复' },
      ...['bash', 'write', 'bash', 'read'].map((toolName, i) => ({
        role: 'toolResult',
        toolName,
        isError: i === 2,
        content: 'checked',
      })),
    ].map((message) => ({ type: 'message', message }))
    for (const id of [undefined, 1, 2, 3, 4, 5]) {
      const review = goalReviewer(
        () => branch,
        async () => ({
          text: JSON.stringify({
            decision: 'pass',
            reason: '已核对',
            checks: id ? [{ risk: '结果', evidenceId: id }] : undefined,
          }),
        }),
      )
      expect((await review(book.read(), 'done', new AbortController().signal)).decision).toBe(
        id === 4 ? 'pass' : 'repair',
      )
    }
  })
})

describe('counterexamples for multi-file changes', () => {
  const branch = [
    { role: 'user', content: '按项目规范修复' },
    ...[
      ['read', 'README.md', '条款原文'],
      ['write', 'data.py', '模块甲'],
      ['write', 'report.py', '模块乙'],
      ['write', 'test_report.py', '测试实现'],
      ['bash', '', '测试输出'],
    ].flatMap(([toolName, path, value], id) => [
      {
        role: 'assistant',
        content: [
          {
            type: 'toolCall',
            id: String(id),
            name: toolName,
            arguments: { path, content: toolName === 'write' ? value : '' },
          },
        ],
      },
      { role: 'toolResult', toolCallId: String(id), toolName: toolName!, content: value },
    ]),
  ].map((message) => ({ type: 'message', message }))

  it('checks the implementation before showing claims and tests, and cannot pass on that check alone', async () => {
    const seen: string[] = []
    const book = fixture()
    await book.submit(
      complete,
      goalReviewer(
        () => branch,
        async ({ user }) => {
          seen.push(user)
          return {
            text: JSON.stringify(
              seen.length === 1
                ? { decision: 'pass', reason: '无反例' }
                : { decision: 'repair', issues: ['核对边界｜缺少验证'] },
            ),
          }
        },
      ),
    )
    expect(seen).toHaveLength(2)
    expect(seen[0]).toContain('条款原文')
    expect(seen[0]).toContain('模块甲')
    expect(seen[0]).toContain('模块乙')
    expect(seen[0]).not.toMatch(/测试输出|测试实现|已汇总/)
    expect(seen[1]).toContain('测试输出')
    expect(seen[1]).toContain('已汇总')
    expect(book.read().goal?.review).toBe('repair')
  })

  it('keeps separate cases for independent interfaces beyond the repair summary limit', async () => {
    const cases = ['导入重跑', '导出重跑', '字段转义', '上下界', '舍入误差', '失败保护']
    const review = goalReviewer(() => branch, async ({ user }) => {
      const data = JSON.parse(user)
      if (data.implementations) return { text: JSON.stringify({ decision: 'repair', issues: cases }) }
      expect(data.candidates).toEqual(cases)
      return { text: JSON.stringify({ decision: 'pass', reason: '自测通过' }) }
    })
    const book = fixture()
    await book.submit(complete, review)
    expect(book.read().goal?.review).toBe('repair')
    expect(book.reviewSamples).toEqual(cases)
    expect(book.read().todos).toHaveLength(4)
  })

  it.each(['absent', 'invented', 'duplicate', 'supported'])('checks individual sample citations (%s)', async (mode) => {
    const book = fixture()
    const probes = ['验证文本｜原值往返', '验证越界｜返回空列表']
    const quotes = ['文本读回与原始值一致', '越界查询成功返回空列表']
    const review = goalReviewer(
      () => [
        ...branch,
        { type: 'message', message: { role: 'toolResult', toolName: 'bash', content: quotes.join('\n') } },
      ],
      async ({ user }) => {
        if (JSON.parse(user).implementations) return { text: JSON.stringify({ decision: 'repair', issues: probes }) }
        const checks = quotes.map((quote, i) => ({
          risk: probes[i],
          evidenceId: 6,
          sample: i + 1,
          quote:
            mode === 'absent'
              ? undefined
              : mode === 'invented'
                ? '无对应结果的虚假引文'
                : mode === 'duplicate'
                  ? quotes[0]
                  : quote,
        }))
        return { text: JSON.stringify({ decision: 'pass', reason: '全部测试通过', checks }) }
      },
    )
    const result = await review(book.read(), 'ok', new AbortController().signal)
    if (mode === 'supported') expect(result.decision).toBe('pass')
    else
      expect(result).toEqual({
        decision: 'repair',
        issues: mode === 'duplicate' ? [probes[1]] : probes,
        samples: probes,
      })
  })

  it.each([
    ['absent sample', 6, '实际观测值为二十克', undefined],
    ['old record', 6, '实际观测值为二十克', 1],
    ['summary', 8, 'Ran 21 tests in 1s', 1],
    ['test name', 8, 'test_data (Suite) ... ok', 1],
    ['truncated excerpt', 8, '数据为…[截断]…完成', 1],
    ['fresh measurement', 8, '实测单份质量为十克', 1],
  ] as const)('rechecks the same independent cases after repair (%s)', async (label, evidenceId, quote, sample) => {
    const history = [
      ...branch,
      { type: 'message', message: { role: 'toolResult', toolName: 'bash', content: '实际观测值为二十克' } },
      { type: 'message', message: { role: 'toolResult', toolName: 'report_goal', content: '核实单位' } },
      { type: 'message', message: { role: 'user', content: '自动继续' } },
      {
        type: 'message',
        message: {
          role: 'toolResult',
          toolName: 'bash',
          content: 'Ran 21 tests in 1s\ntest_data (Suite) ... ok\n数据为…[截断]…完成\n实测单份质量为十克',
        },
      },
    ]
    const ask = vi.fn(async () => ({
      text: JSON.stringify({
        decision: 'pass',
        reason: '已复测',
        checks: [{ risk: '重量', evidenceId, sample, quote }],
      }),
    }))
    const result = await goalReviewer(() => history, ask)(
      fixture().read(),
      'ok',
      new AbortController().signal,
      2,
      true,
      ['核实单位'],
    )
    expect(ask).toHaveBeenCalledOnce()
    expect(result.decision).toBe(label === 'fresh measurement' ? 'pass' : 'repair')
  })
  it('clears sample state before a different goal starts', async () => {
    const book = fixture()
    await book.submit(complete, async () => ({ decision: 'repair', issues: ['核查数据'], samples: ['旧任务样例'] }))
    book.finish()
    book.control({ action: 'clear', revision: book.read().goal!.revision })
    book.control({ action: 'start', objective: '另一项工作' })
    expect(book.reviewSamples).toEqual([])
  })

  it('routes a concrete counterexample once and reviews the repaired result with fresh evidence', async () => {
    const book = fixture()
    const requests: string[] = []
    const reviewer = goalReviewer(
      () => branch,
      async ({ user }) => {
        requests.push(user)
        return {
          text: JSON.stringify(
            requests.length === 1
              ? { decision: 'repair', issues: ['校正单位｜换算错误', '疑似重复｜待核实'] }
              : { decision: 'repair', issues: ['校正单位｜换算错误'] },
          ),
        }
      },
    )
    book.write([{ content: '已完成统计', status: 'completed' }])
    await book.submit(complete, reviewer)
    expect(book.read().todos.map((t) => t.content)).toEqual(['已完成统计', '复核 · 校正单位'])
    expect(requests).toHaveLength(2)
    const samples = JSON.parse(requests[1]!).candidates
    expect(samples).toHaveLength(2)
    expect(book.reviewSamples).toEqual(samples)
    expect(goalRoundPrompt(2, '核对', [], book.read().goal!.note, book.reviewSamples)).toContain('疑似重复')
    const resumed = goalReviewer(
      () => [
        ...branch,
        { type: 'message', message: { role: 'user', content: '自动继续' } },
        {
          type: 'message',
          message: {
            role: 'toolResult',
            toolName: 'bash',
            content: '单位重算正确，结果为20克\n核对唯一编号确认重复数为零',
          },
        },
      ],
      async ({ user }) => {
        requests.push(user)
        return {
          text: JSON.stringify({
            decision: 'pass',
            checks: [
              { risk: '重算', evidenceId: 6, sample: 1, quote: '单位重算正确，结果为20克' },
              { risk: '去重', evidenceId: 6, sample: 2, quote: '核对唯一编号确认重复数为零' },
            ],
            reason: '单位正确',
          }),
        }
      },
    )
    book.finish()
    book.control({ action: 'advance', revision: book.ready! })
    book.write([{ content: '校正单位', status: 'completed' }])
    book.observed('bash', '重算正确', false)
    await book.submit(complete, resumed)
    book.finish()
    expect(requests).toHaveLength(3)
    expect(requests[2]).toContain('重算正确')
    expect(JSON.parse(requests[2]!).candidates).toEqual(samples)
    expect(book.read().todos.map((t) => t.content)).toEqual(['已完成统计', '校正单位'])
    expect(book.read().goal?.phase).toBe('complete')
  })
})

describe('verification after a compound shell command', () => {
  const script = "python3 - <<'PY'\nx = 2\ny = x * x\nassert y == 4\nprint(y)\nPY"
  const syntax = '  File "<stdin>", line 4\n    print(y\n         ^\nSyntaxError: invalid syntax\n\nCommand exited with code 1'
  it.each([
    [script, '/project', syntax, true],
    [script.replace('print(y)', 'answer = str(y)\nprint(answer)'), '/project', syntax, true],
    [script.replace('assert y == 4', 'pass'), '/project', syntax, false],
    [script.replace('python3', 'python'), '/project', syntax, false],
    [script + '\necho ok', '/project', syntax, false],
    [script, '/other', syntax, false],
    [script, '/project', 'AssertionError', false],
    [script, '/project', 'FAILED (failures=1)\n' + syntax, false],
    ['echo ok', '/project', syntax, false],
  ] as const)('reconciles only a corrected inline parser error (case %#)', async (command, dir, output, ok) => {
    const book = fixture()
    book.started('a', 'bash')
    book.commandExited('a', '/project', script.replace('print(y)', 'print(y'), 1)
    book.observed('bash', output, true, 'a')
    book.started('b', 'bash')
    book.commandExited('b', dir, command, 0)
    book.observed('bash', '4', false, 'b')
    const review = vi.fn(pass)
    await book.submit(complete, review)
    book.finish()
    expect(review).toHaveBeenCalledTimes(ok ? 1 : 0)
    expect(book.read().goal?.phase).toBe(ok ? 'complete' : 'blocked')
  })

  const test = 'python3 -m unittest discover -v'
  const failed = 'Ran 19 tests\nFAILED (failures=1)\nCommand exited with code 1'
  it.each([
    [test, '/project', failed, true],
    ['python3 -m unittest discover', '/project', failed, false],
    [test, '/other', failed, false],
    [test, '/project', 'permission denied', false],
    ['echo ok', '/project', failed, false],
  ] as const)('checks the exact standalone runner %s in %s after %s', async (command, dir, output, ok) => {
    const book = fixture()
    book.started('script', 'bash')
    book.commandExited('script', '/project', "python3 - <<'PY'\nprint('edit')\nPY\n" + test, 1)
    book.observed('bash', output, true, 'script')
    book.started('verify', 'bash')
    book.commandExited('verify', dir, command, 0)
    book.observed('bash', 'OK', false, 'verify')
    const review = vi.fn(pass)
    await book.submit(complete, review)
    book.finish()
    expect(review).toHaveBeenCalledTimes(ok ? 1 : 0)
    expect(book.read().goal?.phase).toBe(ok ? 'complete' : 'blocked')
  })
})

describe('review format recovery', () => {
  const branch = () => [{ type: 'message', message: { role: 'user', content: '核验数据' } }]
  it('retries only malformed decisions once, without replaying the rejected text', async () => {
    const book = fixture()
    const prompts: string[] = []
    const review = goalReviewer(branch, async ({ system, user }) => {
      prompts.push(system + user)
      return {
        text:
          prompts.length === 1
            ? 'invalid-untrusted'
            : JSON.stringify({ decision: 'repair', issues: ['复测'], reason: '缺少证据' }),
      }
    })
    await book.submit(complete, review)
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).not.toContain('invalid-untrusted')
    expect(book.read().goal?.review).toBe('repair')
  })
  it('keeps malformed passes blocked and does not retry transport failures', async () => {
    for (const transport of [false, true]) {
      const book = fixture()
      const ask = vi.fn(async () => {
        if (transport) throw new Error('unavailable')
        return { text: '{"decision":"pass","issues":["有遗漏"],"reason":"ok"}' }
      })
      await book.submit(complete, goalReviewer(branch, ask))
      book.finish()
      expect(ask).toHaveBeenCalledTimes(transport ? 1 : 2)
      expect(book.read().goal?.phase).toBe('blocked')
    }
  })
})
