import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { emptyPaper } from '../../src/ui/study/model.js'
import { ProcedurePanel } from '../../src/ui/study/procedure-panel.js'
import {
  extractProcedure, makeProcedureSelection, parameterSource, procedureBundle, suggestProcedure,
} from '../../src/ui/study/procedure.js'

const intro = 'The Shannon index is calculated as follows:'
const define = 'where S denotes the taxon count; N is total abundance; Pi is the fraction of individuals (Pi = Ni / N).'
const block = [
  'Evenness is defined as follows:', 'J ¼ H=', 'ln s',
  intro, 'Xs', 'H ¼ \u0000', 'i¼1 Pi ln Pi',
  'A richness metric is computed as follows:', 'S \u0000 1', 'ln N', define,
].join('\n\n')
const paper = (source: string) => ({
  ...emptyPaper('paper', 'Diversity'),
  pages: [
    { page: 5, origin: 'native' as const, text: 'Methods\n\nAn earlier metric is defined as follows:' },
    { page: 6, origin: 'native' as const, text: source },
  ],
})

it('keeps separate exact cues and symbol definitions around broken expressions without exporting the damaged glyphs', () => {
  const source = paper(block)
  const rows = suggestProcedure(extractProcedure(source), 'diversity')
  const choice = makeProcedureSelection(rows, 'diversity')!
  expect(rows).toHaveLength(4)
  expect(rows.every(row => row.page === 6 && block.includes(row.text))).toBe(true)
  expect(choice.text).toContain('Evenness')
  expect(choice.text).toContain('richness metric')
  expect(choice.text).toContain(define)
  expect(choice.text).not.toMatch(/[¼\u0000]|earlier/)
  expect(choice.checks.join('')).toContain('核对公式')
  expect(parameterSource(choice)).toBe(intro)
  expect(procedureBundle(rows, false).length).toBeLessThanOrEqual(2400)
})

it('does not jump across intervening prose, page breaks, or unrelated sections', () => {
  for (const gap of ['Different protocols were used at another site.', 'Discussion', 'x'.repeat(170)]) {
    const source = paper([intro, gap, 'Another metric is defined as follows:', define].join('\n\n'))
    const rows = suggestProcedure(extractProcedure(source), 'diversity')
    expect(rows.map(row => row.text)).toEqual([intro])
  }
})

it('includes only checked excerpts, with independent navigation and removal of a neighboring definition', () => {
  const onJump = vi.fn(), onApply = vi.fn()
  render(<ProcedurePanel paper={paper(block)} onJump={onJump} onApply={onApply} />)
  fireEvent.click(screen.getByRole('button', { name: /已选 4/ }))
  const excerpt = within(screen.getByText(define).closest('article')!)
  fireEvent.click(excerpt.getByRole('button', { name: '第 6 页' }))
  expect(onJump).toHaveBeenCalledWith(6, define)
  fireEvent.click(excerpt.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: '用所选方法分析' }))
  const choice = onApply.mock.calls[0]![0]
  expect(choice.evidence).toHaveLength(3)
  expect(choice.text).not.toContain('taxon count')
  expect(choice.text).toContain(intro)
})
