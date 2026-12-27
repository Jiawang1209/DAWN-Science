import type { PdfTextItem } from '../../protocol/pdf-layout.js'
import type { PdfOcrResult } from '../../protocol/pdf-ocr.js'
import type { PdfRect } from '../../protocol/pdf-reading.js'
import { structureChapter, structureFormula, structureHeading } from './structure.js'
import type { StudyPage } from './types.js'

type Viewport = { width: number; height: number; transform: number[] }
type Run = { text: string; rect: PdfRect }
type Piece = Run & { kind: 'body' | 'heading' | 'formula' | 'table' | 'caption'; edge?: 'top' | 'bottom' }
export type ExtractedSheet = { page: number; columns: number; blocks: Piece[]; marginalNumbers: string[] }
const unit = (n: number) => Math.max(0, Math.min(1, n))
const union = (a: PdfRect, b: PdfRect): PdfRect => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
]
const width = (r: Run) => r.rect[2] - r.rect[0]
const height = (r: Run) => r.rect[3] - r.rect[1]
const byY = (a: Run, b: Run) => a.rect[1] - b.rect[1] || a.rect[0] - b.rect[0]
const byX = (a: Run, b: Run) => a.rect[0] - b.rect[0]
const caption = /^(?:table|fig(?:ure)?|[表图])\.?\s*[sS]?\d+/i
const number = /^(?:[<>≤≥≈=]?\s*[-−+]?\d|n\/a$|[–—-]$)/i
const lineNumber = /^(?:[-–—]\s*)?(?:page\s*)?\d{1,5}(?:\s*(?:of|\/)\s*\d+|\s*[-–—])?$/i

/** Work in the displayed page's normalized coordinate system. Using the
 * viewport also handles crop-box offsets and rotation in a PDF text layer. */
function project(items: readonly PdfTextItem[], v: Viewport) {
  const [a = 1, b = 0, c = 0, d = -1, e = 0, f = v.height] = v.transform
  const result: Run[] = []
  for (const item of items) {
    const text = item.str.trim()
    if (!text) continue
    const [xx = 1, xy = 0, yx = 0, yy = 1, x = 0, y = 0] = item.transform
    const norm = Math.hypot(xx, xy) || 1
    const dx = (item.width * xx) / norm,
      dy = (item.width * xy) / norm
    const px = a * x + c * y + e,
      py = b * x + d * y + f
    const ux = a * dx + c * dy,
      uy = b * dx + d * dy
    const vx = a * yx + c * yy,
      vy = b * yx + d * yy
    const rect: PdfRect = [
      unit((px + Math.min(0, ux) + Math.min(0, vx)) / v.width),
      unit((py + Math.min(0, uy) + Math.min(0, vy)) / v.height),
      unit((px + Math.max(0, ux) + Math.max(0, vx)) / v.width),
      unit((py + Math.max(0, uy) + Math.max(0, vy)) / v.height),
    ]
    if (rect[2] > rect[0] && rect[3] > rect[1]) result.push({ text, rect })
  }
  return result
}

/** Sweep baselines once. Retaining horizontal gaps until grids have been
 * considered keeps numeric table columns out of the prose ordering. */
function baselines(runs: Run[], body: number, em: number) {
  runs.sort((a, b) => a.rect[3] - b.rect[3] || byX(a, b))
  const rows: Run[][] = []
  let baseline = -1
  for (const run of runs) {
    if (run.rect[3] - baseline > body * 0.52) {
      rows.push([])
      baseline = run.rect[3]
    }
    rows.at(-1)!.push(run)
  }
  return rows.map((row) => {
    const segments: Run[] = []
    for (const run of row.sort(byX)) {
      const prev = segments.at(-1)
      if (!prev || run.rect[0] - prev.rect[2] > em * 1.05) {
        segments.push({ ...run })
        continue
      }
      const gap = run.rect[0] - prev.rect[2]
      const insert = gap > em * 0.13 && !(/[\p{Script=Han}]$/u.test(prev.text) && /^\p{Script=Han}/u.test(run.text))
      prev.text += (insert ? ' ' : '') + run.text
      prev.rect = union(prev.rect, run.rect)
    }
    return segments
  })
}
const compact = (row: Run[]) =>
  row.length >= 2 && row.length <= 48 && row.every((r) => r.text.length <= 48 && !/[。！？]$/.test(r.text))
function aligned(a: Run, b: Run) {
  return (
    Math.min(
      Math.abs(a.rect[0] - b.rect[0]),
      Math.abs(a.rect[2] - b.rect[2]),
      Math.abs((a.rect[0] + a.rect[2] - b.rect[0] - b.rect[2]) / 2),
    ) < 0.032
  )
}

