import { resolve } from 'node:path'
import type { TaskContract } from '../protocol/task-contract.js'
import type { RouteToolEvidence } from '../runtime/analysis-route-evidence.js'
import { executionEvidenceTool } from '../runtime/route-evidence-rules.js'

type Fields = Record<string, unknown>
const object = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/** Pick only current successful reads of the exact frozen inputs. Never use a
 * grep hit, a background source, or a caller-provided filename as proof. */
function inputReads(contract: TaskContract, workspace: string, records: readonly RouteToolEvidence[]) {
  const counts = new Map<string, number>()
  const reads = new Map<string, string[]>()
  for (const record of records) {
    const id = record.toolCallId
    counts.set(id, (counts.get(id) ?? 0) + 1)
    if (record.status !== 'done' || record.name !== 'read' || !object(record.input) ||
        typeof record.input.path !== 'string') continue
    const path = resolve(workspace, record.input.path)
    const ids = reads.get(path) ?? []
    ids.push(id)
    reads.set(path, ids)
  }
  const ids: string[] = []
  for (const path of contract.inputs) {
    const found = reads.get(resolve(workspace, path))
    if (!found?.length || found.some(id => !id || id.trim() !== id || counts.get(id) !== 1)) return
    ids.push(...found)
  }
  return ids
}

/** Pi runs this before JSON-schema validation. Preserve the original assistant
 * message and every explicit value. Canonical parsing and acceptance still run. */
export function prepareSubmissionInput(
  input: unknown, contract: TaskContract, workspace: string, records: readonly RouteToolEvidence[],
): unknown {
  if (contract.submission !== 'tool' || !contract.resultType || !object(input) || !object(input.data)) return input
  const data = { ...input.data }
  if (!Object.hasOwn(data, 'kind')) data.kind = contract.resultType
  if (data.kind !== contract.resultType) return input
  const result: Fields = { ...input, data }
  if (!contract.outputs.length && !Object.hasOwn(result, 'deliverables')) result.deliverables = []
  if (contract.access === 'read-only' && !Object.hasOwn(result, 'execution') &&
      !records.some(r => executionEvidenceTool(r.name) || r.execution === 'ran' || r.execution === 'failed')) {
    result.execution = { state: 'not_run', note: '只读任务，未运行代码' }
  }
  if (data.kind === 'review' && (data.verdict === 'pass' || data.verdict === 'blocked') &&
      (data.revisionInstructions === null ||
       (typeof data.revisionInstructions === 'string' && !data.revisionInstructions.trim()))) {
    delete data.revisionInstructions
  }
  const verification = input.verification
  if (contract.access === 'read-only' && (data.kind === 'review' || data.kind === 'data-summary') &&
      object(verification) && (verification.state === 'reviewed' || verification.state === 'issues')) {
    const ids = inputReads(contract, workspace, records)
    if (ids?.length) {
      if (data.kind === 'review' && !Object.hasOwn(data, 'reviewedPaths')) data.reviewedPaths = [...contract.inputs]
      if (!Object.hasOwn(verification, 'toolCallIds')) result.verification = { ...verification, toolCallIds: ids }
    }
  }
  return result
}
