// Convert desktop database exports into the same metadata records as CSL JSON.
// Neither attachments nor external resource URLs are followed.
const authors = (values: string[]) => values.filter(Boolean).map(literal => ({ literal }))
const checkCount = (count: number) => {
  if (count > 5000) throw Error('Import exceeds 5000 records')
}

function endNoteXml(text: string) {
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text)) throw Error('Choose plain EndNote XML without a DTD')
  const xml = new DOMParser().parseFromString(text, 'application/xml')
  const records = xml.querySelectorAll('records > record')
  if (!records.length || xml.querySelector('parsererror')) throw Error('Invalid EndNote XML')
  checkCount(records.length)
  return Array.from(records, record => {
    const list = (selector: string) => Array.from(record.querySelectorAll(selector), n => n.textContent?.trim() ?? '').filter(Boolean)
    const first = (selector: string) => list(selector)[0]
    return {
      title: first('titles > title'), author: authors(list('authors > author')),
      publicationTitle: first('titles > secondary-title') ?? first('periodical > full-title'),
      year: first('dates > year'), abstract: first('abstract'), doi: first('electronic-resource-num'),
      tags: list('keywords > keyword'),
    }
  })
}

type Format = 'medline' | 'endnote' | 'wos'
function tagged(text: string, format: Format) {
  const entries: Record<string, unknown>[] = []
  let fields = new Map<string, string[]>(), last = ''
  const flush = () => {
    if (!fields.size) return
    const list = (key: string) => fields.get(key) ?? []
    const one = (key: string) => list(key)[0]
    const med = format === 'medline', end = format === 'endnote'
    const doi = med ? [...list('AID'), ...list('LID')].find(v => /\[doi\]$/i.test(v))?.replace(/\s*\[doi\]$/i, '')
      : one(end ? 'R' : 'DI')
    const names = med ? 'FAU' : 'AF'
    entries.push({
      title: one(end ? 'T' : 'TI'), year: one(med ? 'DP' : end ? 'D' : 'PY'),
      author: authors(end ? list('A') : list(names).length ? list(names) : list('AU')),
      publicationTitle: med ? one('JT') ?? one('TA') : end ? one('J') ?? one('B') : one('SO'),
      abstract: list(end ? 'X' : 'AB').join(' '), doi,
      tags: med ? list('OT') : list(end ? 'K' : 'DE').flatMap(v => v.split(';').map(s => s.trim()).filter(Boolean)),
    })
    checkCount(entries.length)
    fields = new Map()
    last = ''
  }
  const pattern = format === 'medline' ? /^([A-Z0-9]{2,4})\s*-\s*(.*)$/ :
    format === 'endnote' ? /^%(\S)\s*(.*)$/ : /^([A-Z0-9]{2})\s+(.*)$/
  const start = format === 'medline' ? 'PMID' : format === 'endnote' ? '0' : 'PT'
  for (const line of text.split(/\r\n?|\n/)) {
    if (format === 'wos' && /^(?:ER|EF)\s*$/.test(line)) { flush(); continue }
    const match = pattern.exec(line)
    if (match) {
      const key = match[1]!
      if (key === start) flush()
      if (!fields.size && key !== start) continue
      last = key
      if (!fields.has(key)) fields.set(key, [])
      fields.get(key)!.push(match[2]!.trim())
    } else if (last && line.trim()) {
      const values = fields.get(last)!
      if (format === 'wos' && (last === 'AU' || last === 'AF')) values.push(line.trim())
      else values[values.length - 1] += ' ' + line.trim()
    }
  }
  flush()
  return entries
}

export function normalizeReferences(input: string) {
  const text = input.trimStart()
  if (text.startsWith('<')) return JSON.stringify(endNoteXml(text))
  if (/^PMID\s*-\s*\d+/.test(text)) return JSON.stringify(tagged(text, 'medline'))
  if (/^%0\s/.test(text)) return JSON.stringify(tagged(text, 'endnote'))
  if (/^(?:FN |PT )/.test(text) && /^PT /m.test(text)) return JSON.stringify(tagged(text, 'wos'))
  return text
}

export async function referenceText(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' :
    bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  return new TextDecoder(encoding).decode(bytes)
}
