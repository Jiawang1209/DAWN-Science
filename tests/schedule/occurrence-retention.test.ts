import { afterEach, describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrate } from '../../src/store/schema.js'
import { ScheduleStore } from '../../src/store/schedules.js'
import { Scheduler } from '../../src/schedule/scheduler.js'
import { 造到期运行, 造手动运行, type 定义 } from '../../src/schedule/domain.js'

const roots: string[] = []
const dbs: Database.Database[] = []
const schedulers: Scheduler[] = []
afterEach(async () => {
  for (const scheduler of schedulers.splice(0)) await scheduler.stop()
  for (const db of dbs.splice(0)) if (db.open) db.close()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})
const definition: 定义 = {
  id: 'd1', revision: 1, name: 'once', prompt: 'test', status: 'active',
  schedule: { kind: 'once', at: '2026-12-10T00:00:00.000Z', timeZone: 'UTC' },
  agentId: 'a', permission: 'deny-risky',
  createdAt: '2026-12-09T00:00:00.000Z', updatedAt: '2026-12-09T00:00:00.000Z',
}
function newerHistory(store: ScheduleStore) {
  for (let index = 1; index <= 2; index++) {
    const run = 造手动运行(definition, `2026-12-10T00:0${index}:00.000Z`)
    store.putRun({ ...run, status: 'succeeded', finishedAt: run.scheduledFor })
  }
  store.prune(definition.id, 2)
  expect(store.runs(definition.id)).toHaveLength(2)
  expect(store.runs(definition.id).every(run => run.trigger === 'manual')).toBe(true)
}

describe('occurrence claims survive display-history retention', () => {
  it('does not execute the same due occurrence after pruning and a database reopen', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dawn-occurrence-')); roots.push(root)
    const path = join(root, 'state.sqlite')
    let db = new Database(path); dbs.push(db); migrate(db)
    let store = new ScheduleStore(db); store.put(definition)
    let executions = 0
    const scheduler = () => {
      const currentStore = store
      const s = new Scheduler({ store: currentStore, now: () => '2026-12-10T00:03:00.000Z',
        执行: async () => {
          executions++
          // Bound the failure case: an old implementation must fail, not loop forever.
          if (executions > 1) currentStore.put({ ...definition, status: 'paused' })
          return { status: 'succeeded' }
        }, 补跑窗口毫秒: 15 * 60_000, 最多并发: 1, 每条留几条记录: 2, log: () => {} })
      schedulers.push(s)
      return s
    }
    const first = scheduler()
    await first.pumpOnce(); await first.等跑完(); await first.stop()
    expect(executions).toBe(1)
    newerHistory(store)
    db.close()
    db = new Database(path); dbs.push(db); migrate(db)
    store = new ScheduleStore(db)
    const restarted = scheduler()
    await restarted.pumpOnce(); await restarted.等跑完()
    expect(executions).toBe(1)
    expect(store.runs(definition.id)).toHaveLength(2)
    expect(store.getRun(造到期运行(definition, '2026-12-10T00:00:00.000Z').id)).toBeUndefined()
  })

  it('does not retain a claim if the receipt write fails', () => {
    const db = new Database(':memory:'); dbs.push(db); migrate(db)
    const store = new ScheduleStore(db)
    const run = 造到期运行(definition, '2026-12-10T00:00:00.000Z')
    expect(() => store.putRun({ ...run, prompt: null as unknown as string })).toThrow()
    expect(store.getRun(run.id)).toBeUndefined()
    expect(store.hasOccurrence(run.occurrenceKey)).toBe(false)
  })

  it.each(['queued', 'running', 'succeeded', 'failed', 'skipped', 'cancelled'] as const)('backfills v20 %s receipts before they are pruned, idempotently', status => {
    const db = new Database(':memory:'); dbs.push(db); migrate(db)
    // Emulate the v20 database, which has receipts but no independent claim table.
    db.exec('DROP TABLE IF EXISTS schedule_occurrences')
    db.exec("UPDATE schema_meta SET value='20' WHERE key='version'")
    const run = 造到期运行(definition, '2026-12-10T00:00:00.000Z')
    db.prepare(`INSERT INTO schedule_runs (id,schedule_id,revision,occurrence_key,trigger,scheduled_for,status,prompt)
      VALUES (?,?,?,?,?,?,?,?)`).run(run.id, run.scheduleId, run.revision, run.occurrenceKey, run.trigger, run.scheduledFor, status, run.prompt)
    migrate(db); migrate(db)
    const store = new ScheduleStore(db)
    store.put(definition)
    if (status === 'queued' || status === 'running') store.putRun({ ...store.getRun(run.id)!, status: 'failed' })
    newerHistory(store)
    expect(store.getRun(run.id)).toBeUndefined()
    expect(new ScheduleStore(db).hasOccurrence(run.occurrenceKey)).toBe(true)
    store.delete(definition.id)
    expect(store.hasOccurrence(run.occurrenceKey)).toBe(true)
  })
})
