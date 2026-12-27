import type { StudyPaper } from './types.js'

type VisualLabel = { kind: 'figure' | 'table'; number: string }
type VisualRequest = VisualLabel & { panel?: string }
export type VisualTarget = VisualRequest & { caption: string; page: number }

// Labels only. Neither the quote nor any offset into the source is normalized.
const label =
  /((?<![a-z_])(?:fig(?:ure)?s?|tab(?:le)?s?)|[图表])\.?[ \t]*(?:(s)[ \t]*)?([0-9]{1,4})[a-z]?(?![a-z0-9_]|\.\d)/gi
const prefix = new RegExp('^(?:text[-– ](?=fig))?' + label.source, 'i')
function target(name: string, supplement: string | undefined, digits: string): VisualLabel {
  const number = (supplement ? 's' : '') + Number(digits)
  return { kind: /^(?:f|图)/i.test(name) ? 'figure' : 'table', number }
}

export function visualRequests(text: string): VisualRequest[] {
  const found = new Map<string, VisualRequest>()
  const add = (item: VisualLabel, panel?: string) => {
    const letter = item.kind === 'figure' && panel?.toLowerCase()
    found.set(item.kind + item.number + (letter || ''), letter ? { ...item, panel: letter } : item)
  }
  const normalized = text.normalize('NFKC')
  for (const match of normalized.matchAll(label)) {
    const [, name, supplement, digits] = match
    const item = target(name!, supplement, digits!)
    const tail = normalized.slice(match.index + match[0].length, match.index + match[0].length + 150)
    const bracket = /^\s*\(([a-z])\)/i.exec(tail)
    const panel = /[a-z]$/i.exec(match[0])?.[0] ?? bracket?.[1]
    add(item, panel)
    // Include explicit sibling labels, not free-standing letters in prose.
    if (panel && item.kind === 'figure') {
      const sibling = /\s*(?:[,、/&和及与]|and\b)\s*(?:\(([a-z])\)|([a-z])(?![a-z0-9_]))/iy
      sibling.lastIndex = bracket?.[0].length ?? 0
      let next
      while ((next = sibling.exec(tail))) add(item, next[1] ?? next[2])
    }
    // Only expand an explicit plural. "Figure 3, 2021" is not a second figure.
    if (/s$/i.test(name!)) {
      const more = /\s*(?:,|and\b|&)\s*(s?)\s*(\d{1,3})([a-z])?(?![a-z0-9_]|\.\d)/iy
      let next
      while ((next = more.exec(tail))) add(target(name!, next[1] || supplement, next[2]!), next[3])
    }
  }
  return [...found.values()]
}

export function visualMentions(text: string): VisualLabel[] {
  const found = new Map<string, VisualLabel>()
  for (const { kind, number } of visualRequests(text)) found.set(kind + number, { kind, number })
  return [...found.values()]
}

const narrative =
  /^(?:(?:also|clearly)\s+)?(?:shows?|illustrates?|indicates?|displays?|presents?|depicts?|suggests?|provides?|summari[sz]es?|contains?|lists?|gives?|describes?|compares?|reports?|represents?|reveals?|demonstrates?|can|is|are|was|were|has|had|and|or|in|of|for|see)\b|^(?:所示|所列|显示|表明|给出|可见|展示|说明|列出|中(?!国|文|部|等|纬|华|央|型|度|性|亚|东|西)|的|和|及|为|与|是|分别|见)/i
const continuation = /^(?:[.:。–—-]\s*)?[(（]?\s*(?:cont(?:inued|['’]?d)?\b|续)/i
const section =
  /^(?:list of (?:figures|tables)|figure legends|references|bibliography|supporting information|supplementary (?:information|material|files)|插图目录|图表目录|表目录|参考文献|补充材料)\s*[:：]?$/i

/** Also used by the PDF geometry check on individual visible text lines. */
export function captionLabel(line: string): VisualLabel | undefined {
  const text = line.trim().normalize('NFKC')
  const match = prefix.exec(text)
  if (!match || /s$/i.test(match[1]!)) return
  const words = text
    .slice(match[0].length)
    .trimStart()
    .replace(/^\([a-z]\)\s*/i, '')
  if (/^[),，、）;；\]]/.test(words) || continuation.test(words) || narrative.test(words)) return
  if (/\.{3,}\s*\d+\s*$/.test(text)) return
  return target(match[1]!, match[2], match[3]!)
}

const metadata = /^(?:https?:|doi\s*:|©|sources?:|notes?:|注[:：]|来源[:：]|\((?:pdf|tiff?|docx?|xlsx?)\))/i
const terminal = /[。.!?！？][”’"')）]*$/

// DAWN's PDF column ordering can insert blank lines inside a caption. Keep
// these verbatim. A new paragraph after a complete sentence is not part of it.
function captionText(text: string, offset: number, kind: VisualLabel['kind']) {
  const block = text.slice(offset, offset + 700)
  let end = 0
  for (const line of block.matchAll(/[^\r\n]+/g)) {
    const next = line[0].trim()
    if (!next) continue
    if (line.index > 0) {
      const previous = block.slice(0, end).trimEnd()
      const gap = block.slice(end, line.index)
      if (prefix.test(next) || metadata.test(next) || section.test(next) || /\t|\s{3,}\d/.test(line[0])) break
      const bare =
        previous
          .replace(prefix, '')
          .trim()
          .replace(/^[.:：。|—-]$/, '') === ''
      if (!bare && (kind === 'table' || /\n\s*\n/.test(gap))) {
        if (terminal.test(previous)) break
        if (/\n\s*\n/.test(gap) && !/^[\p{Ll}\d(（\p{Script=Han}]/u.test(next) && !/[-–:：,，]$/.test(previous)) break
      }
    }
    end = line.index + line[0].length
  }
  if (end === 700 && offset + end < text.length) {
    // Leave long legends at a complete sentence when possible, within the
    // same 700-character limit used by the PDF text locator.
    const sentence = Math.max(block.lastIndexOf('. '), block.lastIndexOf('.\n'), block.lastIndexOf('。'))
    const space = Math.max(block.lastIndexOf(' '), block.lastIndexOf('\n'))
    if (sentence > 25) end = sentence + 1
    else if (space > 25) end = space
    else if (/[\uD800-\uDBFF]$/.test(block)) end--
  }
  return block.slice(0, end).trimEnd()
}

export function visualIndex(paper: StudyPaper): VisualTarget[] {
  const unique = new Map<string, VisualTarget | undefined>()
  for (const { page, text } of paper.pages) {
    let bibliography = false
    for (const line of text.matchAll(/^[^\r\n]+/gm)) {
      const start = line[0].trimStart()
      if (section.test(start.trimEnd())) bibliography = true
      if (bibliography || !/^(?:(?:text[-– ])?fig|tab|图|表)/i.test(start)) continue
      const item = captionLabel(start)
      if (!item) continue
      const offset = line.index + line[0].length - start.length
      const caption = captionText(text, offset, item.kind)
      if (
        !caption
          .normalize('NFKC')
          .replace(prefix, '')
          .replace(/^[.。:：|—-]/, '')
          .trim()
      )
        continue
      const key = item.kind + item.number
      // When two independent captions claim the same number, a page jump
      // based only on the number would silently choose the wrong object.
      unique.set(key, unique.has(key) ? undefined : { ...item, page, caption })
    }
  }
  return [...unique.values()].filter((item): item is VisualTarget => !!item)
}
