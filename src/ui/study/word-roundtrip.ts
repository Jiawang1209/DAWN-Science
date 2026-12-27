import type JSZip from 'jszip'
import { pendingLink, type Ledger } from './synthesis-model.js'
import { xmlText, type Manuscript } from './synthesis-writing.js'
import { x } from './common.js'

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const bib = 'http://schemas.openxmlformats.org/officeDocument/2006/bibliography'
const limit = 24 * 1024 * 1024
const failure = () =>
  Error(
    x(
      '无法读取此文档。请选择 24 MiB 以内、保留 DAWN 书签和动态引文的 DOCX。',
      'Choose a DOCX up to 24 MiB with DAWN bookmarks and citation fields.',
    ),
  )
const attr = (e: Element, k: string) => e.getAttributeNS(word, k) ?? ''
const clean = (s: string) => xmlText(s).trim().replace(/\r\n?/g, '\n')
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
const digest = async (s: string) => {
  const a = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(a, 0, 8), (n) => n.toString(16).padStart(2, '0')).join('')
}
// One-way opaque marker. Do not embed ledger ids, original drafts, evidence or
// notes. The checksum identifies stale copies, it is NOT an authenticity check.
export async function wordBookmark(id: string, text: string, ids: string[]) {
  return 'DSW_' + (await digest(id)) + '_' + (await digest(JSON.stringify([clean(text), ids.slice().sort()])))
}
async function readXML(item: JSZip.JSZipObject | undefined, max: number) {
  if (!item || item.dir || item.unsafeOriginalName !== item.name) throw failure()
  const stream = (
    item as JSZip.JSZipObject & { internalStream: (type: 'uint8array') => JSZip.JSZipStreamHelper<Uint8Array> }
  ).internalStream('uint8array')
  // Bound the actual byte stream, not just the declared size in the ZIP index.
  const bytes = await new Promise<Uint8Array>((resolve, reject) => {
    const parts: Uint8Array[] = []
    let count = 0
    stream
      .on('error', () => reject(failure()))
      .on('data', (b) => {
        count += b.length
        if (count > max) {
          stream.pause()
          reject(failure())
          return
        }
        parts.push(b)
      })
      .on('end', () => {
        if (count > max) return
        const all = new Uint8Array(count)
        let offset = 0
        for (const b of parts) {
          all.set(b, offset)
          offset += b.length
        }
        resolve(all)
      })
      .resume()
  })
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(raw)) throw failure()
  const doc = new DOMParser().parseFromString(raw, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length || doc.getElementsByTagName('*').length > 150000) throw failure()
  return doc
}

