import type { Manuscript } from './synthesis-writing.js'
import { xmlText } from './synthesis-writing.js'
import { authorNames } from './style-data.js'

const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/bibliography'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const guid = () => '{' + crypto.randomUUID().toUpperCase() + '}'
const safe = (s: string) => xmlText(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const tag = (field: string, value?: string) => (value ? '<b:' + field + '>' + safe(value) + '</b:' + field + '>' : '')
export const wordKey = (index: number) => 'DAWN' + (index + 1)
export function wordSources(entries: Manuscript['entries']) {
  const items = entries.map(({ paper }, i) => {
    const authors = authorNames(paper.authors)
      .map((a) => '<b:Person>' + tag('Last', a.literal || a.family) + tag('First', a.given) + '</b:Person>')
      .join('')
    const author = authors ? '<b:Author><b:Author><b:NameList>' + authors + '</b:NameList></b:Author></b:Author>' : ''
    const doi = paper.doi.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')
    return (
      '<b:Source>' +
      tag('Tag', wordKey(i)) +
      tag('SourceType', 'JournalArticle') +
      tag('Guid', guid()) +
      author +
      tag('Title', paper.title) +
      tag('JournalName', paper.journal) +
      tag('Year', paper.year) +
      tag('StandardNumber', doi) +
      (/^10\.\d{4,9}\/\S+$/.test(doi) ? tag('URL', 'https://doi.org/' + doi) : '') +
      '</b:Source>'
    )
  })
  return declaration + '<b:Sources xmlns:b="' + ns + '">' + items.join('') + '</b:Sources>'
}
/** Embed the bibliography in this document's custom XML data store only.
 * Never edit Word's global sources, settings, styles or installed add-ins. */
export async function embedSources(bytes: ArrayBuffer, entries: Manuscript['entries']) {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(bytes)
  if (zip.file('customXml/item1.xml')) throw Error('Unexpected customXml')
  const append = async (filename: string, closing: string, extra: string) => {
    const xml = await zip.file(filename)?.async('text')
    if (!xml?.includes(closing)) throw Error('Invalid Office package')
    zip.file(filename, xml.replace(closing, extra + closing))
  }
  await append(
    '[Content_Types].xml',
    '</Types>',
    '<Override PartName="/customXml/itemProps1.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/>',
  )
  await append(
    'word/_rels/document.xml.rels',
    '</Relationships>',
    '<Relationship Id="rIdDawnSources" Type="' + rel + 'customXml" Target="../customXml/item1.xml"/>',
  )
  zip.file('customXml/item1.xml', wordSources(entries))
  zip.file(
    'customXml/itemProps1.xml',
    declaration +
      '<ds:datastoreItem ds:itemID="' +
      guid() +
      '" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs><ds:schemaRef ds:uri="' +
      ns +
      '"/></ds:schemaRefs></ds:datastoreItem>',
  )
  zip.file(
    'customXml/_rels/item1.xml.rels',
    declaration +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' +
      rel +
      'customXmlProps" Target="itemProps1.xml"/></Relationships>',
  )
  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })
}
