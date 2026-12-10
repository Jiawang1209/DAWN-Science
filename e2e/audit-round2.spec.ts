import Database from 'better-sqlite3'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ScheduleStore } from '../src/store/schedules.js'
import { 造到期运行, 造手动运行 } from '../src/schedule/domain.js'
import { test, expect, 在项目里开会话 } from './fixtures.js'

test.use({ dawnOptions: { gitInit: true } })

test('历史清理后重启真实 Electron，已到期的同一次任务不会再执行', async ({ dawn }) => {
  await 在项目里开会话(dawn.page)
  const id = await dawn.page.evaluate(async workspace => {
    const providers = await window.dawn!.invoke('getProviders', {})
    if (!providers.ok) throw new Error(JSON.stringify(providers.error))
    const agents = (providers.data as { agents: { kind: string; agentId: string }[] }).agents
    const saved = await window.dawn!.invoke('createSchedule', { name: '历史去重回归', prompt: '查看数据',
      agentId: agents.find(agent => agent.kind === 'native')!.agentId, workspace, permission: 'deny-risky',
      schedule: { kind: 'once', at: '2099-01-01T00:00:00Z', timeZone: 'UTC' } })
    if (!saved.ok) throw new Error(JSON.stringify(saved.error))
    return (saved.data as { id: string }).id
  }, dawn.workspace)
  const db = new Database(dawn.dbPath)
  let occurrenceId!: string
  try {
    const store = new ScheduleStore(db)
    const now = Date.now()
    const due = new Date(now - 60_000).toISOString()
    db.transaction(() => {
      const definition = { ...store.get(id)!, schedule: { kind: 'once' as const, at: due, timeZone: 'UTC' },
        createdAt: new Date(now - 120_000).toISOString(), updatedAt: new Date(now - 120_000).toISOString() }
      store.put(definition)
      const run = 造到期运行(definition, due)
      occurrenceId = run.id
      store.putRun({ ...run, status: 'succeeded', finishedAt: due })
      for (const age of [30_000, 20_000]) {
        const history = 造手动运行(definition, new Date(now - age).toISOString())
        store.putRun({ ...history, status: 'succeeded', finishedAt: history.scheduledFor })
      }
      store.prune(id, 2)
    })()
    expect(store.getRun(occurrenceId)).toBeUndefined()
  } finally { db.close() }

  const page = await dawn.重开()
  // A genuine execution also forces a scheduler pump after restart; no timed sleep.
  await page.evaluate(async id => {
    const result = await window.dawn!.invoke('runScheduleNow', { id })
    if (!result.ok) throw new Error(JSON.stringify(result.error))
  }, id)
  await expect.poll(async () => page.evaluate(async id => {
    const result = await window.dawn!.invoke('listScheduleRuns', { id, limit: 20 })
    if (!result.ok) throw new Error(JSON.stringify(result.error))
    return (result.data as { runs: { trigger: string; status: string }[] }).runs.map(run => ({ trigger: run.trigger, status: run.status }))
  }, id)).toEqual(Array.from({ length: 3 }, () => ({ trigger: 'manual', status: 'succeeded' })))
  const reopened = new Database(dawn.dbPath)
  try { expect(new ScheduleStore(reopened).getRun(occurrenceId)).toBeUndefined() }
  finally { reopened.close() }
  await page.getByRole('button', { name: '定时', exact: true }).click()
  await page.getByRole('button', { name: '定时任务操作：历史去重回归', exact: true }).click()
  await page.getByRole('menuitem', { name: '看它的记录', exact: true }).click()
  await expect(page.locator('.schedule-runs .skill-row')).toHaveCount(3)
  await expect(page.locator('.schedule-runs')).toContainText('成功')
})

test('真实文件审阅 IPC 对超过字节上限的表格明确返回未比较', async ({ dawn }) => {
  const path = join(dawn.workspace, 'large.csv')
  const before = 'id,value\n' + '1,2\n'.repeat(2_100_000)
  writeFileSync(path, before)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], { cwd: dawn.workspace })
  git('add', 'large.csv'); git('commit', '-q', '-m', 'seed large table')
  writeFileSync(path, before + '2,3\n')
  const result = await dawn.page.evaluate(async workspace => {
    const opened = await window.dawn!.invoke('openProject', { workspace })
    if (!opened.ok) throw new Error(JSON.stringify(opened.error))
    return window.dawn!.invoke('fileDiff', { projectId: (opened.data as { projectId: string }).projectId, path: 'large.csv' })
  }, dawn.workspace)
  expect(result).toMatchObject({ ok: true, data: { table: { kind: 'skipped', reason: expect.stringContaining('表太大') } } })
})
