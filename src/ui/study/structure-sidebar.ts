import type { ExtractedSheet } from './structure-layout.js'
type Piece = ExtractedSheet['blocks'][number]
type FrontPage = { blocks: Piece[]; intro?: string }
const compact = (s: string) =>
  s
    .replace(/(?<=\p{Ll})-\s*\n\s*(?=\p{Ll})/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
const starts = (p: Piece) => p.rect[0]
const height = (p: Piece) => p.rect[3] - p.rect[1]
const titleHeight = (p: Piece) => height(p) / p.text.split('\n').length

/** Detect editorial rails by text AND geometry. A small left column may
 * contain the editor and correspondence, interleaved with an unlabelled
 * abstract in the right column. Keep the rail, but outside the prose. */
function cover(sheet: ExtractedSheet, next?: ExtractedSheet): FrontPage | undefined {
  if (sheet.page !== 1 || sheet.blocks.length > 900) return
  const title = sheet.blocks
    .filter(
      (b) =>
        b.kind === 'heading' &&
        b.rect[1] < 0.4 &&
        starts(b) > 0.26 &&
        starts(b) < 0.47 &&
        titleHeight(b) > 0.017 &&
        b.text.length >= 10,
    )
    .sort((a, b) => titleHeight(b) - titleHeight(a))[0]
  if (!title) return
  const boundary = starts(title) - 0.018
  const rail = sheet.blocks.filter((b) => b.rect[2] < boundary)
  if (
    !rail.some((b) =>
      /\b(?:edited by|reviewed by|corresponding author|academic editor|citation\s*:|submitted \d)/i.test(b.text),
    )
  )
    return
  const editorial = new Set(rail)
  const main = sheet.blocks.filter((b) => !editorial.has(b))
  const blocks = [...rail, ...main]
  if (main.some((b) => /^abstract\b/im.test(b.text))) return { blocks }
  if (!rail.some((b) => /edited by|reviewed by/i.test(b.text))) return { blocks }
  // Only accept a summary with an explicit end marker and a clearly
  // separated, multi-line paragraph below affiliations. Exclude page furniture.
  const keyword = main.findIndex((b) => /^key\s*words\b/i.test(b.text))
  const nextKey = next?.blocks.findIndex((b) => /^key\s*words\b/i.test(b.text)) ?? -1
  if (keyword < 0 && (nextKey < 0 || nextKey > 8)) return { blocks }
  const end = keyword >= 0 ? keyword : main.findIndex((b) => b.rect[1] > 0.926)
  if (end < 0) return { blocks }
  let start = -1
  for (let i = main.indexOf(title) + 1; i < end - 3; i++) {
    const b = main[i]!,
      prev = main[i - 1]!
    if (
      b.rect[1] < 0.26 ||
      b.rect[1] > 0.64 ||
      b.rect[1] - prev.rect[3] < 0.012 ||
      b.text.length < 45 ||
      b.text.includes('@')
    )
      continue
    if (
      b.rect[2] - starts(b) < 0.4 ||
      titleHeight(b) >= 0.72 * titleHeight(title) ||
      titleHeight(b) < 1.13 * titleHeight(prev)
    )
      continue
    if (/^(?:[0-9¹²³⁴]|department|university|institute|school|laboratory|faculty)/i.test(b.text)) continue
    start = i
    break
  }
  if (start < 0) return { blocks }
  const body = main.slice(start, end)
  if (body.some((b) => b.kind === 'table' || b.kind === 'formula' || b.kind === 'caption')) return { blocks }
  // Isotope masses and small raised glyphs can be returned just before
  // their baseline. Within a single physical line use left-to-right order.
  const lines: Piece[][] = []
  for (const b of body) {
    const line = lines.at(-1)
    if (line && Math.abs(line[0]!.rect[1] - b.rect[1]) < 0.005) line.push(b)
    else lines.push([b])
  }
  const text = lines
    .map((line) =>
      line
        .sort((a, b) => starts(a) - starts(b))
        .map((b) => b.text)
        .join(' ')
        .replace(/(\d+)\s+([CN])\b/g, '$1$2'),
    )
    .join('\n')
  const continuation =
    keyword < 0
      ? next!.blocks
          .slice(0, nextKey)
          .filter((b) => b.rect[1] > 0.065 && b.text.length > 55)
          .map((b) => b.text)
          .join('\n')
      : ''
  const intro = compact(text + '\n' + continuation)
  if (intro.length < 250 || intro.length > 7300 || !/[.?!。]$/.test(intro)) return { blocks }
  const paragraph: Piece = {
    kind: 'body',
    text,
    rect: [
      Math.min(...body.map(starts)),
      body[0]!.rect[1],
      Math.max(...body.map((b) => b.rect[2])),
      body.at(-1)!.rect[3],
    ],
  }
  return { blocks: [...rail, ...main.slice(0, start), paragraph, ...main.slice(end)], intro }
}
export function orderFront(sheets: ExtractedSheet[]) {
  const first = sheets[0]
  const result = first && cover(first, sheets[1])
  if (!first || !result) return { sheets, summary: '' }
  return { sheets: [{ ...first, blocks: result.blocks }, ...sheets.slice(1)], summary: result.intro || '' }
}
