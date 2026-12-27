import { expect, it } from 'vitest'
import { emptyPaper, buildMaterials } from '../../src/ui/study/model.js'
import { bindCitedCaptions, visualDiscussion, visualInstruction } from '../../src/ui/study/visual-sources.js'
import { labelDiscussionSources } from '../../src/ui/study/citation-sources.js'

const study = (id: string, ...pages: string[]) => ({
  ...emptyPaper(id, 'Trees ' + id),
  pages: pages.map((text, i) => ({ origin: 'native' as const, page: i + 1, text })),
})
const fig = 'Figure 3. Mean species richness in grasslands.'
const tbl = 'Table 3. Species counts at each site.'

it('prioritises requested object pages over earlier in-text mentions and preserves numbering by paper', () => {
  const a = study(
    'a',
    'Figure 3 shows mean species richness.',
    ...Array(36).fill('Measurements in woodland.'),
    fig + '\n\n' + tbl + '\n\nSite\tSpecies\nOak\t20',
  )
  const b = study('b', 'Fig. 3. Stem growth and soil carbon.')
  const { used, text } = visualDiscussion([a, b], '图3a 怎么画？对照表3', 4)
  expect(used.filter((s) => s.visual).map((s) => [s.label, s.id, s.page, s.visual!.kind])).toEqual([
    ['S1', 'a', 38, 'figure'],
    ['S2', 'b', 1, 'figure'],
    ['S3', 'a', 38, 'table'],
  ])
  expect(text).toContain('[S1] ' + fig)
  expect(text).toContain('Oak\t20')
  expect(used.filter((s) => s.text === fig)).toHaveLength(1)
  expect(new Set(used.map((s) => s.label)).size).toBe(used.length)
  expect(visualInstruction(used, '表3')).not.toContain('Trees a')
})

it('never invents an anchor for duplicate numbers or a missing supplement', () => {
  const a = study('a', fig, 'Fig. 3. Another independent figure.', 'See Figure S3.')
  expect(visualDiscussion([a], 'Fig. 3 and Fig. S3', 32).used.some((s) => s.visual)).toBe(false)
})

it('general questions preserve the old material order and only upgrade actual cited captions', () => {
  const p = study('a', 'Figure 3 shows mean species richness.', fig, tbl)
  const old = labelDiscussionSources(buildMaterials([p], 'richness').used)
  const result = visualDiscussion([p], 'richness', 32)
  expect(result).toEqual(old)
  const captions = result.used.find((s) => s.text.startsWith('Figure 3.'))!
  bindCitedCaptions([p], result.used, 'See [' + captions.label + '] and [S1]')
  expect(result.used.filter((s) => s.visual)).toEqual([captions])
  expect(captions.visual?.page).toBe(2)
  expect(visualInstruction(result.used, 'richness')).toBe('')
})
