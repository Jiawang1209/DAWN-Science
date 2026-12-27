import { pdfText } from '../pdf-reading-model.js'
import type { StudyMark, StudyPaper } from './types.js'

export type Anchor = { page: number; text: string; fingerprint?: string; markId?: string; figure?: boolean }
export type MapNode = {
  id: string
  parent: string | null
  label: string
  note: string
  source: 'manual' | 'model' | 'mark'
  anchor?: Anchor
  missingQuote?: boolean
}
export const maxNodes = 400
export const node = (parent: string | null, label: string): MapNode => ({
  id: crypto.randomUUID(),
  parent,
  label: label.slice(0, 160),
  note: '',
  source: 'manual',
})
export type ReadingMap = MapNode[]

export function branches(nodes: ReadingMap) {
  const map = new Map<string, ReadingMap>()
  for (const item of nodes)
    if (item.parent !== null) {
      const children = map.get(item.parent) ?? []
      children.push(item)
      map.set(item.parent, children)
    }
  return map
}

export function descendants(nodes: ReadingMap, id: string) {
  const tree = branches(nodes),
    seen = new Set<string>()
  const visit = (key: string) => {
    if (seen.has(key)) return
    seen.add(key)
    for (const child of tree.get(key) ?? []) visit(child.id)
  }
  visit(id)
  return seen
}

export function changeParent(nodes: ReadingMap, id: string, parent: string) {
  if (
    !nodes.some((n) => n.id === id && n.parent !== null) ||
    !nodes.some((n) => n.id === parent) ||
    descendants(nodes, id).has(parent)
  )
    return nodes
  return nodes.map((n) => (n.id === id ? { ...n, parent } : n))
}

/** Removing a note promotes its children rather than deleting an entire branch. */
export function removeNode(nodes: ReadingMap, id: string) {
  const target = nodes.find((n) => n.id === id)
  if (!target?.parent) return nodes
  const promoted = nodes.filter((n) => n.parent === id).map((n) => ({ ...n, parent: target.parent }))
  return nodes.filter((n) => n.parent !== id).flatMap((n) => (n.id === id ? promoted : [n]))
}

export function shiftNode(nodes: ReadingMap, id: string, delta: number) {
  const item = nodes.find((n) => n.id === id)
  if (!item?.parent) return nodes
  const siblings = nodes.filter((n) => n.parent === item.parent)
  const other = siblings[siblings.indexOf(item) + delta]
  return other ? nodes.map((n) => (n === item ? other : n === other ? item : n)) : nodes
}

export function markAnchor(paper: StudyPaper, m: StudyMark): Anchor {
  return {
    page: m.page,
    text: m.text,
    markId: m.id,
    ...(m.kind === 'figure' ? { figure: true } : {}),
    ...(paper.fingerprint ? { fingerprint: paper.fingerprint } : {}),
  }
}

export function appendMarks(
  nodes: ReadingMap,
  parent: string,
  paper: StudyPaper,
  marks: StudyMark[],
  kind: (kind: StudyMark['kind']) => string,
) {
  const included = new Set(nodes.map((n) => n.anchor?.markId))
  const result = [...nodes],
    heads = new Map<StudyMark['kind'], string>()
  for (const mark of marks) {
    if (mark.paperId !== paper.id || included.has(mark.id)) continue
    let head = heads.get(mark.kind)
    if (!head) {
      if (result.length + 2 > maxNodes) break
      const group = node(parent, kind(mark.kind))
      result.push(group)
      heads.set(mark.kind, group.id)
      head = group.id
    }
    if (result.length >= maxNodes) break
    included.add(mark.id)
    const text = mark.text.replace(/\s+/g, ' ').trim()
    result.push({ ...node(head, text), source: 'mark', note: mark.note ?? '', anchor: markAnchor(paper, mark) })
  }
  return result
}

export function anchorStatus(paper: StudyPaper, anchor: Anchor, marks: StudyMark[]) {
  if (anchor.fingerprint && anchor.fingerprint !== paper.fingerprint) return 'changed'
  if (anchor.figure)
    return marks.some(
      (m) =>
        m.id === anchor.markId &&
        m.paperId === paper.id &&
        m.page === anchor.page &&
        m.text === anchor.text &&
        !!m.image,
    )
      ? 'figure'
      : 'changed'
  const source = anchor.page === 0 ? paper.abstract : paper.pages.find((p) => p.page === anchor.page)?.text
  return source && anchor.text.trim() && pdfText(source).includes(pdfText(anchor.text)) ? 'match' : 'changed'
}

export function mapMaterials(paper: StudyPaper, budget = 90000) {
  const pages = new Map<number, string>()
  let material = paper.title.slice(0, 1000) + '\n',
    truncated = false
  const sources = paper.pages.some((row) => row.text.trim()) ? paper.pages : [{ page: 0, text: paper.abstract }]
  for (const row of sources) {
    if (!row.text.trim()) continue
    const heading = '\n[PDF ' + row.page + ']\n'
    const room = budget - material.length - heading.length
    if (room <= 0) {
      truncated = true
      break
    }
    const body = row.text.slice(0, room)
    material += heading + body
    pages.set(row.page, body)
    if (body.length < row.text.length) {
      truncated = true
      break
    }
  }
  return { material, pages, truncated }
}

/** Only text that really occurred in the submitted slice can become a source.
 * Unmatched model drafts remain editable notes without a clickable citation. */
