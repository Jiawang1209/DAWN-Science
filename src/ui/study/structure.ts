import { isPdfFormula } from '../../protocol/pdf-formula.js'
import type { StudyPage, StudyPaper } from './types.js'

export type StudyChapter = 'abstract' | 'intro' | 'methods' | 'results' | 'discussion' | 'references' | 'other'
export type StudyUnit = 'sentence' | 'paragraph' | 'heading' | 'formula' | 'table'
export interface StudyHit {
  paperId: string
  page: number
  chapter: StudyChapter
  heading: string
  text: string
  unit: StudyUnit
  origin: StudyPage['origin']
  rect?: [number, number, number, number]
}
export interface StudySearch {
  chapter?: StudyChapter
  unit?: StudyUnit
  limit?: number
  accept?: (text: string) => boolean
  page?: number
}

const sections: [StudyChapter, RegExp][] = [
  ['abstract', /^(abstract|summary|摘\s*要|概述)$/i],
  ['intro', /^(introduction|background|background and objectives|related work|引\s*言|前言|研究背景|绪论)$/i],
  [
    'methods',
    /^(?:(?:materials?|data) (?:and|&) methods?|methods?(?: and materials)?|methodology|(?:study|experimental|research) (?:design|area|methods?|site)|statistical analys[ie]s|data (?:collection|analysis)|(?:研究|试验|实验)?方法|(?:材料|研究区(?:域)?|数据)(?:与|和|及)(?:研究)?方法|研究区(?:域)?(?:概况)?|研究设计|数据(?:来源|分析)|统计(?:方法|分析))$/i,
  ],
  [
    'results',
    /^(results?(?: (?:and|&) discussion)?|findings|experimental results|(?:研究|实验)?结果(?:(?:与|和|及)(?:分析|讨论))?)$/i,
  ],
  [
    'discussion',
    /^(discussion(?: and conclusions?)?|conclusions?(?: and outlook)?|limitations?|讨论|结论(?:与展望)?|小结|局限性)$/i,
  ],
  ['references', /^(references(?: cited)?|bibliography|literature cited|参考文献|引用文献)$/i],
  [
    'other',
    /^(acknowledg[e]?ments?|appendix(?: [a-z])?|supplementary (?:materials?|information)|author contributions|funding|附录|致谢|补充材料)$/i,
  ],
]
const prefix =
  /^(?:\d{1,2}(?:\.\d{1,2}){0,3}\.?[、\s]+|[一二三四五六七八九十]+、|第[一二三四五六七八九十\d]+[章节]\s*|[IVX]+\.\s+)/i
export function structureChapter(line: string): StudyChapter | undefined {
  if (line.length > 150 || /^[a-z]+\.$/.test(line.trim())) return
  const name = line
    .trim()
    .replace(prefix, '')
    .replace(/^[【\[]|[.:：】\]]+$/g, '')
    .trim()
    .replace(/\s+/g, ' ')
  return sections.find(([, pattern]) => pattern.test(name))?.[0]
}

export function structureHeading(line: string) {
  return (
    line.length <= 130 &&
    (structureChapter(line) !== undefined ||
      (prefix.test(line) &&
        !/^\d{1,3}(?:\.\d+)?\s+(?:years?|days?|months?|cm|mm|m|km|kg|g|ns|ha|plots?|samples?)\b/i.test(line) &&
        !/^\d+\.\d+\s+(?:[a-z]{1,3}\b|[-+−]?\d)/.test(line) &&
        !/[。.!?！？,，;；]$/.test(line) &&
        /[\p{L}]{2}/u.test(line) &&
        !/\t/.test(line) &&
        !/^\d+\.?\s+\d/.test(line)))
  )
}

