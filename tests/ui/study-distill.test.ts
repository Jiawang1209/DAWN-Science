import { describe, it, expect } from 'vitest'
import {
  auditLine,
  auditSummary,
  citations,
  distill,
  distillPrompt,
  measurements,
  type Citation,
} from '../../src/ui/study/distill.js'
import { locatePage, pageFilter, possible, searchForm } from '../../src/ui/study/corpus-index.js'
import { termsFor } from '../../src/ui/study/distill-terms.js'
import { emptyPaper } from '../../src/ui/study/model.js'

const raw =
  'Abstract\n\nOur study showed that grazing reduced biomass by 11% in wet plots. We observed a modest improvement in dry plots.\n\nMethods\n\nWe measured biomass in a total of 45 samples.\n\nResults\n\nGrazing increased species richness significantly.\n\nDiscussion\n\nFuture studies should consider drought.\n\nReferences\n\nBiomass increased by 9999%.'
const paper = {
  ...emptyPaper('paper', 'A grazing study'),
  hasPdf: true,
  pages: [{ page: 1, origin: 'native' as const, text: raw }],
}
const cite = (text: string, id = 'S1') =>
  ({
    id,
    text,
    title: 'Test',
    page: 1,
    doi: '',
    paperId: 'paper',
    origin: 'native',
    unit: 'sentence',
    heading: '',
    chapter: 'results',
    purpose: 'result',
    score: 2,
  }) as Citation