export function parseMapDraft(raw: string, parent: string, paper: StudyPaper, pages: Map<number, string>, limit = 60) {
  const start = raw.indexOf('{'),
    end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return []
  let value: unknown
  try {
    value = JSON.parse(raw.slice(start, end + 1))
  } catch {
    return []
  }
  if (!value || typeof value !== 'object' || !('branches' in value)) return []
  const output: ReadingMap = []
  function visit(items: unknown, key: string, depth: number) {
    if (!Array.isArray(items) || depth > 4) return
    for (const item of items.slice(0, 60)) {
      if (output.length >= Math.min(60, limit)) return
      if (!item || typeof item.label !== 'string' || !item.label.trim()) continue
      const branch = node(key, item.label.trim())
      branch.source = 'model'
      if (typeof item.quote === 'string' && item.quote.trim()) {
        const quote = item.quote.trim()
        if (
          quote.length <= 2000 &&
          Number.isInteger(item.page) &&
          pdfText(pages.get(item.page) ?? '').includes(pdfText(quote)) &&
          pdfText(quote)
        ) {
          branch.anchor = {
            page: item.page,
            text: quote,
            ...(paper.fingerprint ? { fingerprint: paper.fingerprint } : {}),
          }
        } else branch.missingQuote = true
      }
      output.push(branch)
      visit(item.children, branch.id, depth + 1)
    }
  }
  visit(value.branches, parent, 0)
  return output
}

export const nodeWidth = 194,
  nodeHeight = 84
export function mapLayout(nodes: ReadingMap, folded: Set<string>) {
  const tree = branches(nodes)
  const positioned: { node: MapNode; x: number; y: number; depth: number; hasChildren: boolean }[] = []
  const edges: string[] = []
  let leaves = 0,
    width = 0
  const visit = (current: MapNode, depth: number): number => {
    const children = tree.get(current.id) ?? []
    const x = 26 + depth * (nodeWidth + 54)
    const row = { node: current, x, y: 0, depth, hasChildren: !!children.length }
    positioned.push(row)
    width = Math.max(width, x + nodeWidth + 26)
    const offsets = folded.has(current.id) ? [] : children.map((child) => visit(child, depth + 1))
    row.y = offsets.length ? (offsets[0]! + offsets.at(-1)!) / 2 : 24 + (nodeHeight + 18) * leaves++
    for (const child of offsets) {
      const sx = x + nodeWidth,
        sy = row.y + nodeHeight / 2,
        ey = child + nodeHeight / 2
      edges.push(
        'M' + sx + ' ' + sy + ' C' + (sx + 32) + ' ' + sy + ' ' + (sx + 22) + ' ' + ey + ' ' + (sx + 54) + ' ' + ey,
      )
    }
    return row.y
  }
  if (nodes[0]) visit(nodes[0], 0)
  return { positioned, edges, width, height: leaves * (nodeHeight + 18) + 30 }
}

const plain = (text: string) => text.replace(/[\u0000-\u001f\u007f]/g, ' ')
const escape = (text: string) =>
  plain(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
function labelLines(value: string) {
  const lines = ['']
  let width = 0
  for (const c of plain(value)) {
    const weight = c.charCodeAt(0) > 255 ? 2 : 1
    if (width + weight > 21) {
      if (lines.length === 2) {
        lines[1] += '…'
        break
      }
      lines.push('')
      width = 0
    }
    width += weight
    lines[lines.length - 1] += c
  }
  return lines
}
export function mapSvg(nodes: ReadingMap, status: (node: MapNode) => string) {
  const { positioned, edges, width, height } = mapLayout(nodes, new Set())
  const paths = edges.map((d) => '<path d="' + d + '" stroke="#99afa9" fill="none" stroke-width="1.6"/>').join('')
  const cards = positioned
    .map(({ node: item, x, y, depth }) => {
      const lines = labelLines(item.label)
      const caption = escape(status(item))
      return (
        '<g transform="translate(' +
        x +
        ' ' +
        y +
        ')"><title>' +
        escape(item.label) +
        '</title><rect rx="9" width="' +
        nodeWidth +
        '" height="' +
        nodeHeight +
        '" fill="' +
        (depth ? 'white' : '#146858') +
        '" stroke="#aec8c1"/>' +
        lines
          .map(
            (line, i) =>
              '<text x="12" y="' +
              (24 + i * 19) +
              '" font-size="14" fill="' +
              (depth ? '#183832' : 'white') +
              '">' +
              escape(line) +
              '</text>',
          )
          .join('') +
        '<text x="12" y="68" font-size="11" fill="' +
        (depth ? '#487166' : '#c9ebe6') +
        '">' +
        caption +
        '</text></g>'
      )
    })
    .join('')
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '" font-family="system-ui, sans-serif"><rect width="100%" height="100%" fill="#f8faf9"/>' +
    paths +
    cards +
    '</svg>'
  )
}

export function mapMarkdown(nodes: ReadingMap, status: (node: MapNode) => string) {
  const safe = (text: string) => plain(text).replace(/([\\*_[\]<>!`])/g, '\\$1')
  const rows: string[] = []
  for (const { node: item, depth } of mapLayout(nodes, new Set()).positioned) {
    const gap = '  '.repeat(Math.max(0, depth - 1))
    rows.push(depth ? gap + '- ' + safe(item.label) + ' · ' + safe(status(item)) : '# ' + safe(item.label) + '\n')
    if (item.note) rows.push(gap + '  ' + safe(item.note))
    if (item.anchor) rows.push(gap + '  > ' + safe(item.anchor.text))
  }
  return rows.join('\n')
}
