import type { PDFDocumentProxy } from 'pdfjs-dist'
import { expect, it, vi } from 'vitest'
import { parsePDF } from '../../src/ui/study/parse.js'
import { studyFrontMatter } from '../../src/ui/study/structure-front.js'
import { assembleStudyPages, type ExtractedSheet } from '../../src/ui/study/structure-layout.js'
import { orderFront } from '../../src/ui/study/structure-sidebar.js'

// Supply a synthetic text layer to parsePDF. There is no worker or real PDF
// involved, and the page layout, reading order and metadata paths all run.
vi.mock('pdfjs-dist', () => ({ OPS: {} }))

type Block = ExtractedSheet['blocks'][number]
const line = (text: string, y: number, h = 0.014, x = 0.34, end = 0.93): Block => ({
  text,
  rect: [x, y, end, y + h],
  kind: 'body',
})
const heading = (text: string, y: number): Block => ({ ...line(text, y, 0.032), kind: 'heading' })
const rail = (text: string, y: number) => line(text, y, 0.009, 0.06, 0.27)
const sheet = (blocks: Block[], page = 1): ExtractedSheet => ({ page, blocks, columns: 2, marginalNumbers: [] })

const title = 'Seasonal water storage in coastal ponds'
const byline = 'Eva Lu¹,²*, Nico KehlID² and Mei Lin³†'
const affiliation = '¹ Department of Earth Science'
const sentences = [
  'Small coastal ponds can retain water even during a prolonged dry season.',
  'We measured changes in water depth at fifteen sites in two different years.',
  'We placed sensors along the shore and in the open water of each pond.',
  'Storage declined slowly at shaded sites and more rapidly in exposed ponds.',
  'The estimates describe the sampled sites and may differ in other regions.',
]
const intro = sentences.join(' ')
const cover = () => [
  heading(title, 0.095),
  line(byline, 0.17),
  line(affiliation, 0.205, 0.009),
  line(sentences[0]!, 0.3),
  rail('Edited by: Lee Yang', 0.315),
  line(sentences[1]!, 0.33),
  rail('Reviewed by: Sam Khan', 0.345),
  line(sentences[2]!, 0.36),
  line(sentences[3]!, 0.39),
  line(sentences[4]!, 0.42),
  line('Keywords: storage, ponds', 0.49),
]

async function importCover(blocks: Block[]) {
  const items = blocks.map(({ text, rect: [x, y, right, bottom] }) => {
    const size = 1000 * (bottom - y)
    return {
      str: text,
      transform: [size, 0, 0, size, x * 1000, 1000 * (1 - bottom)],
      width: 1000 * (right - x),
      height: size,
    }
  })
  const pdf = {
    numPages: 1,
    getMetadata: async () => ({ info: { Title: 'Untitled document', Author: 'Eva Lu' } }),
    getPage: async () => ({
      getTextContent: async () => ({ items }),
      getViewport: () => ({ width: 1000, height: 1000, transform: [1, 0, 0, -1, 0, 1000] }),
      cleanup: () => {},
    }),
  } as unknown as PDFDocumentProxy
  return parsePDF(
    new Blob(),
    'synthetic',
    'sample.pdf',
    async () => {},
    new AbortController().signal,
    async () => pdf,
  )
}

it('imports a summary without an Abstract heading while preserving sidebar text and printed contributors', async () => {
  const article = await importCover(cover())
  expect(article).toMatchObject({ title, authors: 'Eva Lu, Nico Kehl, Mei Lin', abstract: intro })
  const text = article.pages[0]!.text
  expect(text).toContain('Edited by: Lee Yang')
  expect(text).toContain('Reviewed by: Sam Khan')
  expect(text).toContain(sentences.join('\n'))
  expect(text.match(/Small coastal ponds/g)).toHaveLength(1)
})

it('retains an explicitly labelled abstract and keeps the editorial rail out of it', async () => {
  const blocks = cover()
  blocks.splice(3, 0, heading('Abstract', 0.24))
  expect(orderFront([sheet(blocks)]).summary).toBe('')
  const article = await importCover(blocks)
  expect(article.abstract).toBe(intro)
})

it('follows a summary onto the next page up to Keywords, excluding page headers and subsequent sections', () => {
  const last = 'The same sampling schedule could be repeated at other sites with different rainfall regimes.'
  const first = sheet([...cover().slice(0, -1), line('Journal of Pond Studies', 0.95)])
  const second = sheet(
    [line('Running header', 0.025), line(last, 0.09), line('Key words: seasons', 0.17), heading('Introduction', 0.21)],
    2,
  )
  const ordered = orderFront([first, second])
  expect(ordered.summary).toBe(intro + ' ' + last)
  expect(ordered.sheets[1]).toBe(second)
  expect(ordered.sheets[0]!.blocks.every((b) => !b.text.includes(last))).toBe(true)
})

