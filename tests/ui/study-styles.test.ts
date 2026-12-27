import { expect, it } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
import JSZip from 'jszip'
import { emptyPaper } from '../../src/ui/study/model.js'
import { styleData, validateStyle, applyStyle, authorNames } from '../../src/ui/study/style-data.js'
import { formatStyle } from '../../src/ui/study/style-render.js'
import type { Manuscript } from '../../src/ui/study/synthesis-writing.js'
import { wordDocument } from '../../src/ui/study/synthesis-office.js'

it('recognizes comma-separated full names without swapping or inventing initials', () => {
  expect(authorNames('Liang Yan, Guangsheng Zhou, Feng Zhang').map((a) => a.literal)).toEqual([
    'Liang Yan',
    'Guangsheng Zhou',
    'Feng Zhang',
  ])
  expect(authorNames('Zhou, G.; Yan, L.')).toEqual([
    { family: 'Zhou', given: 'G.' },
    { family: 'Yan', given: 'L.' },
  ])
  expect(authorNames('Y. Fu, Z. Zheng')).toHaveLength(2)
  expect(authorNames('Richard B. Harris, Wang Wenying, Badinqiuying, Andrew T. Smith, Donald J. Bedunah')).toHaveLength(
    5,
  )
})
const example: Manuscript = {
  title: 'Study',
  scope: 'Test',
  en: true,
  omitted: 0,
  options: { excerpts: false, supportedOnly: false },
  sections: [
    {
      name: 'Methods',
      paragraphs: [
        { text: 'Surveys', evidence: [], status: '', citation: '[1, 2]', citedIds: ['z', 'a'] },
        { text: 'Missing', evidence: [], status: 'Pending', citation: '', citedIds: [] },
        { text: 'Repeated', evidence: [], status: '', citation: '[1]', citedIds: ['z'] },
      ],
    },
  ],
  entries: ['z', 'a'].map((id) => ({
    id,
    paper: {
      ...emptyPaper(id, id === 'z' ? 'Water & soil' : 'Wetlands'),
      journal: 'Ecology',
      authors: id === 'z' ? 'Zhou, W.; Lee, X.' : 'Allen, P.',
      year: '2021',
      abstract: 'private-abstract',
    },
    label: '',
    reference: id === 'z' ? 'Zhou W. (2021). Water & soil.' : 'Allen P. (2021). Wetlands.',
    incomplete: false,
  })),
}
const xml =
  '<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0" class="in-text"><info><title>Test journal</title><id>local</id></info><citation><layout prefix="(" suffix=")" delimiter="; "><text variable="title"/></layout></citation><bibliography><sort><key variable="author"/></sort><layout><text variable="title"/></layout></bibliography></style>'
it('formats whole citation clusters without copying private metadata or executing style links', () => {
  expect(validateStyle(xml)).toBe('Test journal')
  expect(() => validateStyle('<!DOCTYPE style>' + xml)).toThrow()
  expect(() => validateStyle(xml.replace('bibliography', 'invalid'))).toThrow()
  const data = styleData(example)
  expect(JSON.stringify(data)).not.toContain('private-abstract')
  const out = applyStyle(example, formatStyle({ ...data, xml, lang: 'en-US' }))
  expect(out.sections[0]!.paragraphs.map((p) => p.citation)).toEqual(['(Water & soil; Wetlands)', '', '(Water & soil)'])
  expect(out.entries.map((e) => e.id)).toEqual(['a', 'z'])
  expect(out.entries[0]!.reference).toBe('Wetlands')
})
it('embeds Word sources, dynamic citation clusters and bibliography fields only on request', async () => {
  const file = await wordDocument(example, [], true)
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
  const zip = await JSZip.loadAsync(buffer)
  async function read(path: string) {
    const text = await zip.file(path)!.async('string')
    expect(new DOMParser().parseFromString(text, 'application/xml').querySelector('parsererror')).toBeNull()
    return text
  }
  const doc = await read('word/document.xml')
  expect(doc).toContain('CITATION DAWN1 \\m DAWN2')
  expect(doc).toContain('BIBLIOGRAPHY')
  expect(doc.match(/w:fldCharType="begin"/g)).toHaveLength(3)
  expect(doc.match(/w:fldCharType="end"/g)).toHaveLength(3)
  expect(await read('word/_rels/document.xml.rels')).toContain('../customXml/item1.xml')
  expect(await read('customXml/_rels/item1.xml.rels')).toContain('itemProps1.xml')
  expect(await read('customXml/itemProps1.xml')).toContain('bibliography')
  const sources = await read('customXml/item1.xml')
  expect(sources).toContain('Water &amp; soil')
  expect(sources).not.toContain('private-abstract')
  expect(sources.match(/<b:Source>/g)).toHaveLength(2)
  if (process.env.DAWN_TEST_CSL_DIR)
    writeFileSync(process.env.DAWN_TEST_CSL_DIR + '/dynamic.docx', new Uint8Array(buffer))
})
if (process.env.DAWN_TEST_CSL_DIR)
  it('runs the local APA and GB/T 7714 independent styles', () => {
    for (const path of ['apa', 'gb']) {
      const xml = readFileSync(process.env.DAWN_TEST_CSL_DIR + '/' + path + '.csl', 'utf8')
      validateStyle(xml)
      const out = formatStyle({ ...styleData(example), xml, lang: 'en-US' })
      expect(out.entries).toHaveLength(2)
      expect(out.citations[0]!.length).toBeGreaterThan(2)
      console.log(path, out)
    }
  })
