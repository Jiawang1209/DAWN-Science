import type { PDFPageProxy } from 'pdfjs-dist'
import type { PdfTextItem } from '../../protocol/pdf-layout.js'

// Some older publisher fonts declare a Latin encoding for mathematical
// glyphs. Require an exact embedded family, token and advance width. A digit
// in an ordinary font, even inside a confidence interval, is never rewritten.
const glyphs: Record<string, Record<string, [string, ...number[]]>> = {
  AdvP7DA6: { '2': ['−', 833, 937], '9': ['′', 333], ',': ['<', 833], '.': ['>', 833] },
  AdvP7DB7: { ',': ['~', 833] },
  AdvP44E6F4: { u: ['°', 385] },
  AdvPi1: { '6': ['×', 1000], '+': ['±', 1000] },
  AdvP4C4E51: { ':': ['.', 270], '=': ['/', 500] },
  AdvP3D3256: { '6': ['±', 833] },
  AdvT377: { ß: ['©', 822] },
  AdvP40798: { '~': ['=', 1000], '~{': ['=−', 2000], '|': ['×', 1000], '{': ['−', 1000], z: ['+', 1000] },
  AdvP4C4E74: { ð: ['(', 385], Þ: [')', 385] },
  AdvP4C4E46: { X: ['∑', 1437], P: ['∑', 1052] },
}
const possible = new Set(Object.values(glyphs).flatMap((map) => Object.keys(map)))
export function glyphText(run: PdfTextItem, font: string) {
  const text = run.str.trim()
  const family = font.replace(/^[A-Z]{6}\+/, '')
  if (!Object.hasOwn(glyphs, family)) return run.str
  const entry = glyphs[family]![text]
  if (!entry || !run.height || !Array.isArray(entry)) return run.str
  const [char, ...widths] = entry
  const width = (1000 * run.width) / run.height
  return widths.some((n) => Math.abs(n - width) < 1.5) ? run.str.replace(text, char) : run.str
}

export async function decodeStudyGlyphs(page: PDFPageProxy, items: readonly PdfTextItem[], fonts: Map<string, string>) {
  const wanted = new Set<string>()
  for (const item of items) {
    if (!item.fontName || fonts.has(item.fontName) || !possible.has(item.str.trim()) || !item.height) continue
    const width = Math.round((item.width * 1000) / item.height)
    if ([833, 937, 333, 385, 1000, 822, 2000, 1052, 1437, 270, 500].includes(width)) wanted.add(item.fontName)
  }
  if (wanted.size) {
    // PDF.js populates font names only while building the operator list.
    // Resolve each suspicious font once per import, without rendering bitmaps.
    try {
      if ([...wanted].some((name) => !page.commonObjs.has(name))) await page.getOperatorList()
      for (const name of wanted) {
        const font = page.commonObjs.has(name) ? (page.commonObjs.get(name) as { name?: unknown }) : undefined
        fonts.set(name, typeof font?.name === 'string' ? font.name : '')
      }
    } catch {
      /* A damaged drawing must not discard a usable text layer. */
    }
  }
  return items.map((item) => {
    const name = item.fontName && fonts.get(item.fontName)
    if (!name) return item
    const str = glyphText(item, name)
    return str === item.str ? item : { ...item, str }
  })
}

// Correct the selectable layer with the exact same font checks as the
// parser. The original page raster and normal file preview stay untouched.
export async function studyTextLayer(page: PDFPageProxy) {
  const content = await page.getTextContent()
  const runs = content.items.filter((item) => 'str' in item)
  if (!runs.some(item => possible.has(item.str.trim()))) return content
  const decoded = await decodeStudyGlyphs(page, runs, new Map())
  let i = 0
  for (const item of content.items) {
    if ('str' in item) item.str = decoded[i++]!.str
  }
  return content
}
