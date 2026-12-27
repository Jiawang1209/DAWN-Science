import type { Material } from './model.js'
import { studySentences } from './structure.js'

// Each label is backed by an exact substring, not by a page number or a quote
// supplied by the model. Keep layout line breaks for PDF.js and OCR alignment.
const maxPassage = 420

// Some PDF producers put a paragraph break in the middle of a line of
// prose. A lowercase continuation belongs with its preceding clause. Keep
// tabular rows separate so a citation never implies neighbouring rows.
function* sourceBlocks(text: string) {
  let start = 0
  for (const m of text.matchAll(/\r?\n[ \t]*\r?\n+/g)) {
    const next = m.index + m[0].length
    const preceding = text.slice(start, m.index)
    if (
      preceding.length >= 14 &&
      !preceding.includes('\t') &&
      /[\p{L}\d,;–-]$/u.test(preceding) &&
      /^\p{Ll}/u.test(text.slice(next, next + 2))
    )
      continue
    yield preceding
    start = next
  }
  yield text.slice(start)
}

function* pieces(block: string) {
  if (!block.includes('\t')) {
    yield* studySentences(block)
    return
  }
  for (const row of block.split(/\r?\n(?!\t)/)) {
    if (row.trim()) yield row.trim()
  }
}

export function citationPassages(text: string) {
  const parts: string[] = []
  for (const paragraph of sourceBlocks(text)) {
    for (const sentence of pieces(paragraph)) {
      let rest = sentence
      while (rest.length > maxPassage) {
        const head = rest.slice(0, maxPassage)
        // Prefer a clause or table row, then a space. Avoid dividing a number
        // where the only whitespace is at the start of a very long fragment.
        let at = Math.max(head.lastIndexOf('; '), head.lastIndexOf('；'), head.lastIndexOf('\n'))
        if (at < 160) at = Math.max(head.lastIndexOf(' '), head.lastIndexOf('，'))
        if (at < 100) at = /[\uD800-\uDBFF]$/.test(head) ? head.length - 1 : head.length
        else at++
        parts.push(rest.slice(0, at).trim())
        rest = rest.slice(at).trim()
      }
      if (rest) parts.push(rest)
    }
  }
  // A detached equation glyph, heading, or list number has little identifying
  // information. Join it to adjacent text, without reordering or inventing text.
  const ranges: { start: number; end: number }[] = []
  let cursor = 0
  for (const part of parts) {
    const start = text.indexOf(part, cursor)
    if (start < 0) continue
    cursor = start + part.length
    const previous = ranges.at(-1)
    // A detached formula or section heading must not become part of the
    // subsequent explanatory sentence.
    if (
      previous &&
      ((previous.end - previous.start < 22 && part.length < 40) || part.length < 14) &&
      !part.includes('\t') &&
      cursor - previous.start <= maxPassage &&
      !/[.!?。！？]$/.test(text.slice(previous.end - 1, previous.end))
    ) {
      previous.end = cursor
    } else ranges.push({ start, end: cursor })
  }
  return ranges.map(({ start, end }) => text.slice(start, end))
}

export function labelDiscussionSources(pages: Material[], anchors: Material[] = []) {
  const used: Material[] = [...anchors]
  const blocks: string[] = anchors.map(
    (s) => s.title.slice(0, 200) + ' · PDF p.' + s.page + '\n[' + s.label + '] ' + s.text,
  )
  for (const page of pages) {
    const passages = citationPassages(page.text)
    if (!passages.length) continue
    blocks.push(page.title.slice(0, 200) + ' · ' + (page.page ? 'PDF p.' + page.page : 'abstract only'))
    for (const text of passages) {
      // A requested caption already has one label covering all its lines.
      if (anchors.some((s) => s.id === page.id && s.page === page.page && s.text.includes(text))) continue
      const label = 'S' + (used.length + 1)
      used.push({ ...page, label, text, passage: true })
      blocks.push('[' + label + '] ' + text)
    }
  }
  return { text: blocks.join('\n'), used }
}

// Old discussions stored entire page snippets. Avoid painting unrelated
// paragraphs. An explicit short selection can still be matched verbatim.
export function citationQuote(source: Material) {
  return source.passage || source.text.length <= maxPassage ? source.text : ''
}