// Missing cells are left blank. Never shift the cells to their right into
// the gap. Ambiguous alignment ends the candidate instead of filling a value.
function rowValues(row: Run[], base: Run[]) {
  if (row.length > base.length || row.length < base.length - 1) return
  const values: string[] = []
  let at = 0
  for (const column of base) {
    const cell = row[at]
    if (!cell || !aligned(cell, column)) values.push('')
    else {
      values.push(cell.text)
      at++
    }
  }
  return at === row.length ? values : undefined
}

function separateLineNumbers(rows: Run[][]) {
  const removed: string[] = []
  let chain: Run[][] = []
  const flush = () => {
    if (chain.length >= 5) for (const row of chain) removed.push(row.shift()!.text)
    chain = []
  }
  for (const row of rows) {
    const first = row[0]!,
      prior = chain.at(-1)?.[0]
    if (
      row.length < 2 ||
      first.rect[2] > 0.105 ||
      !/^\d{1,5}$/.test(first.text) ||
      !row.slice(1).some((run) => run.text.length >= 12 && /\p{L}/u.test(run.text))
    ) {
      flush()
      continue
    }
    if (prior && (Number(first.text) !== Number(prior.text) + 1 || !aligned(prior, first))) flush()
    chain.push(row)
  }
  flush()
  return removed
}

function assemble(rows: Run[][], body: number) {
  const lines: Piece[] = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!
    if (compact(row)) {
      let end = i + 1
      const values = [row.map((cell) => cell.text)]
      while (
        end < rows.length &&
        compact(rows[end]!) &&
        rows[end]![0]!.rect[1] - rows[end - 1]![0]!.rect[3] < body * 1.65
      ) {
        const next = rowValues(rows[end]!, row)
        if (!next) break
        values.push(next)
        end++
      }
      const grid = rows.slice(i, end)
      const observed = grid.filter((r) => r.some((cell) => number.test(cell.text))).length
      const labelled = /^(?:table|表)\.?\s*[sS]?\d+/i.test(lines.at(-1)?.text ?? '')
      if (
        grid.length >= 2 &&
        ((labelled && (observed || row.length > 2)) || (grid.length >= 3 && observed >= Math.ceil(grid.length / 2)))
      ) {
        const rect = grid.reduce((area, r) => r.reduce((box, cell) => union(box, cell.rect), area), row[0]!.rect)
        lines.push({ text: values.map((r) => r.join('\t')).join('\n'), kind: 'table', rect })
        i = end - 1
        continue
      }
      // A non-numeric group of aligned prose lines should not be resampled
      // quadratically. Process the whole run in one pass below.
      if (grid.length > 1) {
        for (const group of grid) append(group)
        i = end - 1
        continue
      }
    }
    append(row)
  }
  function append(row: Run[]) {
    for (const run of row) {
      const text = run.text
      const kind = caption.test(text)
        ? 'caption'
        : structureFormula(text)
          ? 'formula'
          : structureHeading(text) || (text.length < 145 && height(run) >= body * 1.23)
            ? 'heading'
            : 'body'
      const edge = run.rect[3] < 0.093 ? 'top' : run.rect[1] > 0.91 ? 'bottom' : undefined
      lines.push({
        ...run,
        kind,
        ...(edge && text.length <= 140 && !structureChapter(text) && kind !== 'formula' ? { edge } : {}),
      })
    }
  }
  return lines.sort(byY)
}

function ordered(lines: Piece[]) {
  const groups: { x: number; items: Piece[] }[] = []
  for (const line of lines) {
    if (line.kind !== 'body' || line.edge || line.text.length < 6 || width(line) > 0.61) continue
    let group = groups.find((group) => Math.abs(group.x - line.rect[0]) < 0.043)
    if (!group) {
      group = { x: line.rect[0], items: [] }
      groups.push(group)
    }
    group.items.push(line)
  }
  let anchors: typeof groups = []
  for (const group of groups.sort((a, b) => b.items.length - a.items.length)) {
    if (group.items.length < 2) break
    const candidate = [...anchors, group].sort((a, b) => a.x - b.x)
    if (
      candidate.every((g, i) => {
        if (i === 0) return true
        const left = candidate[i - 1]!
        return (
          g.x - left.x > 0.19 &&
          left.items.filter((item) => item.rect[2] < g.x + 0.003).length >= left.items.length * 0.7 &&
          left.items[0]!.rect[1] < g.items.at(-1)!.rect[3] &&
          g.items[0]!.rect[1] < left.items.at(-1)!.rect[3]
        )
      })
    )
      anchors = candidate
    if (anchors.length === 3) break
  }
  if (anchors.length < 2) return { columns: 1, lines }
  const col = (line: Run) =>
    Math.max(
      0,
      anchors.findLastIndex((g) => line.rect[0] >= g.x - 0.04),
    )
  const result: Piece[] = []
  const band: Piece[] = []
  const flush = () => {
    band.sort((a, b) => col(a) - col(b) || byY(a, b))
    for (const line of band) result.push(line)
    band.length = 0
  }
  const spans = (line: Run) =>
    anchors.some((group, i) => i > 0 && line.rect[0] < group.x - 0.04 && line.rect[2] > group.x + 0.04)
  for (const [i, line] of lines.entries()) {
    const next = lines[i + 1]
    // A short caption belongs below both prose columns when its grid spans the page.
    if (line.edge || spans(line) || (line.kind === 'caption' && next?.kind === 'table' && spans(next))) {
      flush()
      result.push(line)
    } else band.push(line)
  }
  flush()
  return { columns: anchors.length, lines: result }
}

