import { expect, it } from 'vitest'
import { selectionSources, type QuestionSeed } from '../../src/ui/study/selection-question.js'

const paper = { id: 'a', title: 'Grassland biomass' }
const selection: QuestionSeed = {
  kind: 'figure', page: 7, text: 'Figure 3. Grassland response. Sampling uncertainty.',
  image: 'data:image/png;base64,iVBORw0KGgo=', rects: [[0.1, 0.08, 0.91, 0.37]],
}

it('asking about caption text alone never includes an image, even on a captured figure', () => {
  const { materials, crops } = selectionSources(paper, selection)
  expect(crops).toHaveLength(0)
  expect(materials.used.every((item) => !item.region)).toBe(true)
  expect(materials.text).toContain('Grassland response')
  expect(JSON.stringify(materials)).not.toContain('iVBOR')
})

it.each(['figure', 'formula'] as const)('keeps one cited rectangle and no persisted pixels for a manual %s', (imageQuestion) => {
  const { materials, crops } = selectionSources(paper, { ...selection, imageQuestion })
  expect(crops).toMatchObject([{ label: 'S1', title: paper.title, page: 7, data: 'iVBORw0KGgo=' }])
  expect(materials.used).toMatchObject([{ ...paper, page: 7, text: selection.text, region: selection.rects![0], label: 'S1' }])
  expect(materials.text).toContain('[S1] ' + selection.text)
  expect(JSON.stringify(materials)).not.toContain('iVBOR')
})

it('never silently falls back to a caption when the requested crop has no usable PNG', () => {
  for (const image of ['', 'data:image/png;base64,', 'https://example.invalid/figure.png']) {
    expect(() => selectionSources(paper, { ...selection, image, imageQuestion: 'formula' })).toThrow()
  }
})
