import {
  cellKey,
  claimReady,
  columns,
  effectiveJudgment,
  rowsFor,
  visibleSources,
  type Ledger,
} from './synthesis-model.js'
import { unitLabel } from './synthesis-units.js'
import { bibliography } from './synthesis-bibliography.js'
import { stateLabels, verdictLabels } from './synthesis-export.js'
import type { StudyPaper } from './types.js'

export interface ReportOptions {
  review: boolean
  evidence: boolean
  comparison: boolean
}

// All bibliography, model and researcher text is inert. Anchor IDs are local
// row numbers only. Never embed a URL from the library, a file handle or a PDF.
function escapeText(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
const css = [
  ':root{color-scheme:light;font:16px/1.7 system-ui,sans-serif;color:#192735;background:#f6f7f6}',
  '*{box-sizing:border-box}body{margin:0}main{max-width:1050px;margin:auto;padding:36px clamp(16px,5vw,72px);background:white;min-height:100vh}',
  'h1,h2,h3{line-height:1.35;overflow-wrap:anywhere}h1{font-size:1.8rem;margin:16px 0}h2{font-size:1.4rem;border-top:1px solid #dce4e2;padding-top:24px;margin-top:36px}',
  'h3{font-size:1.1rem;margin:24px 0 8px}nav,small,.muted{font-size:.87rem;color:#53676c}p{margin:8px 0;overflow-wrap:anywhere}',
  'a{color:#075f56;text-underline-offset:3px}nav{display:flex;flex-wrap:wrap;gap:18px;margin-top:22px}strong{color:#075f56}',
  '.step{font:600 .9rem/1.5 system-ui,sans-serif;color:#075f56;letter-spacing:.05em}.pending{color:#92470c}li{margin:8px 0;overflow-wrap:anywhere}',
  'article{padding:8px 14px 14px;border-bottom:1px solid #dce4e2;overflow-wrap:anywhere}article h3{margin-top:8px}',
  'blockquote{font-family:Georgia,serif;margin:10px 0;white-space:pre-wrap;padding:4px 14px;border-left:3px solid #a5cdc3}',
  ':target{background:#e8f5f1;outline:2px solid #aadad0;scroll-margin:20px}.table{overflow:auto}table{border-collapse:collapse;width:100%;font-size:.9rem}',
  'td,th{vertical-align:top;text-align:left;border:1px solid #dce4e2;padding:10px;min-width:140px;overflow-wrap:anywhere}th{background:#f1f5f4}',
  '@media print{main{padding:0}body{background:white}nav{display:none}article,tr{break-inside:avoid}.table{overflow:visible}td,th{min-width:0;font-size:9pt}}',
].join('\n')

export function offlineReport(ledger: Ledger, papers: StudyPaper[], options: ReportOptions, english = false) {
  const idx = english ? 1 : 0
  const L = (zh: string, en: string) => (english ? en : zh)
  const sources = visibleSources(ledger, papers)
  const fields = columns(ledger)
  const sourceIds = new Map([...sources.keys()].map((key, i) => [key, 'E' + (i + 1)]))
  const paperIds = new Map(papers.map((paper, i) => [paper.id, 'P' + (i + 1)]))
  const used = new Set<string>()
  const cited = new Set<string>()
  const link = (key: string) => {
    const ref = sourceIds.get(key)
    if (!ref) return ''
    cited.add(key)
    return '<a href="#' + ref + '">[' + ref + ']</a>'
  }
  const ref = (id: string) => {
    used.add(id)
    const number = paperIds.get(id)!
    return '<a href="#' + number + '">[' + number + ']</a>'
  }
  const status = (key: string) => stateLabels[sources.get(key)?.state ?? 'empty'][idx]
  const heading = escapeText(ledger.question.trim() || L('文献与研究证据', 'Literature and evidence'))
  const output: string[] = []
  const nav: string[] = []
  function section(id: string, name: string) {
    nav.push('<a href="#' + id + '">' + name + '</a>')
    output.push('<h2 id="' + id + '">' + name + '</h2>')
  }
  if (options.review) {
    const citations = bibliography(
      ledger.sections.flatMap((s) => s.claims),
      sources,
      ledger.citationStyle,
      english,
    )
    section('review', L('综述与论断', 'Review and claims'))
    for (const item of ledger.sections) {
      const claims = item.claims.filter((c) => c.text.trim())
      if (!claims.length) continue
      output.push('<h3>' + escapeText(item.name) + '</h3>')
      for (const claim of claims) {
        const checks = claim.links.map((entry) => {
          const src = sources.get(entry.key)
          if (!src) return L('来源不在本次范围内', 'Source outside selection')
          const verdict = effectiveJudgment(claim, entry, src)
          return link(entry.key) + ' ' + verdictLabels[verdict][idx]
        })
        output.push(
          '<p>' +
            escapeText([claim.text, citations.citation(claim)].filter(Boolean).join(' ')) +
            '</p><p class="muted">' +
            (claimReady(claim, sources)
              ? L('已核对', 'Reviewed')
              : '<span class="pending">' + L('待核', 'Needs review') + '</span>') +
            ' · ' +
            (checks.join('　') || L('未关联证据', 'No evidence linked')) +
            '</p>',
        )
      }
    }
    if (citations.entries.length)
      output.push(
        '<h3>' + L('参考文献', 'Bibliography') + '</h3>',
        ...citations.entries.map((e) => '<p>' + escapeText(e.reference) + '</p>'),
      )
  }
  if (options.comparison) {
    section('table', L('差异对照', 'Comparison'))
    output.push(
      '<div class="table"><table><thead><tr><th>' +
        L('文献与比较', 'Paper and comparison') +
        '</th>' +
        fields.map((field) => '<th>' + escapeText(field.name) + '</th>').join('') +
        '</tr></thead><tbody>',
    )
    for (const row of rowsFor(ledger, papers)) {
      const values = fields.map((field) => {
        const key = cellKey(row.id, field.id),
          source = sources.get(key)
        const value = source?.state === 'verified' ? escapeText(source.cell.data.value) : '—'
        return '<td>' + value + '<br><small>' + status(key) + ' ' + (source ? link(key) : '') + '</small></td>'
      })
      output.push(
        '<tr><th scope="row">' +
          ref(row.paperId) +
          ' ' +
          escapeText([row.label, row.unit && unitLabel(row, english)].filter(Boolean).join(' · ')) +
          '</th>' +
          values.join('') +
          '</tr>',
      )
    }
    output.push('</tbody></table></div>')
  }
  // Even when the complete evidence appendix is unchecked, each reference
  // in an included section must resolve to its own excerpt and paper record.
  if (options.evidence || cited.size) {
    section('evidence', L('证据与原文短摘', 'Evidence and excerpts'))
    for (const [key, src] of sources) {
      if (!options.evidence && !cited.has(key)) continue
      const id = sourceIds.get(key)!,
        d = src.cell.data
      const found = d.quote
        ? d.page
          ? 'PDF p. ' + d.page
          : L('仅摘要', 'Abstract only')
        : L('缺少引文', 'Missing quotation')
      const value = src.state === 'verified' ? '<p>' + escapeText(d.value) + '</p>' : ''
      output.push(
        '<article id="' +
          id +
          '"><h3>' +
          id +
          ' · ' +
          escapeText(src.field.name) +
          '</h3>' +
          '<small>' +
          ref(src.paper.id) +
          ' ' +
          escapeText([src.row.label, src.row.unit && unitLabel(src.row, english)].filter(Boolean).join(' · ')) +
          ' · ' +
          found +
          ' · ' +
          status(key) +
          ' · ' +
          L('修订', 'Revision') +
          ' ' +
          src.cell.revision +
          '</small>' +
          value +
          (d.quote ? '<blockquote>' + escapeText(d.quote) + '</blockquote>' : '') +
          '</article>',
      )
    }
  }
  if (used.size) {
    section('references', L('来源文献', 'References'))
    for (const paper of papers) {
      if (!used.has(paper.id)) continue
      const id = paperIds.get(paper.id)!
      const details = [paper.authors, paper.year, paper.journal, paper.doi && 'DOI ' + paper.doi]
        .filter(Boolean)
        .join(' · ')
      output.push(
        '<article id="' +
          id +
          '"><p><strong>' +
          id +
          '</strong>　' +
          escapeText(paper.title) +
          '</p><small>' +
          escapeText(details) +
          '</small></article>',
      )
    }
  }
  output.push('<p><a href="#top">' + L('回到开头', 'Back to top') + '</a></p>')
  return [
    '<!doctype html><html lang="' + L('zh-CN', 'en') + '"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">",
    '<title>' + heading + '</title><style>' + css + '</style></head><body><main id="top">',
    '<p class="step">DAWN Science　/　' + L('文献研究', 'Literature') + '</p><h1>' + heading + '</h1>',
    '<p class="muted">' +
      L(
        '核对状态反映导出时的研究者判断。表格仅展示已确认取值。',
        'Review states reflect the researcher’s judgments at export. Only confirmed values are shown.',
      ) +
      '</p>',
    '<nav>' + nav.join('') + '</nav>',
    ...output,
    '</main></body></html>',
  ].join('\n')
}
