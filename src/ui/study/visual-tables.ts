import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PdfOcrResult } from '../../protocol/pdf-ocr.js'
import type { PdfRect } from '../../protocol/pdf-reading.js'
import { tableCells } from './structure.js'
import type { StudyPage, StudyPaper } from './types.js'
import { captionLabel, type VisualTarget } from './visual-index.js'

const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/[‐‑‒–−]/g, '-')
    .trim()
    .toLowerCase()
const key = (s: string) => normalize(s).replace(/[\s\u00ad\u200b]/g, '')
const stop =
  /^(?:doi\s*:|https?:|notes?\s*[:.]|sources?\s*:|references\b|discussion$|results$|参考文献|注[:：]|来源[:：]|下页续|接下页|\(?continued(?: on (?:the )?next page)?\s*\)?\.?$)/i
const marker =
  /^(?:tab(?:le)?\.?|表)\s*(s?)\s*(\d{1,4})\s*[.:。—-]?\s*\(?\s*(?:cont(?:inued|['’]?d)?\.?|续(?:表)?|接上页)\s*\)?[.。:]?$/i
function continued(line: string) {
  const normalized = normalize(line)
  const m = marker.exec(normalized) ?? /^续表\s*(s?)\s*(\d{1,4})[.。:]?$/i.exec(normalized)
  if (m) return m[1]! + Number(m[2])
}

function lines(text: string) {
  return Array.from(text.matchAll(/[^\r\n]+/g), (m) => ({ text: m[0], start: m.index })).filter((line) =>
    line.text.trim(),
  )
}

// Keep the page's own spelling and whitespace, including repeated headings.
// Never concatenate pages into a synthetic quote or assume matching column counts.
function portion(text: string, start: number, after: number) {
  let end = after,
    grid = 0,
    short = 0,
    hasData = false
  let header: string | undefined
  const entries = lines(text.slice(after))
  for (const [i, line] of entries.entries()) {
    const value = line.text.trim()
    if (captionLabel(value) || continued(value) || stop.test(value)) break
    const cells = tableCells(line.text)
    if (cells.length >= 2) {
      if (!grid && cells.filter((s) => /\p{L}/u.test(s)).length >= 2 && !cells.some((s) => /^\s*[-+−<≥>≤]?\d/.test(s)))
        header ??= cells.map(key).join('\t')
      else hasData = true
      grid++
    } else {
      // A borderless or text-heavy table is sometimes extracted column by
      // column. Keep short cells, stopping before footnotes and prose.
      const fragments = entries.slice(i, i + 8).filter((l) => l.text.length < 38 && !l.text.includes('\t')).length >= 4
      const besideCode = [entries[i - 1], entries[i + 1]].some((e) => e && /^[A-Z]{1,4}$/.test(e.text))
      if (
        value.length > 115 ||
        (!fragments && (grid >= 2 || (!besideCode && value.length > 74 && /[.!?。]$/.test(value))))
      )
        break
      grid = 0
      if (value.length < 48) short++
    }
    end = after + line.start + line.text.length
  }
  return {
    text: text.slice(start, end),
    header,
    body: hasData || grid >= 2 || short >= 3,
    tail: text.slice(end).trim(),
  }
}

function nextPortion(text: string, table: VisualTarget, header?: string) {
  const top = lines(text.slice(0, 650))
  const labels = top.filter((l) => continued(l.text) === table.number)
  if (labels.length > 1) return
  for (const line of top.slice(0, 8)) {
    const label = continued(line.text)
    if (label) {
      if (label !== table.number) return
      const part = portion(text, line.start, line.start + line.text.length)
      if (part.body) return part
      return
    }
    if (captionLabel(line.text) || stop.test(line.text) || /^(?:table|表)\s*s?\s*\d/i.test(line.text.trim())) return
    const cells = tableCells(line.text)
    if (cells.length >= 2) {
      if (!header || cells.map(key).join('\t') !== header) return
      const part = portion(text, line.start, line.start)
      if (part.header === header && part.body) return part
      return
    }
    if (line.text.length > 100 || /[。.!?]$/.test(line.text)) return
  }
}

export function tableSegments(paper: Pick<StudyPaper, 'pages'>, table: VisualTarget): { page: number; text: string }[] {
  const first = paper.pages.findIndex((p) => p.page === table.page)
  const page = paper.pages[first]
  if (!page || table.kind !== 'table' || !table.caption) return []
  const start = page.text.indexOf(table.caption)
  if (start < 0 || start !== page.text.lastIndexOf(table.caption)) return []
  const before = page.text.lastIndexOf('\n', start - 1) + 1
  const label = captionLabel(page.text.slice(before, before + 700).split('\n', 1)[0]!)
  if (label?.kind !== 'table' || label.number !== table.number) return []
  let part = portion(page.text, start, start + table.caption.length)
  const result = [{ page: page.page, text: part.body ? part.text : table.caption }]
  let header = part.header
  for (let i = first + 1; i < paper.pages.length; i++) {
    const p = paper.pages[i]!
    if (p.page !== result.at(-1)!.page + 1) break
    // Header identity is evidence only if the previous grid ran to the
    // page break. A new paragraph or intervening object breaks the chain.
    if (captionLabel(part.tail) || continued(part.tail.split('\n', 1)[0]!)) break
    const next = nextPortion(
      p.text,
      table,
      !part.tail || /^\(?continued\s*\)?\.?$/i.test(part.tail) ? header : undefined,
    )
    if (!next) break
    result.push({ page: p.page, text: next.text })
    header = next.header ?? header
    part = next
  }
  return result
}

/** Return the original line, not a generated row number. In a split text
 * layer a species name may occupy a line of its own. Never pair it with
 * values by index; only the PDF coordinates can establish that relation. */
export function requestedTableRow(text: string, question: string): string | undefined {
  const query = normalize(question).replace(/(?:\btab(?:le)?\.?|表)\s*s?\s*\d+/g, ' ')
  const words = (s: string) => ' ' + s.replace(/[^\p{Script=Latin}\d_-]+/gu, ' ').trim() + ' '
  const tokens = words(query)
  const quoted = new Set(Array.from(query.matchAll(/["'“‘「`]([^"'”’」`]{2,120})["'”’」`]/g), (m) => m[1]!.trim()))
  let hit: string | undefined,
    grid = false
  for (const line of lines(text)) {
    if (captionLabel(line.text) || continued(line.text) || stop.test(line.text.trim())) continue
    const cells = tableCells(line.text)
    if (cells.length > 1 && !grid) {
      grid = true
      const end = line.start + line.text.length
      const next = lines(text.slice(end, end + 600))[0]
      if (next && !cells.some((s) => /\d/.test(s)) && tableCells(next.text).length === cells.length) continue
    }
    const matches = cells.slice(0, 2).some((cell) => {
      const name = normalize(cell)
      if (!/\p{L}/u.test(name) || name.length > 120 || name.length < 2) return false
      if (/\p{Script=Han}/u.test(name)) return query.includes(name)
      if (quoted.has(name)) return true
      const codes = name.match(/\b[a-z]{2,10}[-_]?\d{2,}\b/g)
      if (codes?.some((code) => tokens.includes(words(code)))) return true
      const pair = /^[\p{Script=Latin}-]{2,}\s+[\p{Script=Latin}-]{2,}(?![\p{Script=Latin}\d])/u.exec(name)?.[0]
      if (pair && tokens.includes(words(pair))) return true
      return (cells.length > 1 || /\d/.test(name)) && tokens.includes(words(name)) && words(name).length >= 4
    })
    if (matches) {
      if (hit !== undefined) return
      hit = line.text
    }
  }
  return hit
}

type Run = { text: string; rect: PdfRect }
type Band = { cells: Run[]; rect: PdfRect; text: string }
const height = (r: PdfRect) => r[3] - r[1]
const width = (r: PdfRect) => r[2] - r[0]
const center = (r: PdfRect) => (r[1] + r[3]) / 2
const union = (a: PdfRect, b: PdfRect): PdfRect => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
]
const bounds = (runs: Run[]) => runs.map((r) => r.rect).reduce(union)

// Never rely on PDF stream order. Publishers may write a column at a time,
// interleave two columns of prose, or store italic names as separate runs.
function bandRows(runs: Run[]) {
  const sorted = runs.filter((r) => r.text.trim() && height(r.rect) > 0).sort((a, b) => center(a.rect) - center(b.rect))
  const rows: Run[][] = []
  for (const run of sorted) {
    const last = rows.at(-1)
    if (!last || Math.abs(center(run.rect) - center(last[0]!.rect)) > height(last[0]!.rect) * 0.47) rows.push([run])
    else last.push(run)
  }
  return rows.map((row) => {
    const cells: Run[] = []
    for (const run of row.sort((a, b) => a.rect[0] - b.rect[0])) {
      const prev = cells.at(-1)
      const gap = prev ? run.rect[0] - prev.rect[2] : Infinity
      if (!prev || gap > height(run.rect) * 0.87) cells.push({ ...run })
      else {
        prev.text += (gap > height(run.rect) * 0.14 && !/^[,.;:)]/.test(run.text) ? ' ' : '') + run.text
        prev.rect = union(prev.rect, run.rect)
      }
    }
    return { cells, rect: bounds(cells), text: cells.map((c) => c.text).join('\t') }
  })
}

function bodyRows(rows: Band[], segment: string, prefix: string) {
  let top = 0
  if (prefix) {
    const label = key(prefix)
    const anchors = rows.filter((r) => {
      const value = key(r.text)
      return label === value || (value.length > 8 && label.startsWith(value))
    })
    if (anchors.length !== 1) return
    top = anchors[0]!.rect[3] - 0.002
  }
  const entries = lines(segment.slice(prefix.length))
  const fields = entries
    .flatMap((line) => [line.text, ...tableCells(line.text)])
    .map(key)
    .filter(Boolean)
  const stored = new Set(fields)
  const full = fields.join('|')
  // The same source field can be split into adjacent PDF runs. Compare
  // whole fields where possible. Use long fragments only inside this segment.
  const matches = (cell: Run) => {
    const s = key(cell.text)
    return stored.has(s) || (s.length >= 6 && full.includes(s))
  }
  const members: Run[] = []
  let aligned = 0
  for (const band of rows) {
    if (band.rect[1] < top) continue
    const last = members.at(-1)
    if (last && band.rect[1] - last.rect[3] > 0.055) break
    if (/^(?:notes?\s*[:.]|doi\s*:|https?:|注[:：])/i.test(band.text) || captionLabel(band.text)) break
    const cells = band.cells.filter(matches)
    if (cells.length >= 2) aligned++
    if (cells.length && (last || cells.length >= 2 || key(cells[0]!.text).length >= 4)) members.push(...cells)
  }
  if (members.length < 3 || (aligned < 2 && entries.filter((e) => tableCells(e.text).length >= 2).length < 2)) return
  const rect = bounds(members)
  if (rect[1] - top > (prefix ? 0.11 : 0.27) || width(rect) < 0.09 || height(rect) < 0.016) return
  return rect
}

function enclose(rect: PdfRect, paths: PdfRect[], native: boolean) {
  const box: PdfRect = [...rect]
  const bands: PdfRect[] = []
  for (const p of paths) {
    if (
      Math.abs(p[0] - rect[0]) > 0.04 ||
      Math.abs(p[2] - rect[2]) > 0.06 ||
      p[3] < rect[1] - 0.012 ||
      p[1] > rect[3] + 0.012
    )
      continue
    if (height(p) > 0.065) continue
    box[0] = Math.min(box[0], p[0])
    box[2] = Math.max(box[2], p[2])
    if (p[3] <= rect[1] && rect[1] - p[3] < 0.01) box[1] = Math.min(box[1], p[3])
    if (p[1] >= rect[3] && p[1] - rect[3] < 0.01) box[3] = Math.max(box[3], p[3])
    if (height(p) > 0.007 && p[1] >= rect[1] - 0.004 && p[3] <= rect[3] + 0.01) {
      bands.push(p)
      if (p[1] <= rect[3]) box[3] = Math.max(box[3], p[3])
    }
  }
  // PDF text transforms end at the baseline. Leave room for descenders only
  // when no lower rule or last-row background enclosed the last line.
  if (native && box[3] === rect[3]) box[3] = Math.min(1, box[3] + 0.0025)
  return { box, bands }
}

function rowArea(rows: Band[], row: string, box: PdfRect, bands: PdfRect[]) {
  const needle = key(tableCells(row).join(''))
  const candidates = rows.filter((r) => center(r.rect) >= box[1] && center(r.rect) <= box[3])
  const hits = candidates.filter((r) => {
    // A different number, sign or suffix is never a match. The stored line
    // may be just one field, or several adjacent fields in a split layer.
    const fields = r.cells.map((c) => key(c.text))
    const joined = fields.join('')
    const starts = new Set([0])
    let offset = 0
    for (const field of fields) starts.add((offset += field.length))
    for (const start of starts) if (starts.has(start + needle.length) && joined.startsWith(needle, start)) return true
    return false
  })
  if (!needle || hits.length !== 1) return
  const hit = hits[0]!
  const h = height(hit.rect)
  const y = center(hit.rect)
  let top = hit.rect[1] - h * 0.16,
    bottom = hit.rect[3] + h * 0.27
  // Alternating row shading gives the actual boundaries, including text
  // vertically centred beside a wrapped description. A header background
  // or the bounding rectangle of the whole grid is not a row.
  const shade = bands.find((p) => p[1] <= y && y <= p[3] && height(p) < h * 4.5)
  if (shade) {
    top = shade[1]
    bottom = shade[3]
  } else {
    // The matched field may be either the label or its indented, wrapped
    // suffix (e.g. a voucher ID). Do not extend into another populated row.
    const index = candidates.indexOf(hit)
    const previous = candidates[index - 1],
      next = candidates[index + 1]
    const wrapped = (a: Band, b: Band) =>
      b.cells.length * 2 <= a.cells.length &&
      b.rect[1] - a.rect[3] < h * 0.42 &&
      b.cells.every(
        (c) =>
          !/^[-−+]?\d/.test(c.text) &&
          a.cells.some((d) => {
            const indent = c.rect[0] - d.rect[0]
            return indent > 0.002 && indent < 0.015 && /\p{L}/u.test(d.text)
          }),
      )
    if (previous && wrapped(previous, hit)) top = previous.rect[1] - height(previous.rect) * 0.16
    if (next && wrapped(hit, next)) bottom = next.rect[3] + height(next.rect) * 0.27
  }
  const area: PdfRect = [box[0], Math.max(0, top), box[2], Math.min(1, bottom)]
  const inside = candidates
    .filter((b) => center(b.rect) >= area[1] && center(b.rect) <= area[3])
    .flatMap((b) => b.cells)
  if (!inside.length || inside.some((c) => c.rect[0] < area[0] - 0.01 || c.rect[2] > area[2] + 0.01)) return
  // Keep a multi-line cell together when producing the model evidence.
  const columns: Run[] = []
  for (const cell of inside) {
    const col = columns.find((c) => Math.abs(c.rect[0] - cell.rect[0]) <= 0.015)
    if (col) col.text += ' ' + cell.text
    else columns.push({ ...cell })
  }
  return {
    area,
    text: columns
      .sort((a, b) => a.rect[0] - b.rect[0])
      .map((c) => c.text)
      .join('\t'),
  }
}

export async function locateTableSegment(
  doc: PDFDocumentProxy,
  page: StudyPage,
  table: VisualTarget & { segment?: string },
  signal: AbortSignal,
  row?: string,
  ocr?: PdfOcrResult,
  onRowText?: (text: string) => void,
): Promise<PdfRect | undefined> {
  signal.throwIfAborted()
  if (
    table.kind !== 'table' ||
    !Number.isInteger(page.page) ||
    page.page < Math.max(1, table.page) ||
    page.page > doc.numPages
  )
    return
  const first = page.page === table.page
  const segment =
    table.segment ?? (first ? tableSegments({ pages: [page] }, table)[0]?.text : nextPortion(page.text, table)?.text)
  if (
    !segment ||
    segment.length > 100000 ||
    !page.text.includes(segment) ||
    (row && !lines(segment).some((l) => l.text === row))
  )
    return
  const start = lines(segment)[0]?.text
  if (!start || (first && !segment.startsWith(table.caption))) return
  const label = continued(start)
  if (!first && (label ? label !== table.number : !table.segment || tableCells(start).length < 2)) return
  const prefix = first ? table.caption : label ? start : ''
  const scan = ocr ?? (page.origin === 'ocr' ? page.ocr : undefined)
  let rows: Band[],
    paths: PdfRect[] = []
  if (scan) {
    rows = bandRows(scan.lines)
  } else {
    const proxy = await doc.getPage(page.page)
    signal.throwIfAborted()
    const { items } = await proxy.getTextContent()
    signal.throwIfAborted()
    if (items.length > 12000) return
    const [{ project }, { graphics }] = await Promise.all([
      import('./structure-layout.js'),
      import('./visual-region.js'),
    ])
    signal.throwIfAborted()
    rows = bandRows(
      project(
        items.filter((i) => 'str' in i),
        proxy.getViewport({ scale: 1 }),
      ),
    )
    try {
      paths = (await graphics(proxy, signal))?.paths ?? []
    } catch {
      // A malformed drawing stream may still have intact text coordinates.
    }
    signal.throwIfAborted()
  }
  const body = bodyRows(rows, segment, prefix)
  if (!body) return
  const { box, bands } = enclose(body, paths, !scan)
  if (!row) return box
  const found = rowArea(rows, row, box, bands)
  if (!found) return
  onRowText?.(found.text)
  return found.area
}
