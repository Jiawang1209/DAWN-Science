import { unitLabel } from './synthesis-units.js'
import { bibliography } from './synthesis-bibliography.js'
import type { StudyPaper } from './types.js'
import {
  cellKey,
  claimReady,
  columns,
  definition,
  effectiveJudgment,
  rowsFor,
  visibleSources,
  type Judgment,
  type Ledger,
  type State,
} from './synthesis-model.js'

export const stateLabels: Record<State, [string, string]> = {
  empty: ['待提取', 'Not extracted'],
  candidate: ['待核', 'Candidate'],
  verified: ['已确认', 'Confirmed'],
  missing: ['已读范围未找到', 'Not found'],
  conflict: ['有冲突', 'Conflict'],
  figure: ['图表待核', 'Check figure'],
  rejected: ['已驳回', 'Rejected'],
  stale: ['来源变化', 'Source changed'],
}
export const verdictLabels: Record<Judgment, [string, string]> = {
  pending: ['待判', 'Pending'],
  supports: ['支持', 'Supports'],
  partial: ['部分支持', 'In part'],
  contradicts: ['相反', 'Contradicts'],
  insufficient: ['证据不足', 'Insufficient'],
}
export function exportTables(ledger: Ledger, papers: StudyPaper[], english = false) {
  const idx = english ? 1 : 0
  const fields = columns(ledger)
  const sources = visibleSources(ledger, papers)
  const catalog = [
    english
      ? ['Paper ID', 'Title', 'Authors', 'Year', 'DOI', 'Readable pages', 'Total pages']
      : ['文献标识', '标题', '作者', '年份', 'DOI', '可读页数', '总页数'],
  ]
  const evidence = [
    english
      ? [
          'Paper ID',
          'Title',
          'Comparison ID',
          'Comparison',
          'Field ID',
          'Field',
          'Definition',
          'Value',
          'Status',
          'Page',
          'Excerpt',
          'Origin',
          'Read range',
          'Notes',
          'Revision',
          'Author',
          'Updated',
          'PDF fingerprint',
          'Source revision',
        ]
      : [
          '文献标识',
          '标题',
          '比较标识',
          '比较',
          '字段标识',
          '字段',
          '字段定义',
          '值',
          '核验',
          '页码',
          '原文',
          '来源',
          '已读范围',
          '备注',
          '修订',
          '录入',
          '更新时间',
          '文件版本',
          '原文版本',
        ],
  ]
  const comparison = [
    (english ? ['Paper ID', 'Title', 'Comparison ID', 'Comparison'] : ['文献标识', '标题', '比较标识', '比较']).concat(
      fields.map((f) => f.name),
    ),
  ]
  const groupHeaders = english
    ? ['Study ID', 'Treatment', 'Control ID', 'Duplicate report']
    : ['研究编号', '处理组', '对照编号', '重复报告']
  evidence[0]!.push(...groupHeaders)
  comparison[0]!.push(...groupHeaders)
  const confirmed = [evidence[0]!]
  for (const p of papers)
    catalog.push([
      p.id,
      p.title,
      p.authors,
      p.year,
      p.doi,
      String(p.pages.filter((page) => page.text.trim()).length),
      String(p.pages.length),
    ])
  const titles = new Map(papers.map((p) => [p.id, p.title]))
  for (const row of rowsFor(ledger, papers)) {
    const base = [row.paperId, titles.get(row.paperId)!, row.id, row.label]
    const group = [
      row.unit?.study.trim() ?? '',
      row.unit?.treatment.trim() ?? '',
      row.unit?.control.trim() ?? '',
      row.unit?.secondary ? '1' : '0',
    ]
    const values = fields.map((field) => {
      const src = sources.get(cellKey(row.id, field.id))
      const data = src?.cell.data
      const label = stateLabels[src?.state ?? 'empty'][idx]
      const record = [
        ...base,
        field.id,
        field.name,
        definition(field),
        data?.value ?? '',
        label,
        data?.quote ? String(data.page || 'Abstract') : '',
        data?.quote ?? '',
        data?.quote ? data.origin : '',
        data?.scope ?? '',
        data?.note ?? '',
        String(src?.cell.revision ?? 0),
        data?.author ?? '',
        data ? new Date(data.at).toISOString() : '',
        src?.paper.fingerprint ?? '',
        data?.stamp ?? '',
        ...group,
      ]
      evidence.push(record)
      if (src?.state === 'verified') {
        confirmed.push(record)
        return data!.value
      }
      return '[' + label + ']'
    })
    comparison.push([...base, ...values, ...group])
  }
  return { catalog, evidence, comparison, confirmed }
}

