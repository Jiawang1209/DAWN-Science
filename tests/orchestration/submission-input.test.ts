import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { validateToolArguments } from '@earendil-works/pi-ai/utils/validation'
import { TaskContractSchema } from '../../src/protocol/task-contract.js'
import { TaskSubmission } from '../../src/orchestration/task-submission.js'
import type { RouteToolEvidence } from '../../src/runtime/analysis-route-evidence.js'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dawn-wire-'))
  for (const path of ['out.csv', 'analysis.R']) writeFileSync(join(root, path), 'test')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))
const read = (path: string, id = path): RouteToolEvidence => ({
  name: 'read', toolCallId: id, status: 'done', input: { path }, result: 'test',
})
function reviewer(records = [read('analysis.R', 'code'), read('notes.md'), read('out.csv', 'table')]) {
  const contract = TaskContractSchema.parse({
    inputs: ['out.csv', 'analysis.R'], submission: 'tool', resultType: 'review', requireReview: true,
  })
  return new TaskSubmission(contract, root, () => records)
}
const compact = {
  summary: 'checked', blockers: [], verification: { state: 'reviewed', note: 'read both' },
  data: { verdict: 'pass', findings: [], revisionInstructions: '' },
}
function wire(submission: TaskSubmission, args: unknown) {
  const tool = submission.tool()
  const prepared = tool.prepareArguments(args) as Parameters<typeof validateToolArguments>[1]['arguments']
  const validated = validateToolArguments(tool, { type: 'toolCall', name: tool.name, id: 't1', arguments: prepared })
  return tool.execute('t1', validated)
}

it('expands compact input before Pi validation, using only current declared reads and preserving the transcript', async () => {
  const s = reviewer(), original = structuredClone(compact)
  expect(s.tool().description).toContain('grep 不算核读')
  expect((await wire(s, compact)).isError).not.toBe(true)
  expect(compact).toEqual(original)
  expect(s.observation()).toEqual({ submissionAttempts: 1, invalidSubmissions: 0 })
  expect(s.receipt()?.state).toBe('accepted')
  expect(s.result()).toMatchObject({
    execution: {state:'not_run'}, verification: {toolCallIds:['table','code']}, deliverables: [],
    data: { kind:'review', verdict:'pass', reviewedPaths:['out.csv','analysis.R'] },
  })
  expect(s.result()?.data).not.toHaveProperty('revisionInstructions')
  expect(s.prepareArguments(compact)).toBe(compact)
})

it('keeps an explicit revise decision and its corrective instructions', async () => {
  const s = reviewer()
  await wire(s, { ...compact, verification:{state:'issues',note:'bad denominator'},
    data:{verdict:'revise', findings:['n should be n-1'], revisionInstructions:'change divisor'} })
  expect(s.receipt()?.state).toBe('blocked')
  expect(s.result()?.data).toMatchObject({ verdict:'revise', revisionInstructions:'change divisor' })
})

it.each([
  [read('other.csv')], [{...read('out.csv'),status:'error' as const}],
  [{...read('out.csv'),name:'grep'}], [read('out.csv','same'),read('out.csv','same')],
] as RouteToolEvidence[][])('cannot substitute absent, failed, search or ambiguous proof', async (...records) => {
  const s = reviewer([read('analysis.R'), ...records])
  expect(s.prepareArguments(compact)).not.toHaveProperty('data.reviewedPaths')
  expect((await wire(s, compact)).isError).toBe(true)
  expect(s.result()).toBeUndefined()
})

it('never overrides conflicting fields, fills scientific judgments or synthesizes execution', async () => {
  const s = reviewer()
  for (const args of [
    { ...compact, data:{findings:[]} },
    { ...compact, data:{...compact.data,reviewedPaths:['out.csv','wrong']} },
    { ...compact, data:{kind:'model-metrics',metrics:{}} },
    { ...compact, data:{...compact.data,verdict:'revise',findings:['fix me']} },
    { ...compact, blockers:undefined }, { ...compact, summary:undefined },
    { ...compact, verification:undefined },
  ]) expect(() => wire(s, args)).toThrow()
  expect((await wire(s, {...compact, verification:{...compact.verification,toolCallIds:['unknown']}})).isError).toBe(true)
  const worker = new TaskSubmission(TaskContractSchema.parse({submission:'tool',resultType:'model-metrics',
    access:'workspace-exec',outputs:['out.csv'],requireExecution:true}),root,()=>[
      {name:'bash',status:'done',toolCallId:'shell',result:'ok',execution:'ran'},
    ])
  const incomplete = {summary:'executed',blockers:[],data:{method:'mean'}}
  expect(worker.prepareArguments(incomplete)).toEqual({...incomplete,data:{...incomplete.data,kind:'model-metrics'}})
  expect(() => wire(worker,incomplete)).toThrow()
  expect(worker.result()).toBeUndefined()
})

it('does not prepare while a tool is active or relax the canonical submission API', async () => {
  const s = reviewer(), release = s.enter()
  expect(s.prepareArguments(compact)).toBe(compact)
  release()
  expect((await s.submit(compact)).isError).toBe(true)
  expect((await wire(s,compact)).isError).not.toBe(true)
})
