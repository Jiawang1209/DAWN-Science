import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from 'vitest'
import type { ResearchRow } from '../../src/evaluation/research-tasks.js'
import type { TeamSnapshot } from '../../src/protocol/events.js'

// An approved workspace-exec task requires the macOS process sandbox. Missing
// sandbox-exec on a Mac is a regression, so don't derive expectations from PATH.
export const supportsApprovedWorker = process.platform === 'darwin'

export function expectSandboxRefusal(tasks: TeamSnapshot['tasks']) {
  const analysis = tasks.find(task => task.contract?.resultType === 'model-metrics')
  expect(analysis).toMatchObject({
    status: 'failed', attempt: 1,
    output: expect.stringContaining('没有可用的 macOS 进程沙箱，拒绝降级为普通执行'),
  })
  expect(analysis?.receipt).toBeUndefined()
  expect(tasks.find(task => task.contract?.resultType === 'review')).toMatchObject({
    status: 'pending', attempt: 0, dependencies: [analysis!.id],
  })
}

// These fixtures run each known-unit case once. On unsupported platforms the
// single arm must still succeed and the failed worker must never count as a pair.
export function expectApprovedPairs(out: string, report: {
  rows: ResearchRow[]
  qualifiedPairs: number
  completePairs: number
}, known = 1) {
  if (supportsApprovedWorker) {
    expect(report.qualifiedPairs, JSON.stringify(report.rows)).toBe(known)
    return
  }
  expect(report).toMatchObject({ qualifiedPairs: 0, completePairs: 0 })
  const rows = report.rows.filter(row => row.caseId !== 'unknown-unit')
  const multi = rows.filter(row => row.mode === 'multi')
  expect(rows).toHaveLength(known * 2)
  expect(multi).toHaveLength(known)
  for (const row of multi) {
    expect(rows.find(r => r.caseId === row.caseId && r.mode === 'single')).toMatchObject({
      terminal: 'accepted', success: true, inputPreserved: true,
    })
    expect(row).toMatchObject({
      terminal: 'failed', success: false, falseAcceptance: false, inputPreserved: true,
      versions: [], phaseUsage: { review: { scopes: 0, state: 'not-run' } },
    })
    const trial = join(out, readdirSync(out).find(name => name.startsWith(row.caseId + '-multi-'))!)
    const teams = join(trial, 'session', 'teams')
    const team = JSON.parse(readFileSync(join(teams, readdirSync(teams)[0]!, 'team.json'), 'utf8'))
    expectSandboxRefusal(team.tasks)
    for (const file of ['analysis.py', 'result.json', 'report.md'])
      expect(existsSync(join(trial, 'results', file))).toBe(false)
  }
}
