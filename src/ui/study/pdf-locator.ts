import type { PdfRect } from '../../protocol/pdf-reading.js'
import { relativeRects } from '../pdf-selection.js'
import type { StudyPage } from './types.js'

type Offset = { index: number; start: number; end: number }
type Match = { first: Offset; last: Offset }
type CitationMatch = {
  state: 'found' | 'ocr' | 'region' | 'partial' | 'ambiguous' | 'missing' | 'page'
  rects: PdfRect[]
  kind?: 'table'
}

// A page-sized source is not a quotation. Do not paint hundreds of lines or
// guess at the first few words when the evidence is missing.
const eligible = (quote: string) => !!quote.trim() && quote.length <= 700
const fold = (str: string) =>
  str
    .normalize('NFKC')
    .replace(/[\s\u00ad\u200b\u2060\ufeff]/gu, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑‒–−]/g, '-')

// Map normalized UTF-16 offsets back to individual runs. One PDF.js glyph
// can be a ligature, a surrogate pair, or a letter with combining accents.
function indexRuns(runs: readonly string[]) {
  const offsets: Offset[] = []
  const chars: string[] = []
  const breaks = new Set<number>()
  for (const [index, run] of runs.entries()) {
    for (const part of run.matchAll(/.\p{M}*/gsu)) {
      const value = fold(part[0])
      if (!value) {
        if (/[\r\n]/.test(part[0])) breaks.add(chars.length)
        continue
      }
      const offset = { index, start: part.index, end: part.index + part[0].length }
      for (let i = 0; i < value.length; i++) {
        chars.push(value[i]!)
        offsets.push(offset)
      }
    }
    breaks.add(chars.length)
  }
  return { text: chars.join(''), breaks, offsets }
}

function find(runs: readonly string[], quote: string): Match | 'ambiguous' | undefined {
  const needle = fold(quote)
  if (!needle) return
  const { text, breaks, offsets } = indexRuns(runs)
  const lookup = (body: string, key: string, map: Offset[]): Match | 'ambiguous' | undefined => {
    const start = body.indexOf(key)
    if (start < 0) return
    // A positive number or a truncated decimal cannot substantiate its
    // negative or higher-precision counterpart.
    const left = body[start - 1] ?? ''
    const after = body.slice(start + key.length, start + key.length + 2)
    if (/^\d/.test(key) && /[-+\d]/.test(left)) return
    if (/\d$/.test(key) && /^(?:\d|\.\d)/.test(after)) return
    if (body.indexOf(key, start + 1) >= 0) return 'ambiguous'
    return { first: map[start]!, last: map[start + key.length - 1]! }
  }
  const exact = lookup(text, needle, offsets)
  if (exact) return exact
  // Only allow typographic word breaks. Decimal points, signs, inequalities,
  // units, and punctuation within numbers are never stripped.
  const joined = quote.replace(/(\p{L})[-‐][ \t]*\r?\n\s*(?=\p{L})/gu, '$1')
  const skip = new Set<number>()
  for (const part of text.matchAll(/(?<=\p{L})-(?=\p{L})/gu)) {
    if (breaks.has(part.index + 1)) skip.add(part.index)
  }
  if (skip.size || joined !== quote) {
    const compact = text
      .split('')
      .filter((_, i) => !skip.has(i))
      .join('')
    return lookup(
      compact,
      fold(joined),
      offsets.filter((_, i) => !skip.has(i)),
    )
  }
}

export function citationSpan(text: string, quote: string) {
  if (!eligible(quote)) return
  const hit = find([text], quote)
  if (!hit || hit === 'ambiguous') return
  return { start: hit.first.start, end: hit.last.end }
}

