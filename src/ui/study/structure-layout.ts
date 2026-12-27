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

const scripts = ['0123456789−-+i=n()', '⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁻⁺ⁱ⁼ⁿ⁽⁾', '₀₁₂₃₄₅₆₇₈₉₋₋₊ᵢ₌ₙ₍₎']
// A real sub/superscript has a smaller em and a displaced baseline
// immediately following a base character. Do not invent powers from digits.
function scriptsOnBaseline(runs: Run[], em: number) {
  let base: Run | undefined
  let prior: Run | undefined
  for (const run of runs) {
    const dx = prior ? run.rect[0] - prior.rect[2] : Infinity
    if (
      base &&
      prior &&
      dx >= -0.12 * em &&
      dx < em * 0.2 &&
      height(run) / height(base) < 0.86 &&
      height(run) / height(base) >= 0.42 &&
      !/^[()]+$/.test(base.text) &&
      /^[0-9−+i=n()\-]{1,5}$/.test(run.text)
    ) {
      const shift = (base.rect[3] - run.rect[3]) / height(base)
      if (Math.abs(shift) > 0.1 && Math.abs(shift) < 0.66) {
        const chars = scripts[shift > 0 ? 1 : 2]!
        run.text = Array.from(run.text, (c) => chars[scripts[0]!.indexOf(c)] ?? c).join('')
        // Snap the bottom to the line for the sweep. The PDF and its glyphs
        // remain untouched. Region lookup uses the union with the base.
        run.rect = [run.rect[0], base.rect[1], run.rect[2], base.rect[3]]
        prior = run
        continue
      }
    }
    base = prior = run
  }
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
      const threshold =
        prev && height(run) < body * 0.85 && height(prev) < body * 0.85 && prev.text.length < 30 && run.text.length < 30
          ? 0.69
          : 1.05
      if (!prev || run.rect[0] - prev.rect[2] > em * threshold) {
        segments.push({ ...run })
        continue
      }
      const gap = run.rect[0] - prev.rect[2]
      const insert =
        (gap > em * 0.13 || (gap > -0.35 * em && /[:⁰¹²³⁴⁵⁶⁷⁸⁹]$/.test(prev.text) && /^[A-Za-z]/.test(run.text))) &&
        !(/[\p{Script=Han}]$/u.test(prev.text) && /^\p{Script=Han}/u.test(run.text))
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

// A dense table in one column can share its baselines with independent
// prose in the other. Isolate those rows before fitting any grid.
function splitColumnTables(rows: Run[][], body: number) {
  if (rows.length > 5000) return rows
  const split = 0.5
  const inCell = (r: Run) => r.text.length <= 42 && width(r) < 0.21
  const sides = rows.map((row) => {
    if (row.some((r) => r.rect[0] < split - 0.02 && r.rect[2] > split + 0.018)) return
    return [row.filter((r) => r.rect[0] < split - 0.02), row.filter((r) => r.rect[0] >= split - 0.02)]
  })
  const consumed = new Set<Run>()
  const tables: Run[][] = []
  for (const i of [0, 1]) {
    let band: Run[][] = []
    const flush = () => {
      if (
        band.length >= 3 &&
        band.some((row) => row.length >= 3) &&
        band.filter((row) => row.some((r) => number.test(r.text))).length >= 2
      ) {
        // Require simultaneous long prose outside the grid. Full-width
        // tables must not get split at the centre of the page.
        const top = band[0]![0]!.rect[1],
          bottom = band.at(-1)![0]!.rect[3]
        if (sides.some((s) => s?.[1 - i]?.some((r) => r.text.length >= 42 && r.rect[1] < bottom && r.rect[3] > top))) {
          for (const group of band) {
            tables.push(group)
            for (const r of group) consumed.add(r)
          }
        }
      }
      band = []
    }
    for (const side of sides) {
      if (!side) {
        flush()
        continue
      }
      const row = side[i]!
      if (!row.length) continue
      if (band.length && row[0]!.rect[1] - band.at(-1)![0]!.rect[3] > body * 1.65) flush()
      if (!compact(row) || !row.every(inCell)) {
        flush()
        continue
      }
      band.push(row)
    }
    flush()
  }
  if (!tables.length) return rows
  const kept = rows.map((row) => row.filter((r) => !consumed.has(r))).filter((row) => row.length)
  return [...kept, ...tables]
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
        let rect = grid.reduce((area, r) => r.reduce((box, cell) => union(box, cell.rect), area), row[0]!.rect)
        // A printed two-tier heading frequently has fewer cells than the
        // numeric rows below it. Attach labels by position; leave subordinate
        // blank cells empty rather than copying a merged value into them.
        if (row.filter((r) => number.test(r.text)).length >= 2 && row.length >= 3) {
          const labels = row.map(() => '')
          const used = new Set<Piece>()
          let boundary = rect[1]
          for (let level = 0; level < 3; level++) {
            const nearby = lines
              .slice(-40)
              .filter(
                (p) =>
                  !used.has(p) &&
                  p.kind !== 'table' &&
                  p.kind !== 'caption' &&
                  p.rect[0] >= rect[0] - 0.03 &&
                  p.rect[2] <= rect[2] + 0.04 &&
                  p.rect[3] <= boundary + body * 0.25 &&
                  p.rect[3] >= boundary - body * 1.5,
              )
            if (!nearby.length) break
            const baseY = Math.max(...nearby.map((p) => p.rect[3]))
            const tier = nearby.filter((p) => baseY - p.rect[3] < body * 0.52)
            if (
              tier.length < 2 ||
              tier.some((p) => number.test(p.text) || p.text.length > 35 || /[\n.;。；]$/.test(p.text))
            )
              break
            const mapped = tier.map((p) => {
              let best = -1,
                d = 0.033
              row.forEach((cell, idx) => {
                const delta = Math.min(
                  Math.abs(cell.rect[0] - p.rect[0]),
                  Math.abs(cell.rect[0] + cell.rect[2] - p.rect[0] - p.rect[2]) / 2,
                )
                if (delta < d) {
                  d = delta
                  best = idx
                }
              })
              return best
            })
            if (mapped.includes(-1) || new Set(mapped).size !== mapped.length) break
            for (const [j, piece] of tier.entries()) {
              const target = mapped[j]!
              labels[target] = (piece.text + ' ' + labels[target]).trim()
              used.add(piece)
              boundary = Math.min(boundary, piece.rect[1])
              rect = union(rect, piece.rect)
            }
          }
          if (used.size) {
            for (let k = lines.length - 1; k >= Math.max(0, lines.length - 45); k--)
              if (used.has(lines[k]!)) lines.splice(k, 1)
            values.unshift(labels)
          }
        }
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
      const edge = run.rect[3] < 0.072 ? 'top' : run.rect[1] > 0.935 ? 'bottom' : undefined
      lines.push({
        ...run,
        kind,
        ...(edge && text.length <= 140 && !structureChapter(text) && kind !== 'formula' ? { edge } : {}),
      })
    }
  }
  return lines.sort(byY)
}