interface SourceName {
  title: string
  doi: string
  year: string
}
async function sourcesOf(zip: JSZip) {
  const names = zip.file(/^customXml\/item\d+\.xml$/)
  if (names.length > 8) throw failure()
  const sources = new Map<string, SourceName>()
  for (const entry of names) {
    const doc = await readXML(entry, 1024 * 1024)
    if (doc.documentElement.namespaceURI !== bib || doc.documentElement.localName !== 'Sources') continue
    for (const row of doc.getElementsByTagNameNS(bib, 'Source')) {
      const get = (k: string) => normalize(row.getElementsByTagNameNS(bib, k)[0]?.textContent ?? '')
      const tag = get('Tag')
      if (!/^dawn\d+$/.test(tag)) continue
      if (sources.has(tag)) throw failure()
      sources.set(tag, { title: get('Title'), year: get('Year'), doi: get('StandardNumber') })
    }
  }
  return sources
}
export interface WordChange {
  id: string
  section: string
  before: string
  after: string
  problem: string
}
export interface WordReview {
  changes: WordChange[]
  matched: number
  unchanged: number
  unmatched: number
  missing: number
}
function inspect(p: Element, mark: Element) {
  let depth = 0,
    text = '',
    prefix = '',
    started = false,
    ended = false,
    invalid = false,
    code = ''
  const fields: string[] = []
  for (const e of p.getElementsByTagName('*')) {
    // Equations (OMML) and extension content can carry visible text outside
    // WordprocessingML. Never offer a partial transcription for adoption.
    if (e.namespaceURI !== word) {
      invalid = true
      continue
    }
    const tag = e.localName
    if (
      [
        'del',
        'ins',
        'moveFrom',
        'moveTo',
        'vanish',
        'fldSimple',
        'drawing',
        'object',
        'txbxContent',
        'p',
        'sym',
        'footnoteReference',
        'endnoteReference',
        'commentReference',
        'delText',
        'delInstrText',
        'softHyphen',
        'noBreakHyphen',
        'ptab',
        'pict',
        'ruby',
      ].includes(tag)
    )
      invalid = true
    if (e === mark) started = true
    if (tag === 'bookmarkEnd' && attr(e, 'id') === attr(mark, 'id')) {
      if (!started || ended) invalid = true
      ended = true
    }
    if (tag === 'fldChar') {
      switch (attr(e, 'fldCharType')) {
        case 'begin':
          if (++depth !== 1 || !ended) invalid = true
          code = ''
          break
        case 'separate':
          if (depth !== 1) invalid = true
          break
        case 'end':
          if (--depth !== 0) invalid = true
          fields.push(code.trim())
          break
        default:
          invalid = true
      }
    }
    if (tag === 'instrText') {
      if (!depth) invalid = true
      code += e.textContent ?? ''
    }
    if (depth) continue
    const value = tag === 't' ? (e.textContent ?? '') : tag === 'tab' ? '\t' : tag === 'br' || tag === 'cr' ? '\n' : ''
    if (!started) prefix += value
    if (started && !ended) text += value
    // Typing after the end of a bookmark can leave the added text outside.
    if (ended && value.trim()) invalid = true
  }
  if (
    prefix.trim() &&
    !/^\[(?:待核|含分歧或支持不足|Pending(?: review)?|Mixed or insufficient support)\]$/i.test(prefix.trim())
  )
    invalid = true
  if (!ended || depth || !text.trim() || text.length > 24000) invalid = true
  const keys: string[] = []
  for (const f of fields) {
    if (!/^CITATION\s/i.test(f)) {
      invalid = true
      continue
    }
    const tags = Array.from(f.matchAll(/(?:^CITATION|\\m)\s+(?:"([^"]+)"|(\S+))/gi), (m) =>
      (m[1] ?? m[2]!).toLowerCase(),
    )
    if (!tags.length) invalid = true
    keys.push(...tags)
  }
  return { text: clean(text), keys, invalid }
}
export async function wordChanges(bytes: ArrayBuffer, draft: Manuscript): Promise<WordReview> {
  if (bytes.byteLength > limit) throw failure()
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(bytes).catch(() => {
    throw failure()
  })
  if (Object.keys(zip.files).length > 2048 || zip.file(/vbaproject\.bin$/i).length) throw failure()
  const doc = await readXML(zip.file('word/document.xml') ?? undefined, 5 * 1024 ** 2)
  const body = doc.getElementsByTagNameNS(word, 'body')[0]
  if (!body) throw failure()
  const sources = await sourcesOf(zip)
  const entries = new Map(draft.entries.map((entry) => [entry.id, entry.paper]))
  const records = new Map<string, { name: string; section: string; id: string; before: string; ids: string[] }>()
  for (const section of draft.sections)
    for (const p of section.paragraphs) {
      if (!p.claimId) continue
      const name = await wordBookmark(p.claimId, p.text, p.citedIds)
      records.set(name.slice(0, 20), { name, section: section.name, id: p.claimId, before: p.text, ids: p.citedIds })
    }
  const items = Array.from(body.getElementsByTagNameNS(word, 'bookmarkStart')).filter((e) =>
    attr(e, 'name').startsWith('DSW_'),
  )
  if (!items.length || items.length > 5000) throw failure()
  const changes: WordChange[] = []
  const seen = new Set<string>()
  const paragraphs = new Set<Element>()
  let unchanged = 0,
    unmatched = 0
  for (const marker of items) {
    const name = attr(marker, 'name'),
      key = name.slice(0, 20)
    if (seen.has(key)) throw failure()
    seen.add(key)
    const current = records.get(key)
    if (!current) {
      unmatched++
      continue
    }
    const paragraph = marker.parentElement
    if (!paragraph || paragraph.localName !== 'p' || paragraph.parentElement !== body || paragraphs.has(paragraph))
      throw failure()
    paragraphs.add(paragraph)
    const { text, keys, invalid } = inspect(paragraph, marker)
    const remaining = new Set(current.ids)
    let mismatch = keys.length !== remaining.size
    for (const tag of keys) {
      const source = sources.get(tag)
      const candidates = [...remaining].filter((id) => {
        const paper = entries.get(id)
        if (
          !paper ||
          !source ||
          !source.title ||
          normalize(paper.title) !== source.title ||
          normalize(paper.year) !== source.year
        )
          return false
        return source.doi === normalize(paper.doi.replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, ''))
      })
      if (candidates.length !== 1) mismatch = true
      else remaining.delete(candidates[0]!)
    }
    const problem = invalid
      ? x(
          '书签不完整，或含修订、公式、脚注等特殊内容，需在 Word 核查',
          'Check incomplete bookmarks, tracked changes, equations, notes or special content in Word',
        )
      : mismatch || remaining.size
        ? x('引文、题名、年份或 DOI 有变化，需在综述中重核', 'Check changed citations or sources')
        : name !== current.name
          ? x('导出后本地正文或来源已改变', 'Local text or references changed after export')
          : ''
    if (!problem && current.before === text) {
      unchanged++
      continue
    }
    changes.push({ id: current.id, section: current.section, before: current.before, after: text, problem })
  }
  const matched = items.length - unmatched
  return { changes, unchanged, matched, unmatched, missing: records.size - matched }
}

// Only change reviewed claim text. Do not adopt citations, overwrite local
// notes, create or delete claims. Any reused judgment must be re-established.
export function adoptWordChanges(ledger: Ledger, changes: WordChange[]) {
  const chosen = new Map(changes.filter((r) => !r.problem && !!r.after.trim()).map((r) => [r.id, r]))
  if (!chosen.size) return ledger
  const sections = ledger.sections.map((section) => ({
    ...section,
    claims: section.claims.map((c) => {
      const row = chosen.get(c.id)
      if (!row || row.before !== c.text.trim()) return c
      return { ...c, text: row.after, links: c.links.map((link) => ({ ...pendingLink(link.key), note: link.note })) }
    }),
  }))
  return { ...ledger, sections }
}
