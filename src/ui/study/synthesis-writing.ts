import { bibliography } from './synthesis-bibliography.js'
import { claimReady, effectiveJudgment, type Claim, type Ledger, type Source } from './synthesis-model.js'
import { unitLabel } from './synthesis-units.js'
import { verdictLabels } from './synthesis-export.js'

export interface ManuscriptOptions {
  supportedOnly: boolean
  excerpts: boolean
}
export function manuscript(ledger: Ledger, sources: Map<string, Source>, en: boolean, options: ManuscriptOptions) {
  const all = ledger.sections.flatMap((s) => s.claims.filter((c) => c.text.trim()))
  const supported = (c: Claim) =>
    claimReady(c, sources) && c.links.every((link) => effectiveJudgment(c, link, sources.get(link.key)) === 'supports')
  const selected = new Set(options.supportedOnly ? all.filter(supported) : all)
  const refs = bibliography([...selected], sources, ledger.citationStyle, en)
  const units = new Set<string>()
  const unassigned = new Set<string>()
  const secondary = new Set<string>()
  const sections = ledger.sections
    .map((s) => {
      const paragraphs = s.claims
        .filter((c) => selected.has(c))
        .map((claim) => {
          const status = supported(claim)
            ? ''
            : claimReady(claim, sources)
              ? en
                ? 'Mixed or insufficient support'
                : '含分歧或支持不足'
              : en
                ? 'Pending review'
                : '待核'
          const evidence = claim.links.map((link) => {
            const source = sources.get(link.key)
            if (!source) return en ? 'Outside the current scope' : '来源不在当前范围'
            if (source.state !== 'verified') return en ? 'Evidence requires verification' : '证据需重新核实'
            const { paper, field, cell, row } = source
            const study = row.unit?.study.trim()
            if (row.unit?.secondary) secondary.add(row.id)
            else if (study) units.add(study)
            else unassigned.add(row.id)
            const location = cell.data.page ? 'p. ' + cell.data.page : en ? 'Abstract' : '摘要'
            const verdict = verdictLabels[effectiveJudgment(claim, link, source)][en ? 1 : 0]
            return [
              verdict,
              paper.title,
              location,
              row.label,
              unitLabel(row, en),
              field.name,
              cell.data.value,
              options.excerpts && '“' + cell.data.quote + '”',
            ]
              .filter(Boolean)
              .join(' · ')
          })
          return {
            // Used only to associate a revisable Word paragraph with this claim.
            ...({ claimId: claim.id } as { claimId?: string }),
            status,
            text: claim.text.trim(),
            citation: refs.citation(claim),
            citedIds: refs.citedIds(claim),
            evidence,
          }
        })
      return { name: s.name, paragraphs }
    })
    .filter((s) => s.paragraphs.length)
  const scope = en
    ? [
        selected.size + ' claims',
        refs.entries.length + ' cited papers',
        units.size + ' assigned studies',
        unassigned.size + ' unassigned comparisons',
        secondary.size + ' duplicates',
      ].join(' · ')
    : [
        '论断 ' + selected.size,
        '引用论文 ' + refs.entries.length,
        '已分组研究 ' + units.size,
        '未分组比较 ' + unassigned.size,
        '重复报告 ' + secondary.size,
      ].join(' · ')
  return {
    title: ledger.question.trim() || (en ? 'Literature review' : '文献综述'),
    sections,
    entries: refs.entries,
    scope,
    options,
    en,
    omitted: all.length - selected.size,
  }
}
export type Manuscript = ReturnType<typeof manuscript>
export function paragraphText(p: Manuscript['sections'][number]['paragraphs'][number]) {
  return [p.status && '[' + p.status + ']', p.text, p.citation].filter(Boolean).join(' ')
}
// Exclude XML-disallowed controls and unpaired surrogates from Office output.
export function xmlText(value: string) {
  return value.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
}
