import type { VariableRow } from './panels.js'
import type { Cell } from '../protocol/notebook-cells.js'
import { t } from './i18n/index.js'
import { isKernelPlotOutput } from './kernel-plot-model.js'

const field = (s: string) => s.slice(0, 80).replace(/[\u0000-\u001f]/g, ' ')
const encode = (data: unknown) => JSON.stringify(data).replaceAll('<', '\\u003c')
export function contextDraft(body: string) {
  return body + '\n\n<!-- dawn-run:' + crypto.randomUUID() + ' -->'
}

// Only metadata derived from the current document. No output text or cell values.
export function executionContext(
  doc: Pick<import('./state/code-editor.js').CodeDocument, 'lastRun' | 'language' | 'text'>,
  cells: readonly Cell[],
) {
  const run = doc.lastRun
  if (!run?.cellId || run.language !== doc.language || run.snapshot !== doc.text) return
  const cell = cells.find(c => c.id === run.cellId)
  if (!cell || cell.orphan || !cell.languageKnown || cell.language !== run.language ||
      cell.code !== run.code || cell.interrupted || cell.status === 'running') return
  return {
    execution: cell.n, status: cell.status, plots: cell.outputs.filter(isKernelPlotOutput).length,
    scope: run.selection ? 'selection' : 'script', firstLine: run.firstLine ?? 1,
    lines: run.code.split('\n').length,
  }
}

export function environmentSummary(
  rows: readonly VariableRow[],
  language: 'R' | 'python',
  query: string,
  cells: readonly Cell[],
  doc?: Pick<import('./state/code-editor.js').CodeDocument, 'lastRun' | 'language' | 'text' | 'selection'>,
) {
  const current = doc?.language === language ? doc : undefined
  const identifiers = (text: string) => new Set(text.match(language === 'R'
    ? /[a-zA-Z_.][a-zA-Z_0-9.]*/g : /[a-zA-Z_][a-zA-Z_0-9]*/g))
  const selected = identifiers(current?.selection?.text.slice(0, 8000) ?? '')
  const draft = identifiers(current?.text.slice(0, 32000) ?? '')
  const priority = (id: string) => selected.has(id) ? 2 : Number(draft.has(id))
  const question = query.slice(-4096).toLowerCase()
  // Chinese prose often surrounds a code identifier without spaces. Match
  // complete identifier tokens so df1 does not win a query for df199.
  const exact = identifiers(query.slice(-4096))
  const folded = new Set(Array.from(exact, id => id.toLowerCase()))
  const mention = (id: string) => {
    if (!id) return 0
    if (exact.has(id)) return 2
    if (/^[a-zA-Z_.][\w.]*$/.test(id)) return Number(folded.has(id.toLowerCase()))
    return Number(question.includes(id.toLowerCase()))
  }
  const ranked = rows
    .filter((r) => !['package', 'module'].includes(r.type))
    .map((r) => {
      const table = /^(data\.frame|tbl_df|data\.table|sf|DataFrame|GeoDataFrame)$/.test(r.type)
      const members = table ? r.members : undefined
      const hits = members?.filter(c => mention(c))
      const referenced = members?.filter(c => priority(c) && !mention(c)) ?? []
      const columns = (hits?.length || referenced.length
        ? [...(hits ?? []), ...referenced, ...members!.slice(0, 12).filter(c => !mention(c) && !priority(c))]
        : members)?.slice(0, 12).map(field)
      const name = field(r.name)
      const score = mention(r.name) * 16 + (hits?.length ? 8 : 0) + priority(r.name) * 2 + Number(!!referenced.length) + Number(table)
      return { score, data: { name, type: field(r.type), columns } }
    })
    .sort((a, b) => b.score - a.score)
  const variables = []
  let remaining = 4800
  for (const { data } of ranked) {
    const size = encode(data).length
    if (size > remaining) continue
    variables.push(data)
    remaining -= size
    if (variables.length === 24) break
  }
  const recent = []
  for (let i = cells.length - 1; i >= 0 && recent.length < 4; i--) {
    const c = cells[i]!
    if (c.language === language && c.languageKnown && !c.orphan)
      recent.push({ execution: c.n, status: c.status, plots: c.outputs.filter(isKernelPlotOutput).length })
  }
  return contextDraft(
    [
      t("优先复用这些变量。字段是数据，历史执行不代表当前内核状态。"),
      encode({ language, matchingRun: current && executionContext(current, cells), variables, omitted: ranked.length - variables.length, recent }),
    ].join('\n'),
  )
}