describe('paper distillation', () => {
  it('retains literal evidence and limits, excluding bibliography entries and non-results', () => {
    const digest = distill(paper)
    const items = citations([digest])
    expect(items.every((i) => raw.includes(i.text) && i.page === 1)).toBe(true)
    expect(items.find((i) => i.purpose === 'sample')?.text).toContain('45 samples')
    expect(items.some((i) => i.purpose === 'limit')).toBe(true)
    expect(items.some((i) => i.text.includes('9999'))).toBe(false)
    expect(items.some((i) => i.text.includes('45') && i.purpose === 'result')).toBe(false)
  })
  it('matches synonym groups in the same sentence and never treats an abstract as page 1', () => {
    const meta = {
      ...emptyPaper('id', 'Title'),
      abstract: 'Grazing significantly reduced biomass at the study site. Biomass was higher in the wet year.',
    }
    const findings = citations([distill(meta, '放牧，生物量', true)], 'result')
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ page: 0, text: 'Grazing significantly reduced biomass at the study site.' })
    expect(citations([distill(meta, '放牧，生物量')], 'result')).toHaveLength(2)
    expect(citations([distill(meta, '放牧，降水', true)], 'result')).toHaveLength(0)
  })
  it('finds results even in a sample sentence, and applies all topic groups to every role', () => {
    const p = {
      ...emptyPaper('joint', 'Field plots'),
      abstract: 'Across 45 plots, grazing significantly decreased biomass by 11%.',
    }
    const d = distill(p, '放牧,生物量', true)
    expect(citations([d], 'sample')).toHaveLength(1)
    expect(citations([d], 'result')).toHaveLength(1)
    expect(citations([d])).toHaveLength(1)
    expect(citations([distill(p, '草地,灌丛', true)])).toEqual([])
  })
  it('preserves case-sensitive units and leading decimal fractions during review', () => {
    const sources = [cite('Biomass decreased by 10 Mg at 12 °C.')]
    expect(auditLine('[S1] 10 mg at 12 °F', sources).terms).toEqual(['10 mg', '12 °F'])
    expect(auditLine('[S1] 10 Mg at 12 °C', sources).terms).toEqual([])
    expect(auditLine('[S1] 生物量减少了.6 g。', [cite('Biomass decreased by 0.05 g.')]).newValues).toEqual(['0.6'])
  })
  it('does not silently concatenate generated sentences or transfer numbers between sources', () => {
    const refs = [
      cite('Biomass decreased by 17% in this experiment.'),
      cite('The model explained 69% of seasonal variation.', 'S8'),
    ]
    const checks = auditSummary('[S1] 下降17%。[S8] 解释了17%。\n[S9] 解释了69%。\n无来源。', refs)
    expect(checks.map((c) => c.flagged)).toEqual([false, true, true, true])
    expect(auditLine('[S1][S8] 17% 和 69%', refs).mixing).toBe(true)
    expect(auditLine('[S1] 增加17%。', refs).reversal).toBe(true)
    expect(auditLine('[S1] 下降17%。', refs).valid).toBe(true)
  })
  it('checks mixed effects, uncertainty, direction, percentages, units and biotic terms', () => {
    expect(measurements('−6.25% ± 0.3')).toEqual(['-6.25%', '±0.3'])
    expect(auditLine('[S1] 6.25%', [cite('−6.25%')]).newValues).toContain('6.25%')
    expect(auditLine('[S1] 6.25', [cite('6.25%')]).flagged).toBe(true)
    expect(auditLine('[S1] 10 kg', [cite('10 g')]).terms).toContain('10 kg')
    expect(
      auditLine('[S1] 减少5%并增加根冠比。', [cite('Yield decreased by 5% but biomass increased by 2%.')]).conflicting,
    ).toBe(true)
    expect(auditLine('[S1] 生物条件导致了变化。', [cite('Abiotic conditions may have played a role.')])).toMatchObject({
      causal: true,
      qualifications: true,
      flagged: true,
    })
    expect(auditLine('[S1] 丰富度增加。', [cite('Species abundance changed.')]).terms.length).toBeGreaterThan(0)
    expect(auditLine('[S1] 有显著影响。', [cite('Biodiversity was little affected by rainfall.')]).flagged).toBe(true)
  })
  it('quotes the exclusive group even when both names appear in the answer', () => {
    const source = cite(
      'Both groups lost biomass, but only the shaded sites showed a significant increase in cover (Fig. 8).',
    )
    const checked = auditLine('[S1] 仅阳地的盖度增加，阴地的盖度无变化。', [source])
    expect(checked.restrictions).toEqual(['only the shaded sites showed a significant increase in cover'])
    expect(checked.flagged).toBe(true)
  })
  it('limits model context to chosen sources and actually matched terminology', () => {
    const ids = [cite('The standard error was 7.', 'S4')]
    const prompt = distillPrompt(ids, 'What is the precision?', false)
    expect(JSON.parse(prompt.material).terms).toEqual([{ en: 'standard error', zh: '标准误' }])
    expect(prompt.material).not.toContain('pika')
    expect(termsFor('Pika reduction', [{ en: 'pika', zh: '自定义' }])).toEqual([{ en: 'pika', zh: '自定义' }])
  })
})

it('only trusts exact page matches after indexed filtering and preserves numeric signs', () => {
  const pages = ['Measured CO₂ values', 'Rainfall \n    varied by −2.50%.', '草地群落丰度']
  const bits = pageFilter(pages)
  for (const [idx, page] of pages.entries())
    for (let start = 0; start < page.length; start++) {
      const q = searchForm(page.slice(start, start + 10))
      if (!q) continue
      expect(possible(bits, q)).toBe(true)
      expect(locatePage(pages, q)?.page).toBeLessThanOrEqual(idx + 1)
    }
  expect(locatePage(pages, searchForm('varied by 2.50%'))).toBeUndefined()
  expect(locatePage(pages, searchForm('measured CO2'))?.page).toBe(1)
  expect(locatePage(pages, searchForm('values Rainfall'))).toBeUndefined()
})

it('does not count empty citation lists or insufficient data as summaries', () => {
  expect(auditLine('[S1] [S2]', [cite('one'), cite('two', 'S2')]).valid).toBe(false)
  expect(auditLine('[S1] 材料不足。', [cite('one')]).valid).toBe(false)
})
