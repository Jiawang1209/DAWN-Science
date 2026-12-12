import { scriptEditDiff, type ScriptDiffLine } from './code-editor-ai.js'
import { t } from './i18n/index.js'
import type { CodeDocument } from './state/code-editor.js'

export type Revision = { id: string; before: string; after: string; label: string }

export function blockStarts(lines: ScriptDiffLine[]) {
  return lines.flatMap((line, i) => line.kind !== 'context' && (!i || lines[i - 1]!.kind === 'context') ? [i] : [])
}

export type PreparedRevision = Revision & { lines: ScriptDiffLine[] }

/** Select whole runs of edits. Use source slices including terminators, never display strings. */
export function acceptBlocks(before: string, after: string, omitted: readonly number[], prepared?: ScriptDiffLine[]) {
  if (!omitted.length) return after
  const lines = prepared ?? scriptEditDiff(before, after)
  const keep = new Set(omitted)
  const old = before.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const next = after.match(/[^\n]*\n|[^\n]+$/g) ?? []
  let skip = false
  return lines.map((line, i) => {
    if (line.kind === 'context') return old[line.oldLine! - 1]
    if (!i || lines[i - 1]!.kind === 'context') skip = keep.has(i)
    if (skip) return line.kind === 'del' ? old[line.oldLine! - 1] : ''
    return line.kind === 'add' ? next[line.newLine! - 1] : ''
  }).join('')
}

export function unfence(raw: string) {
  return raw.trim().match(/^```[^\n]*\n([\s\S]*?)\r?\n```$/)?.[1] ?? raw
}

export function scriptName(doc: CodeDocument, index: number) {
  return (doc.path ?? doc.draftPath)?.split(/[\\/]/).pop() || `draft-${index + 1}.${doc.language === 'python' ? 'py' : doc.language}`
}

export function projectRevisions(raw: string, docs: CodeDocument[]): PreparedRevision[] {
  const invalid = () => new Error(t("模型未返回有效的文件编号与完整脚本，草稿未改动"))
  let rows: unknown
  try { rows = JSON.parse(unfence(raw)) } catch { throw invalid() }
  if (!Array.isArray(rows) || rows.length > docs.length) throw invalid()
  const seen = new Set<number>()
  return rows.flatMap(row => {
    if (!row || !Number.isInteger(row.id) || !docs[row.id] || seen.has(row.id) || typeof row.text !== 'string' || !row.text.trim()) throw invalid()
    seen.add(row.id)
    const doc = docs[row.id]!
    const after = row.text.replace(/\r?\n/g, doc.text.includes('\r\n') ? '\r\n' : '\n')
    if (doc.text === after) return []
    const lines = scriptEditDiff(doc.text, after)
    return [{ lines, id: doc.id, label: doc.path ?? scriptName(doc, row.id), before: doc.text, after }]
  })
}