// A displayed fraction is often dozens of tiny runs. Associate a nearby
// equation tag with the whole region and retain separate visual rows. There
// is no implied division or symbolic reconstruction of an absent rule.
function groupEquations(lines: Piece[], body: number) {
  const tag = /^[（(]\s*\d{1,3}[a-z]?\s*[)）]$/i
  const marks = lines.filter((p) => p.rect[0] > 0.35 && tag.test(p.text))
  if (!marks.length || marks.length > 80 || lines.length > 5000) return lines
  const grouped = new Set<Piece>()
  const equations: Piece[] = []
  for (const [i, mark] of marks.entries()) {
    const y = mark.rect[3]
    const minX = mark.rect[0] > 0.72 ? 0.5 : 0
    const maxX = mark.rect[2]
    const inColumn = (p: Piece) => p.rect[0] >= minX && p.rect[2] <= maxX + 0.003
    const main = lines
      .filter(
        (p) =>
          inColumn(p) &&
          Math.abs(p.rect[3] - y) < body * 0.76 &&
          p.text.length <= 70 &&
          structureFormula(p.text) &&
          p.text.includes('='),
      )
      .sort((a, b) => Math.abs(a.rect[3] - y) - Math.abs(b.rect[3] - y))[0]
    if (!main) continue
    let top = y - 3.7 * body,
      bottom = y + 3.5 * body
    const prior = marks[i - 1],
      next = marks[i + 1]
    if (prior && inColumn(prior)) top = Math.max(top, (prior.rect[3] + y) / 2)
    if (next && inColumn(next)) bottom = Math.min(bottom, (next.rect[3] + y) / 2)
    const group = lines.filter(
      (p) =>
        !grouped.has(p) &&
        inColumn(p) &&
        p.rect[3] >= top &&
        p.rect[3] < bottom &&
        p.kind !== 'table' &&
        p.kind !== 'caption' &&
        (p === main || p === mark || (p.text.length <= 26 && !/[a-z]{4,}/i.test(p.text) && !tag.test(p.text))),
    )
    if (!group.includes(main) || !group.includes(mark)) continue
    const region = group.reduce((box, p) => union(box, p.rect), main.rect)
    const cluster: Piece[][] = []
    for (const piece of group.filter((p) => p !== mark).sort((a, b) => a.rect[3] - b.rect[3])) {
      const row = cluster.at(-1)
      if (!row || piece.rect[3] - row[0]!.rect[3] > body * 0.42) cluster.push([piece])
      else row.push(piece)
    }
    const text =
      cluster
        .map((row) =>
          row
            .sort(byX)
            .map((p) => p.text)
            .join(' '),
        )
        .join('\u2028') +
      ' ' +
      mark.text
    if (text.length > 600 || !structureFormula(text)) continue
    for (const p of group) grouped.add(p)
    equations.push({ kind: 'formula', text, rect: region })
  }
  return [...lines.filter((p) => !grouped.has(p)), ...equations].sort(byY)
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
  if (page > 0) scriptsOnBaseline(runs, em)
  const rows = baselines(runs, body, em)
  const marginalNumbers = page > 0 ? separateLineNumbers(rows) : []
  const result = ordered(groupEquations(assemble(splitColumnTables(rows, body), body), body))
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
