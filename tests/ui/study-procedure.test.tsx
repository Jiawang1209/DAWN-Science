import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { $lang } from '../../src/ui/i18n/index.js'
import { emptyPaper } from '../../src/ui/study/model.js'
import {
  extractProcedure,
  makeProcedureSelection,
  suggestProcedure,
  parameterSource,
  procedureChecks,
  maxProcedureChars,
} from '../../src/ui/study/procedure.js'
import { ProcedurePanel } from '../../src/ui/study/procedure-panel.js'
import type { StudyPaper } from '../../src/ui/study/types.js'
const lang = $lang.get()
beforeEach(() => $lang.set('zh'))
afterEach(() => {
  cleanup()
  $lang.set(lang)
})

const article = (...pages: string[]): StudyPaper => ({
  ...emptyPaper('coastal', 'Wind and carbon'),
  hasPdf: true,
  pages: pages.map((text, i) => ({ page: i + 1, origin: 'native', text })),
})
const forestStudy = article(
  'Introduction\n\nSmith et al. (2019) used structural equation models to compare dry sites.\n\nMethods\n\nWe sampled 22 permanent plots with repeated measures at each site. We used a random forest model to predict aboveground biomass from soil moisture. We optimized ntree from 150 to 900, mtry = 3. We used 7-fold cross-validation at each site.',
  'The soil moisture samples were collected at each plot. We tested the normality of soil moisture using the Shapiro-Wilk test in R version 4.3.1.\n\nQ = (u + v)/w\n\nResults\n\nWe observed significant effects of site on biomass.\n\nFigure 2. Soil moisture across study sites.\n\nReferences\n\nM. Chin. Linear regression models of drought. 1985.',
)
describe('method evidence discovery', () => {
  it('keeps other models and ambiguous validation settings out of forest defaults', () => {
    const r = extractProcedure(
      article(
        'Methods\n\nWe fitted a random forest model (ntree = 350) to estimate biomass. We used 7-fold cross-validation for support vector regression. We used 8-fold cross-validation.',
      ),
    )
    const draft = makeProcedureSelection(suggestProcedure(r, 'forest'), 'forest')!
    expect(draft.text).not.toContain('support vector regression')
    expect(parameterSource(makeProcedureSelection(r.evidence, 'forest'))).toContain('ntree = 350')
    expect(parameterSource(makeProcedureSelection(r.evidence, 'forest'))).not.toContain('fold')
  })
  it('uses quoted observations, not prior studies or references, and finds parameters and cross validation', () => {
    const report = extractProcedure(forestStudy)
    expect(report.algorithms).toEqual(['forest'])
    expect(report.evidence.every((h) => forestStudy.pages[h.page - 1]!.text.includes(h.text))).toBe(true)
    expect(report.evidence.some((h) => h.text.includes('M. Chin'))).toBe(false)
    expect(report.evidence.some((h) => h.text.includes('Smith et'))).toBe(false)
    expect(report.evidence.some((h) => h.kinds.includes('software') && h.page === 2)).toBe(true)
    expect(report.evidence.some((h) => h.kind === 'figure' && h.page === 2)).toBe(true)
    expect(report.evidence.some((h) => h.kind === 'formula' && h.page === 2)).toBe(true)
    const draft = makeProcedureSelection(suggestProcedure(report, 'forest'), 'forest')!
    expect(draft.parameters).toContain('mtry = 3')
    expect(draft.parameters).toContain('7-fold cross-validation')
    expect(draft.samplingUnits).toContain('plots')
    expect(draft.variables).toContain('aboveground biomass')
    expect(draft.checks.join(' ')).toContain('重复观测')
  })
  it('retains figure context for separate captions without making them algorithm evidence', () => {
    const a = article(
      'Methods\n\nWe sampled six sites.\n\nResults\n\nFIGURE 2\n\nA\n\nB\n\nRandom forest prediction and agreement across all stations.',
    )
    const r = extractProcedure(a)
    expect(r.evidence.find((h) => h.kind === 'figure')?.text).toContain('Random forest')
    expect(r.algorithms).toEqual([])
  })
  it('excludes scalar statistics, invalid fractions and dangling summands', () => {
    const r = extractProcedure(
      article(
        'Methods\n\nP = 0.05\n\nT = 5.1 (P = 0.01)\n\nwᵢ = ∑ₙ\n\nQ = (x+y)/z\n\nx = (u + v\n\nR² = 0.6\n\nResults\n\nF = 7.2',
      ),
    )
    expect(r.evidence.filter((h) => h.kind === 'formula').map((h) => h.text)).toEqual(['Q = (x+y)/z'])
  })
  it('does not infer linear regression from a non-linear fit, ANOVA from PERMANOVA or SEM from standard errors', () => {
    const r = extractProcedure(
      article(
        'Methods\n\nWe used non-linear regression and reported standard error of the mean (SEM). We used PERMANOVA and a multivariate ANOVA (MANOVA). We did not use a random forest. Previous studies used linear regression.',
      ),
    )
    expect(r.algorithms).toEqual([])
    expect(r.evidence.some((h) => h.kind === 'algorithm')).toBe(true)
  })
  it('does not transfer method parameters that are only chemical symbols', () => {
    const r = extractProcedure(article('Methods\n\nWe measured K₂SO₄ and N₂O in 12 permanent plots.'))
    expect(r.evidence.flatMap((e) => e.parameters)).toEqual([])
  })
  it('labels Chinese method evidence and OCR without expanding abbreviated model names', () => {
    const p = article('材料与方法\n\n我们在15个样地采集地上生物量。采用随机森林回归预测地上生物量，使用5折交叉验证。')
    p.pages[0]!.origin = 'ocr'
    const r = extractProcedure(p)
    expect(r.algorithms).toEqual(['forest'])
    const s = makeProcedureSelection(r.evidence, 'forest')!
    expect(s.parameters).toContain('5折交叉验证')
    expect(s.variables).toContain('地上生物量')
    expect(s.checks.join('')).toContain('OCR')
  })
  it('requires matching records and verifiable algorithm cues before preparing a transfer', () => {
    const r = extractProcedure(forestStudy),
      a = r.evidence[0]!
    expect(makeProcedureSelection([a, { ...a, paperId: 'other', id: 'P2' }], 'audit')).toBeUndefined()
    expect(makeProcedureSelection([a, a], 'audit')).toBeUndefined()
    expect(makeProcedureSelection([{ ...a, text: 'a'.repeat(maxProcedureChars) }], 'audit')).toBeUndefined()
    expect(makeProcedureSelection(r.evidence.slice(0, 3), 'mixed')).toBeUndefined()
    expect(extractProcedure({ ...article(), abstract: 'We used random forests.' }).evidence).toEqual([])
  })
  it('surfaces model limitations for factorial designs, count outcomes and GLMMs', () => {
    const r = extractProcedure(
      article(
        'Statistical analysis\n\nWe applied two-way ANOVA. We used a generalized linear mixed model for repeated measurements.',
      ),
    )
    expect(r.algorithms).toContain('anova')
    expect(r.algorithms).toContain('mixed')
    expect(procedureChecks(r.evidence, 'anova').join('')).toContain('多因素')
    expect(procedureChecks(r.evidence, 'mixed', true).join('')).toContain('distribution')
  })
  it('chooses evidence across pages, navigates to the exact passage and clears selections on reparse', () => {
    const onJump = vi.fn(),
      onApply = vi.fn()
    const view = render(<ProcedurePanel paper={forestStudy} onJump={onJump} onApply={onApply} />)
    const apply = screen.getByRole('button', { name: '用所选方法分析' })
    expect(screen.getByLabelText('参考算法')).toHaveProperty('value', 'forest')
    fireEvent.change(screen.getByLabelText('筛选方法证据'), { target: { value: 'software' } })
    const page = screen.getByRole('button', { name: '第 2 页' })
    fireEvent.click(page)
    expect(onJump).toHaveBeenCalledWith(2, expect.stringContaining('R version 4.3.1'))
    const box = screen.getByRole('checkbox')
    fireEvent.click(box)
    fireEvent.click(apply)
    const selection = onApply.mock.calls[0]![0]
    expect(selection.text).toContain('[第 1 页]')
    expect(selection.text).toContain('[第 2 页]')
    expect(selection.text).toContain('Shapiro-Wilk')
    view.rerender(
      <ProcedurePanel
        paper={article('Methods\n\nWe used a linear regression model to estimate temperature.')}
        onJump={onJump}
        onApply={onApply}
      />,
    )
    expect(apply).toHaveProperty('disabled', true)
    expect(screen.getByText(/全文已更新/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '推荐' }))
    fireEvent.click(apply)
    expect(onApply.mock.calls[1]![0].text).not.toContain('Shapiro-Wilk')
  })
})
