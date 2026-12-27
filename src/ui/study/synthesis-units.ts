import {
  cellKey,
  columns,
  rowsFor,
  visibleSources,
  type Comparison,
  type Field,
  type Ledger,
  type Source,
  type StudyUnit,
} from './synthesis-model.js'
import type { StudyPaper } from './types.js'

export const blankUnit: StudyUnit = { study: '', treatment: '', control: '', secondary: false }

export function unitLabel(row: Comparison, en: boolean) {
  const u = row.unit
  return [
    u?.study.trim() ? (en ? 'Study ' : '研究 ') + u.study.trim() : en ? 'Study unassigned' : '研究待分组',
    u?.treatment.trim() && (en ? 'Treatment ' : '处理 ') + u.treatment.trim(),
    u?.control.trim() && (en ? 'Control ' : '对照 ') + u.control.trim(),
    u?.secondary && (en ? 'Secondary report' : '重复报告'),
  ]
    .filter(Boolean)
    .join(' · ')
}
function groupBy<T>(entries: T[], key: (v: T) => string) {
  const groups = new Map<string, T[]>()
  for (const entry of entries) {
    const k = key(entry)
    if (!k) continue
    const group = groups.get(k)
    if (group) group.push(entry)
    else groups.set(k, [entry])
  }
  return groups
}
const valueKey = (value: string) => value.trim().normalize('NFC').replace(/\s+/gu, ' ')
const byStudy = (row: Comparison) => row.unit?.study.trim() ?? ''

/** Independent units are researcher-assigned. Never assume paper IDs, rows,
 * repeated measurements or the number of treatment arms are independent. */
export function compareField(rows: Comparison[], field: Field, sources: Map<string, Source>) {
  const active = rows.filter((r) => !r.unit?.secondary)
  const studies = groupBy(active, byStudy)
  const secondary = rows.length - active.length
  const unassigned = active.filter((r) => !byStudy(r)).length
  const shared = new Set<string>()
  const sharedGroups = groupBy(active, (r) =>
    byStudy(r) && r.unit?.control.trim() ? JSON.stringify([byStudy(r), r.unit.control.trim()]) : '',
  )
  for (const group of sharedGroups.values()) if (group.length > 1) for (const r of group) shared.add(r.id)
  const results = [...studies].map(([study, group]) => {
    const evidence = group.flatMap((r) => {
      const src = sources.get(cellKey(r.id, field.id))
      return src?.state === 'verified' ? [src] : []
    })
    const values = groupBy(evidence, (s) => valueKey(s.cell.data.value))
    return {
      study,
      group,
      values,
      evidence,
      missing: group.length - evidence.length,
      shared: group.some((r) => shared.has(r.id)),
    }
  })
  const distribution = groupBy(results, (result) => (result.values.size === 1 ? [...result.values.keys()][0]! : ''))
  return {
    results,
    distribution,
    shared,
    secondary,
    unassigned,
    conflicts: results.filter((r) => r.values.size > 1),
    gaps: results.filter((r) => !r.values.size),
    incomplete: results.filter((r) => r.values.size && r.missing > 0),
  }
}
/** One row per assigned study and field, retaining disagreements without
 * picking a winner, calculating an average or summing any sample sizes. */
export function studyTable(ledger: Ledger, papers: StudyPaper[], en = false) {
  const sources = visibleSources(ledger, papers)
  const rows = rowsFor(ledger, papers)
  const table = [
    en
      ? [
          'Study',
          'Field',
          'Status',
          'Distinct confirmed values (JSON)',
          'Unverified comparisons',
          'Shared control',
          'Comparison IDs (JSON)',
          'Paper IDs (JSON)',
          'Treatments (JSON)',
          'Controls (JSON)',
        ]
      : [
          '研究编号',
          '字段',
          '状态',
          '不同已核值（JSON）',
          '未核比较数',
          '共享对照',
          '比较标识（JSON）',
          '文献标识（JSON）',
          '处理（JSON）',
          '对照（JSON）',
        ],
  ]
  for (const field of columns(ledger)) {
    for (const r of compareField(rows, field, sources).results) {
      const status = !r.values.size
        ? en
          ? 'Gap'
          : '无已核值'
        : r.values.size > 1
          ? en
            ? 'Multiple values'
            : '多种取值'
          : r.missing
            ? en
              ? 'Incomplete'
              : '部分缺失'
            : en
              ? 'Single value'
              : '单一取值'
      table.push([
        r.study,
        field.name,
        status,
        JSON.stringify([...r.values.keys()]),
        String(r.missing),
        r.shared ? '1' : '0',
        JSON.stringify(r.group.map((m) => m.id)),
        JSON.stringify(r.group.map((m) => m.paperId)),
        JSON.stringify(r.group.map((m) => m.unit?.treatment.trim())),
        JSON.stringify(r.group.map((m) => m.unit?.control.trim())),
      ])
    }
  }
  return table
}