export function structureFormula(line: string) {
  if (line.length > 600 || !line.trim() || /[。！？]/.test(line)) return false
  const value = line.replace(/^\s*(?:eq(?:uation)?\.?|公式)\s*\(?\d+\)?[:：]?\s*/i, '').trim()
  if (
    (value.includes('\u2028') || value.includes(') / (')) &&
    value.includes('=') &&
    /[（(]\d+[a-z]?[)）]$/i.test(value)
  )
    return true
  if ((/^[−\-+<≥>≤]?\d/.test(value) || !/[\d]/.test(value)) && !/[=∑∫√∂∇∞≈∝∈∏^_]/.test(value)) return false
  return isPdfFormula(value) || /^(?:\$\$.+\$\$|\\\[.+\\\]|\\(?:frac|sum|int|sqrt)[_{^].*)$/.test(value)
}

/** Preserve exact spelling for source lookup. A number's decimal separator, a
 * citation abbreviation and initials are not sentence boundaries. */
export function* studySentences(text: string) {
  let start = 0
  for (const m of text.matchAll(/[。！？!?．]+[」』】”’"'）)\]]*|\.[”’"'）)\]]*(?=\s|$)/g)) {
    const end = m.index + m[0].length
    if (m[0][0] === '．' && /\d/.test(text[m.index - 1] ?? '') && /\d/.test(text[end] ?? '')) continue
    if (
      m[0][0] === '.' &&
      end < text.length &&
      // "at site A. The next ..." ends a sentence, unlike an author's initial.
      !(/\b(?:sites?|groups?|plots?|treatments?|stations?|panels?)\s+[A-Z]$/i.test(text.slice(Math.max(start, m.index - 23), m.index))
        && /^\s+[A-Z][a-z]/.test(text.slice(end, end + 16))) &&
      /(?:^|\s|\()(?:figs?|eqs?|nos?|refs?|dr|mr|ms|prof|vs|approx|supp?l?|spp?|var|tabs?|vol|cf|ca|i\.e|e\.g|et al|[a-z]|[a-z](?:\.[a-z])+)$/.test(
        text.slice(Math.max(start, m.index - 20), m.index).toLowerCase(),
      )
    )
      continue
    const part = text.slice(start, end).trim()
    if (part) yield part
    start = end
  }
  const tail = text.slice(start).trim()
  if (tail) yield tail
}

/** TSV is the canonical editable form. Numeric columns are never inferred
 * from single spaces in prose, and quoted commas remain ordinary cell text. */
export function tableCells(line: string) {
  if (line.includes('\t')) return line.split('\t')
  if (line.includes('|'))
    return line
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((cell) => cell.trim())
  return line.trim().split(/ {2,}/)
}
export function structureTable(text: string) {
  const markdown = text.includes('|') && !text.includes('\t')
  const rows = text
    .split(/\r?\n/)
    .filter(Boolean)
    .map(tableCells)
    .filter((cells) => !markdown || !cells.every((c) => /^:?-{2,}:?$/.test(c)))
  if (rows.length < 2 || rows[0]!.length < 2 || !rows.every((r) => r.length === rows[0]!.length)) return
  if (!/[\t|]/.test(text) && !rows.some((r) => r.some((c) => /^[-+−<≥>≤]?\d/.test(c)))) return
  return rows
}
const caption = /^(?:(?:fig(?:ure)?|table)\.?|图|表)\s*[sS]?\d+/i
const inline =
  /^(?:【|\[)?(abstract|introduction|materials and methods|methods|results|discussion|conclusions?|摘\s*要|引言|方法|结果|讨论|结论)(?:】|\]|[:：]|[.]\s)\s*/i
type Block = { unit: Exclude<StudyUnit, 'sentence'>; text: string; start: number }
// A labelled inline calculation is also a passage. Keep its original
// paragraph for sentence search and index a second, exact substring only.
// No interpretation of broken glyphs, implied operators or stacked fractions.
function* inlineCalculations(text: string, start: number): Generator<Block> {
  if (!text.includes('=')) return
  for (const cue of text.matchAll(/(?:\b(?:formula|equation)|[公算]式)\s*[:：]\s*/giu)) {
    const offset = cue.index + cue[0].length
    const raw = text.slice(offset, offset + 401).split(/[\n;；，。!?！？]|[.,](?!\d)/u, 1)[0]!
    if (raw.length > 400) continue
    const expression = raw.trimEnd()
    const rhs = /^(?:\[[\p{L}][\p{L}\p{N}_]*\]|\p{L}[\p{L}\p{N}_]*)\s*=\s*(.+)$/u.exec(expression)?.[1]
    // A scalar estimate (including a signed value, CI or ± SE) is not a calculation.
    if (!rhs || !/\p{L}/u.test(rhs) || !/[+\-−*/×÷^]/.test(rhs)) continue
    const tokens = rhs.match(/\p{L}[\p{L}\p{N}_]*|\d+(?:\.\d+)?|[()[\]+\-−*/×÷^]/gu)
    if (!tokens || tokens.join('') !== rhs.replace(/\s/g, '')) continue
    const stack: string[] = []
    let operand = true
    const valid = tokens.every((t) => {
      if (t === '(' || t === '[') {
        if (!operand) return false
        stack.push(t === '(' ? ')' : ']')
      } else if (t === ')' || t === ']') {
        if (operand || stack.pop() !== t) return false
      } else if (/^[+\-−*/×÷^]$/.test(t)) {
        if (operand) return false
        operand = true
      } else {
        if (!operand) return false
        operand = false
      }
      return true
    })
    if (valid && !operand && !stack.length) yield { unit: 'formula', text: expression, start: start + offset }
  }
}

function* pageBlocks(page: StudyPage): Generator<Block> {
  const headings = page.origin === 'native' ? new Set(page.layout?.headings) : undefined
  let buffer = '',
    start = 0,
    table = false
  function* flush(): Generator<Block> {
    if (buffer) {
      yield { unit: table && structureTable(buffer) ? 'table' : 'paragraph', text: buffer, start }
      if (!table && !caption.test(buffer)) yield* inlineCalculations(buffer, start)
    }
    buffer = ''
    table = false
  }
  for (const m of page.text.matchAll(/[^\n]*\n|[^\n]+$/g)) {
    const line = m[0].includes('\t') ? m[0].replace(/\r?\n$/, '') : m[0].trim(),
      at = m.index + m[0].indexOf(line)
    if (!line) {
      yield* flush()
      continue
    }
    const marked = inline.exec(line)
    if (marked && marked[0].length < line.length) {
      yield* flush()
      yield { unit: 'heading', text: marked[0].trim(), start: at }
      buffer = line.slice(marked[0].length)
      start = at + marked[0].length
      continue
    }
    const cells = /\t|\|| {2,}/.test(line) && tableCells(line).length >= 2
    const heading = !cells && (headings?.has(line) || structureHeading(line))
    if (heading || (!cells && structureFormula(line))) {
      yield* flush()
      yield { unit: heading ? 'heading' : 'formula', text: line, start: at }
      continue
    }
    if (buffer && (cells !== table || caption.test(line))) yield* flush()
    if (!buffer) start = at
    table = cells
    buffer += (buffer ? '\n' : '') + line
  }
  yield* flush()
}

// Cache structural landmarks only. Replacing the page object after an OCR
// or manual correction drops the key. Never retain another copy of big grids.
type Landmarks = { source: string; origin: StudyPage['origin']; items: Block[] }
const landmarks = new WeakMap<StudyPage, Landmarks>()
function* indexedBlocks(page: StudyPage, prose: boolean) {
  const prior = landmarks.get(page)
  if (!prose && prior && prior.source === page.text && prior.origin === page.origin) {
    yield* prior.items
    return
  }
  const items: Block[] = []
  let length = 0
  for (const block of pageBlocks(page)) {
    if (block.unit !== 'paragraph') {
      length += block.text.length
      if (items.length < 250 && length <= 32000) items.push(block)
    }
    if (prose || block.unit !== 'paragraph') yield block
  }
  if (items.length < 250 && length <= 32000) landmarks.set(page, { source: page.text, origin: page.origin, items })
}

function normal(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/(?<=\p{Ll})-\n(?=\p{Ll})/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu, '')
}

/** Lazy traversal keeps extraction off the import path. Section ownership
 * crosses page breaks. A corrected or legacy page needs no re-import. */
export function searchStudyStructure(
  papers: readonly Pick<StudyPaper, 'id' | 'pages' | 'abstract'>[],
  query: string,
  options: StudySearch = {},
): StudyHit[] {
  const limit = Math.min(10000, Math.max(0, Math.floor(options.limit ?? 100)))
  const unit = options.unit ?? 'sentence'
  const hits: StudyHit[] = []
  const needle = normal(query.trim())
  if (!limit) return hits
  const prose = unit === 'sentence' || unit === 'paragraph'
  // Filter by a necessary token before processing the individual lines in
  // a long paper. For CJK, remove line breaks as in the final comparison.
  const token = needle.match(/[a-z0-9]{2,}/g)?.sort((a, b) => b.length - a.length)[0]
  for (const paper of papers) {
    const metadata = !paper.pages.some((p) => p.text.trim()) && !!paper.abstract.trim()
    const pages: StudyPage[] = metadata ? [{ page: 0, text: paper.abstract, origin: 'native' }] : paper.pages
    let chapter: StudyChapter = metadata ? 'abstract' : 'other'
    let heading = ''
    const wanted = (page: StudyPage) =>
      (options.page === undefined || page.page === options.page) &&
      (!needle ||
        (token && !page.text.includes('-\n')
          ? page.text.normalize('NFKC').toLowerCase().includes(token)
          : normal(page.text).includes(needle)))
    const last = needle || options.page !== undefined ? pages.findLastIndex(wanted) : pages.length - 1
    for (let i = 0; i <= last; i++) {
      const page = pages[i]!
      const eligible = i === last || wanted(page)
      const regions = page.origin === 'native' ? page.layout?.regions : undefined
      for (const block of indexedBlocks(page, prose && eligible)) {
        if (block.unit === 'heading') {
          const next = structureChapter(block.text)
          // A citation ending in “English abstract.” often wraps the final
          // word onto a separate line. Do not re-open the paper's abstract.
          if (chapter === 'references' && next !== 'references' && next !== 'other') continue
          heading = block.text
          chapter = next ?? chapter
        }
        if (!eligible) continue
        if (options.chapter && options.chapter !== chapter) continue
        if ((unit === 'sentence' ? 'paragraph' : unit) !== block.unit) continue
        if (unit === 'sentence' && (caption.test(block.text) || (chapter === 'references' && !options.chapter)))
          continue
        if (needle && !normal(block.text).includes(needle)) continue
        for (const text of unit === 'sentence' ? studySentences(block.text) : [block.text]) {
          if (unit === 'sentence' && needle && !normal(text).includes(needle)) continue
          if (options.accept && !options.accept(text)) continue
          const rect = regions?.find((r) => r.start === block.start)?.rect
          hits.push({
            paperId: paper.id,
            page: page.page,
            chapter,
            heading,
            unit,
            text,
            origin: page.origin,
            ...(rect ? { rect } : {}),
          })
          if (hits.length >= limit) return hits
        }
      }
    }
  }
  return hits
}
