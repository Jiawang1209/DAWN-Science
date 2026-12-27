import { expect, it } from 'vitest'
import { citationPassages, citationQuote, labelDiscussionSources } from '../../src/ui/study/citation-sources.js'
import type { Material } from '../../src/ui/study/model.js'

const page: Material = {
  id: 'a',
  title: 'Grassland',
  page: 6,
  text: 'The observed change was +45%. The other change was +62%.',
  label: 'S1',
  cut: false,
}

it('assigns one label per passage and binds it only to its paper and page in this question', () => {
  const other = { ...page, id: 'b', title: 'Forest', page: 0, text: 'Independent sample of 25 plots.' }
  const { text, used } = labelDiscussionSources([page, other])
  expect(used.map((s) => [s.label, s.id, s.page, citationQuote(s)])).toEqual([
    ['S1', 'a', 6, 'The observed change was +45%.'],
    ['S2', 'a', 6, 'The other change was +62%.'],
    ['S3', 'b', 0, other.text],
  ])
  expect(text).toContain('Forest · abstract only\n[S3] Independent sample')
  expect(text).toContain('Grassland · PDF p.6')
  expect(labelDiscussionSources([other]).used[0]?.label).toBe('S1')
  expect(page.text).toContain('45%. The other')
})

it('preserves original offsets across layout breaks, units and wrapped English and Chinese sentences', () => {
  const clauses = [
    'We measured 238\n\ngenera and 81 families.',
    'For growth, these\n\nnumbers correspond to 0.46±0.17 m²/ha.',
    '森林生物量提高了1.25%。',
    '相对湿度为80%。',
  ]
  const text = clauses.join(' ')
  expect(citationPassages(text)).toEqual(clauses)
  const large = 'αβ '.repeat(1800)
  const passages = citationPassages(large)
  expect(passages.every((s) => s.length <= 420 && large.includes(s))).toBe(true)
  expect(passages.join(' ')).toBe(large.trim())
})

it('keeps tabular records separate, including continuation cells on the next line', () => {
  const rows = ['Kenangan\t39\t2.14\t2018 &\n\t\t\t2021', 'Samboja\t16\t1.60\t2021']
  expect(citationPassages(rows.join('\n'))).toEqual(rows)
})

it('does not pass a whole historical page to the highlighter or invent missing evidence', () => {
  expect(citationQuote({ ...page, text: page.text.repeat(20) })).toBe('')
  expect(citationQuote(page)).toBe(page.text)
  expect(labelDiscussionSources([{ ...page, text: '\n \n' }])).toEqual({ text: '', used: [] })
})

it('separates equation glyphs and headings from a following definition', () => {
  const definition = 'where N is the number of all individuals of all species in the community.'
  const excerpts = citationPassages(';\n\n(3)\n\nln N\n\n' + definition)
  expect(excerpts.at(-1)).toBe(definition)
})