// When a file stores both columns row by row, a DOM Range across consecutive
// lines on the left would also select the right. Reconstruct the reading order
// only when needed, then measure each contributing span separately.
function visualRows(nodes: Text[], page: DOMRect, layout: StudyPage['layout']) {
  const entries = nodes
    .map((node) => ({ node, box: node.parentElement!.getBoundingClientRect() }))
    .filter(
      ({ node, box }) =>
        box.width &&
        box.height &&
        !(
          layout?.lineNumbers?.includes(node.data.trim()) &&
          (box.right < page.left + page.width * 0.1 || box.left > page.right - page.width * 0.1)
        ),
    )
    .sort((a, b) => a.box.top - b.box.top)
  const rows: (typeof entries)[] = []
  for (const entry of entries) {
    const row = rows.at(-1)
    const first = row?.[0]?.box
    if (first && row && entry.box.top - first.top < Math.max(first.height, entry.box.height) * 0.48) row.push(entry)
    else rows.push([entry])
  }
  return rows.map((row) => row.sort((a, b) => a.box.left - b.box.left))
}

type Rows = ReturnType<typeof visualRows>

function* visualOrders(rows: Rows, page: DOMRect, layout: StudyPage['layout']) {
  const ordered = rows.flat()
  yield ordered.map((item) => item.node)
  const columns = layout?.columns === 3 ? 3 : 2
  const lanes: Text[][] = Array.from({ length: columns }, () => [])
  for (const { node, box } of ordered) {
    const middle = ((box.left + box.right) / 2 - page.left) / page.width
    lanes[Math.min(columns - 1, Math.max(0, Math.floor(middle * columns)))]!.push(node)
  }
  if (lanes.filter((lane) => lane.length).length >= 2) yield lanes.flat()
}

// A table extractor may emit cells in a different order from PDF.js. Only
// resolve full, unchanged cells within a single consecutive group of lines.
// Repeated years and counts require two other unique cells on the same line.
function tableCells(rows: Rows, quote: string) {
  const keys = quote
    .split(/[\r\n\t]+/)
    .map(fold)
    .filter(Boolean)
  if (keys.length < 4 || keys.length > 32 || keys.filter((key) => /^[-+]?\d+(?:[.,]\d+)?%?$/.test(key)).length < 2)
    return
  const targets = new Map<string, { count: number; hits: { node: Text; line: number }[] }>()
  for (const key of keys) {
    const target = targets.get(key)
    if (target) target.count++
    else targets.set(key, { count: 1, hits: [] })
  }
  rows.forEach((row, line) => {
    for (const { node } of row) targets.get(fold(node.data))?.hits.push({ node, line })
  })
  const anchors = new Map<number, number>()
  let distinctive = false
  for (const [key, { count, hits }] of targets) {
    if (hits.length < count) return
    if (hits.length !== 1) continue
    const line = hits[0]!.line
    anchors.set(line, (anchors.get(line) ?? 0) + 1)
    if (key.length >= 5 && /\p{L}/u.test(key)) distinctive = true
  }
  if (!distinctive || ![...anchors.values()].some((n) => n >= 2)) return
  const selected = new Set<Text>()
  const lines = new Map<number, number>()
  for (const { count, hits } of targets.values()) {
    const matches = hits.length === 1 ? hits : hits.filter(({ line }) => (anchors.get(line) ?? 0) >= 2)
    if (matches.length !== count) return
    for (const { node, line } of matches) {
      selected.add(node)
      lines.set(line, (lines.get(line) ?? 0) + 1)
    }
  }
  const start = Math.min(...lines.keys())
  const end = Math.max(...lines.keys())
  if (lines.size > 6 || end - start + 1 !== lines.size || Math.max(...lines.values()) < 3) return
  for (let i = start; i < end; i++) {
    const a = rows[i]![0]!.box
    const b = rows[i + 1]![0]!.box
    if (b.top - a.top > Math.max(a.height, b.height) * 2.5) return
  }
  return rows.slice(start, end + 1).flatMap((row) => row.map(({ node }) => node).filter((node) => selected.has(node)))
}