it('leaves conventional columns and later pages intact even with a left-column heading', () => {
  const ordinary = sheet([
    { ...line('Introduction to the pond survey', 0.09, 0.03, 0.065, 0.46), kind: 'heading' },
    line('Edited by the field coordinator during sampling.', 0.16, 0.012, 0.065, 0.46),
    line('Each observer recorded water depth independently.', 0.19, 0.012, 0.065, 0.46),
    { ...line('Sampling strategy', 0.09, 0.03, 0.535, 0.93), kind: 'heading' },
    line('A second team recorded the surface area.', 0.16, 0.012, 0.535, 0.93),
  ])
  const pages = [ordinary, sheet(cover(), 2)]
  const original = assembleStudyPages(pages)
  expect(orderFront(pages).summary).toBe('')
  expect(assembleStudyPages(orderFront(pages).sheets)).toEqual(original)
  expect(orderFront([pages[1]!]).summary).toBe('')
})

it('requires a sidebar marker and a clear summary boundary; a table in the body disqualifies it', () => {
  expect(orderFront([sheet(cover().filter((b) => b.rect[0] > 0.3))]).summary).toBe('')
  expect(orderFront([sheet(cover().slice(0, -1))]).summary).toBe('')
  const blocks = cover()
  blocks[5] = { ...blocks[5]!, kind: 'table' }
  expect(orderFront([sheet(blocks)]).summary).toBe('')
})

it('uses the article citation across DOI line breaks, excluding dataset links and malformed PDF author lists', () => {
  const first = sheet([
    heading(title, 0.09),
    line(byline, 0.17),
    line(affiliation, 0.2),
    line('Citation: Lu et al. (2024). Pond data. https://doi.\norg/10.12345/pond.\n2024.008', 0.23),
    line('Abstract', 0.31),
    line(intro, 0.35),
    line('Keywords: ponds', 0.52),
    line('Dataset https://doi.org/10.22222/data.998', 0.57),
  ])
  const front = studyFrontMatter(first, assembleStudyPages([first]), 'draft.pdf', { Author: 'Lu#_#Lin' })
  expect(front).toMatchObject({
    title,
    authors: 'Eva Lu, Nico Kehl, Mei Lin',
    year: '2024',
    doi: '10.12345/pond.2024.008',
    abstract: intro,
  })
})

it('preserves complete embedded credits and ignores a citation footer and a correspondence line inside a labelled abstract', () => {
  const first = sheet([
    heading(title, 0.09),
    line(byline, 0.17),
    line(affiliation, 0.2),
    line('Abstract\n' + sentences[0] + '\nCorrespondence to: Nico Kehl\n(contact@example.org)\n' + sentences[1], 0.3),
    line('How to cite this article: Lu et al. Pond data. doi:10.56789/draft.98', 0.86),
  ])
  const second = sheet([line('Competing interests: The authors report none.', 0.09), heading('Introduction', 0.17)], 2)
  const front = studyFrontMatter(first, assembleStudyPages([first, second]), 'sample.pdf', {
    Author: 'Eva Lu; Nico Kehl; Mei Lin; An Yu',
  })
  expect(front.authors).toBe('Eva Lu; Nico Kehl; Mei Lin; An Yu')
  expect(front.abstract).toBe(sentences.slice(0, 2).join(' '))
})

it('orders raised isotope masses within their own physical line and reassembles a hyphenated word', () => {
  const blocks = cover()
  blocks.splice(
    5,
    1,
    line('13', 0.327, 0.008, 0.58, 0.595),
    line('The laboratory measured', 0.33, 0.014, 0.34, 0.57),
    line('C in each water sample using cali-', 0.33, 0.014, 0.6, 0.93),
    line('brated collection devices.', 0.348),
  )
  const ordered = orderFront([sheet(blocks)])
  expect(ordered.summary).toBe(
    [
      sentences[0],
      'The laboratory measured 13C in each water sample using calibrated collection devices.',
      ...sentences.slice(2),
    ].join(' '),
  )
})

it('rejects a DOI available only in a citation footer or a dataset link in the abstract', () => {
  const first = sheet([
    heading(title, 0.09),
    line('Abstract', 0.2),
    line('We compared observations across ponds using data deposited at https://doi.org/10.43210/site.4.', 0.3),
    line('Keywords: ponds', 0.46),
    line('How to cite this article: Lu and Kehl. doi:10.43210/example.321', 0.92),
  ])
  const front = studyFrontMatter(first, assembleStudyPages([first]), 'sample.pdf')
  expect(front.doi).toBe('')
  expect(front.abstract).toContain('https://doi.org/10.43210/site.4.')
})

it('reassembles a wrapped printed title and normalizes detached accents while keeping the printed publication year', () => {
  const first = sheet([
    heading('Seasonal water storage in', 0.09),
    heading('coastal ponds', 0.13),
    line('Zoë Major1,2, Ada Mu¨ ller2 and Bo Lee1*', 0.19),
    line(affiliation, 0.22),
    line('Received: October 18, 2022', 0.28),
    line('Published online: May 4, 2023', 0.33),
  ])
  const front = studyFrontMatter(first, assembleStudyPages([first]), 'sample.pdf', {
    Title: 'Microsoft Word - revised',
  })
  expect(front).toMatchObject({ title, authors: 'Zoë Major, Ada Müller, Bo Lee', year: '2023' })
})

it('uses the printed title below a generic article classification when metadata is blank', () => {
  const first = sheet([heading('Research article', 0.1), heading(title, 0.18), line(byline, 0.23)])
  expect(studyFrontMatter(first, assembleStudyPages([first]), 'paper.pdf').title).toBe(title)
})