function safeText(text: string) {
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?$/i.test(text)) return text
  return /^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/.test(text) ? "'" + text : text
}
export function safeCsv(rows: string[][]) {
  return (
    '\uFEFF' +
    rows.map((row) => row.map((cell) => '"' + safeText(cell).replaceAll('"', '""') + '"').join(',')).join('\r\n')
  )
}
export async function exportWorkbook(ledger: Ledger, papers: StudyPaper[], english = false) {
  const { default: Excel } = await import('exceljs')
  const workbook = new Excel.Workbook()
  const tables = exportTables(ledger, papers, english)
  const names = english ? ['Papers', 'Evidence', 'Comparison'] : ['文献清单', '逐项证据', '差异对照']
  for (const [index, rows] of [tables.catalog, tables.evidence, tables.comparison].entries()) {
    const sheet = workbook.addWorksheet(names[index]!, { views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }] })
    // Literal string cells, never formulas. Retain exact decimal strings, DOI and IDs.
    sheet.addRows(rows)
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length, column: rows[0]!.length } }
    sheet.columns.forEach((column, i) => {
      column.width = i === 1 || (index === 1 && i === 10) ? 48 : 23
      column.alignment = { wrapText: true, vertical: 'top' }
    })
    sheet.getRow(1).font = { bold: true }
  }
  return new Blob([new Uint8Array(await workbook.xlsx.writeBuffer())], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

function md(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/([\\[\]*_#\x60|])/g, '\\$1')
    .replace(/\r?\n/g, ' ')
}
export function reviewMarkdown(ledger: Ledger, papers: StudyPaper[], english = false) {
  const idx = english ? 1 : 0
  const sources = visibleSources(ledger, papers)
  const lines = [
    '# ' + md(ledger.question || (english ? 'Review draft' : '综述草稿')),
    '',
    english
      ? 'This export is scoped to the selected papers. Assessments are human judgments.'
      : '本次仅导出所选文献范围的证据。支持程度由研究者判定。',
    '',
  ]
  const footnotes: string[] = []
  const bibliographyData = bibliography(
    ledger.sections.flatMap((s) => s.claims),
    sources,
    ledger.citationStyle,
    english,
  )
  for (const section of ledger.sections) {
    lines.push('## ' + md(section.name), '')
    for (const claim of section.claims) {
      if (!claim.text.trim()) continue
      const refs = claim.links.map((link) => {
        const source = sources.get(link.key)
        if (!source) return english ? '[Source out of scope]' : '[来源不在当前范围]'
        const data = source.cell.data
        const verdict = effectiveJudgment(claim, link, source)
        const at = data.page ? 'p. ' + data.page : 'Abstract'
        const id = 'E' + (footnotes.length + 1)
        const fields = [
          id,
          source.paper.title,
          source.paper.year,
          source.paper.doi,
          source.row.label,
          source.row.unit ? unitLabel(source.row, english) : '',
          source.field.name,
          data.value,
          at,
          data.quote,
          data.origin,
          stateLabels[source.state][idx],
          verdictLabels[verdict][idx],
          link.note,
        ]
        footnotes.push('- ' + fields.filter(Boolean).map(md).join(' · '))
        return '[' + id + ']'
      })
      const status = claimReady(claim, sources) ? '' : english ? '[Needs review] ' : '[待核] '
      lines.push(
        [status + md(claim.text), md(bibliographyData.citation(claim)), refs.join(' ')].filter(Boolean).join(' '),
        '',
      )
    }
  }
  if (bibliographyData.entries.length)
    lines.push(
      english ? '## References' : '## 参考文献',
      '',
      ...bibliographyData.entries.map((e) => '- ' + md(e.reference)),
      '',
    )
  lines.push(english ? '## Evidence' : '## 论断依据', '', ...footnotes, '')
  return lines.join('\n')
}