function sheet(page: number, runs: Run[], aspect: number): ExtractedSheet {
  const sizes = runs.map(height).sort((a, b) => a - b)
  const body = Math.min(0.07, Math.max(0.002, sizes[Math.floor(sizes.length * 0.5)] ?? 0.013))
  const em = body * aspect
  const rows = baselines(runs, body, em)
  const marginalNumbers = page > 0 ? separateLineNumbers(rows) : []
  const result = ordered(assemble(rows, body))
  const blocks: Piece[] = []
  for (const line of result.lines) {
    const prev = blocks.at(-1)
    const gap = prev ? line.rect[1] - prev.rect[3] : 0
    if (
      prev &&
      line.kind === 'body' &&
      prev.kind === 'body' &&
      !line.edge &&
      !prev.edge &&
      gap >= -body * 0.42 &&
      gap < body * 0.77 &&
      Math.abs(prev.rect[0] - line.rect[0]) < em * 2.35 &&
      line.rect[0] - prev.rect[0] < em * 0.85
    ) {
      prev.text += '\n' + line.text
      prev.rect = union(prev.rect, line.rect)
    } else blocks.push(line)
  }
  return { page, columns: result.columns, blocks, marginalNumbers }
}

export function extractStudySheet(page: number, items: readonly PdfTextItem[], viewport: Viewport) {
  return sheet(page, project(items, viewport), viewport.height / viewport.width)
}
const signature = (block: Piece) =>
  block.edge + ':' + block.text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ')

/** Only small marginal lines that repeat on distinct pages are suppressed.
 * Keep them separately, including printed folios, for manual inspection. */
export function assembleStudyPages(sheets: ExtractedSheet[]): StudyPage[] {
  const frequency = new Map<string, number>()
  for (const { blocks } of sheets) {
    const seen = new Set(blocks.filter((b) => b.edge).map(signature))
    for (const key of seen) frequency.set(key, (frequency.get(key) ?? 0) + 1)
  }
  const threshold = Math.max(3, Math.ceil(sheets.length * 0.22))
  return sheets.map(({ blocks, columns, page, marginalNumbers }) => {
    const layout: NonNullable<StudyPage['layout']> = { columns, headings: [], running: [], regions: [] }
    if (marginalNumbers.length) layout.lineNumbers = marginalNumbers
    let text = '',
      heading = ''
    for (const block of blocks) {
      if (block.edge && (lineNumber.test(block.text) || (frequency.get(signature(block)) ?? 0) >= threshold)) {
        layout.running.push(block.text)
        continue
      }
      if (text) text += '\n\n'
      if (block.kind === 'heading') {
        layout.headings.push(block.text)
        if (!heading || (!structureChapter(heading) && structureChapter(block.text))) heading = block.text
      }
      if ((block.kind === 'table' || block.kind === 'formula') && layout.regions.length < 500)
        layout.regions.push({ start: text.length, rect: block.rect })
      text += block.text
    }
    return { page, text, origin: 'native', layout, ...(heading ? { heading } : {}) }
  })
}

const ocrCache = new WeakMap<PdfOcrResult, string>()
export function structuredOcrText(result: PdfOcrResult) {
  const previous = ocrCache.get(result)
  if (previous !== undefined) return previous
  const runs = result.lines.filter((r) => r.text.trim()).map((r) => ({ text: r.text.trim(), rect: r.rect }))
  // No cross-page suppression of OCR results. The user must see all lines.
  const value = sheet(0, runs, 1.32)
    .blocks.map((b) => b.text)
    .join('\n\n')
  ocrCache.set(result, value)
  return value
}