function measure(nodes: Text[], { first, last }: Match, page: DOMRect) {
  const rects: DOMRect[] = []
  const range = document.createRange()
  for (let i = first.index; i <= last.index; i++) {
    const node = nodes[i]!
    if (!node.data.trim()) continue
    range.setStart(node, i === first.index ? first.start : 0)
    range.setEnd(node, i === last.index ? last.end : node.length)
    for (const r of range.getClientRects()) {
      if (!r.width || !r.height) continue
      // Join adjacent font runs on one baseline so borders do not cross
      // italic names or ligatures. Never bridge a gutter between columns.
      const prev = rects.at(-1)
      if (
        prev &&
        r.left >= prev.left &&
        r.left - prev.right < r.height * 0.45 &&
        Math.abs(prev.top - r.top) < r.height * 0.25 &&
        Math.abs(prev.bottom - r.bottom) < r.height * 0.25
      ) {
        const top = Math.min(prev.top, r.top)
        rects[rects.length - 1] = new DOMRect(
          prev.left,
          top,
          Math.max(prev.right, r.right) - prev.left,
          Math.max(prev.bottom, r.bottom) - top,
        )
      } else rects.push(r)
    }
  }
  return rects.length <= 200 ? relativeRects(rects, page) : []
}

// Reconstructed fractions and matrices may be in a different order in the
// text layer. Only trust a small saved region enclosing the *entire* quote.
function nativeRegion(row: StudyPage | undefined, quote: string) {
  if (row?.origin !== 'native' || !row.layout?.regions.length) return
  const hit = citationSpan(row.text, quote)
  if (!hit) return
  for (const { start, rect } of row.layout.regions) {
    if (start > hit.start) continue
    const next = row.text.indexOf('\n\n', start)
    if (next !== -1 && hit.end > next) continue
    const [x, y, right, bottom] = rect
    if (
      0 <= x &&
      x < right &&
      right <= 1 &&
      0 <= y &&
      y < bottom &&
      bottom <= 1 &&
      bottom - y <= 0.18 &&
      (bottom - y) * (right - x) <= 0.12
    )
      return rect
  }
}

export function locateStudyCitation(layer: HTMLElement, quote: string, row?: StudyPage): CitationMatch {
  if (!eligible(quote)) return { state: 'page', rects: [] }
  const page = layer.getBoundingClientRect()
  if (!page.width || !page.height) return { state: 'missing', rects: [] }
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  let size = 0
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (!node.data.trim()) continue
    size += node.length
    if (size > 120000 || nodes.length >= 12000) return { state: 'missing', rects: [] }
    nodes.push(node)
  }
  let rows: Rows = []
  const orders = function* () {
    yield nodes
    rows = visualRows(nodes, page, row?.layout)
    yield* visualOrders(rows, page, row?.layout)
  }
  for (const order of orders()) {
    const hit = find(
      order.map((node) => node.data),
      quote,
    )
    if (hit === 'ambiguous') return { state: 'ambiguous', rects: [] }
    if (!hit) continue
    const rects = measure(order, hit, page)
    if (!rects.length) continue
    if (layer.dataset.ocr) return { state: 'ocr', rects }
    if (quote.includes('\t') && quote.split('\t').length >= 4) return { state: 'found', kind: 'table', rects }
    return { state: 'found', rects }
  }
  if (row?.origin === 'native' && row.text.includes(quote)) {
    const cells = tableCells(rows, quote)
    if (cells?.length) {
      const first = { index: 0, start: 0, end: cells[0]!.length }
      const last = { index: cells.length - 1, start: 0, end: cells.at(-1)!.length }
      const rects = measure(cells, { first, last }, page)
      if (rects.length) return { state: 'found', kind: 'table', rects }
    }
  }
  const rect = nativeRegion(row, quote)
  if (rect) return { state: 'region', rects: [rect] }
  // A citation can join a complete introductory sentence to fragments of
  // a displayed equation. Highlight only a verified, unique full block.
  // No fuzzy prefixes, and never use this fallback on a modified page.
  if (row?.origin === 'native' && quote.includes('\n\n') && row.text.includes(quote)) {
    const part = quote
      .split(/\n\s*\n/)
      .sort((a, b) => b.length - a.length)[0]!
      .trim()
    if (fold(part).length >= 18) {
      const hit = find(
        nodes.map((node) => node.data),
        part,
      )
      if (hit && hit !== 'ambiguous') {
        const rects = measure(nodes, hit, page)
        if (rects.length) return { state: 'partial', rects }
      }
    }
  }
  return { state: 'missing', rects: [] }
}
