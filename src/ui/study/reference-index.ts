import { cleanDoi } from '../../literature/bibliography-text.js'
import type { StudyPaper } from './types.js'

export type Passage = { page: number; text: string }
export type LinkKind = 'doi' | 'title' | 'mention' | 'ambiguous' | 'unknown' | 'supplement' | 'related' | 'same-study'
export interface Relation extends Passage {
  from: string
  to: string
  label: string
  kind: LinkKind
  doi?: string
  index?: number
  place?: Passage
}
export type HandLink = Pick<Relation, 'from' | 'to'> & { kind: 'supplement' | 'related' | 'same-study'; note: string }
export type Network = {
  edges: Relation[]
  missing: Map<string, Relation[]>
  listed: Set<string>
  truncated: Set<string>
  unresolved: Relation[]
  incoming: Map<string, Relation[]>
  outgoing: Map<string, Relation[]>
}
const section =
  /^\s*(?:\d{1,2}\.?\s*)?(?:references(?:\s+cited)?|literature cited|bibliography|参考文献|引用文献)\s*[:：]?\s*$/i
const stop =
  /^\s*(?:appendi[xces]+|supplementary (?:material|information)|致谢|附录|补充材料|acknowledg[e]?ments?)\s*(?:[A-Z0-9]{0,3})\s*$/i
const year = /\b(?:18|19|20)\d{2}[a-z]?\b/i
const idRx = /\b10\.\d{4,9}\/[-._;()/:A-Z0-9]{1,400}/gi
const number = /^\s*(?:\[(\d{1,4})\]|(\d{1,4})[.)、])\s*/
const compact = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
const normalize = (s: string) => cleanDoi(s.replace(/[.,;:]+$/, '').replace(/^([^(]*)\)$/, '$1'))
/** A DOI in the references, in an unrelated body paragraph or among a list
 * of multiple identifiers is not a reliable identifier for the current paper. */
export function frontMatterDoi(text: string) {
  const candidates = new Set<string>()
  for (const line of text.slice(0, 6000).split(/\r?\n/)) {
    if (
      section.test(line) ||
      /^\s*(?:\d+\.?\s*)?(?:abstract|introduction|methods|摘要|引言|前言|材料与方法)\b/iu.test(line) ||
      /^\s*(?:摘要|引言|前言|材料与方法)\s*[:：]?\s*/.test(line)
    )
      break
    if (number.test(line)) continue
    for (const m of line.matchAll(
      /(?:\bdoi\s*[:：]?\s*|(?:https?:\/\/)?(?:dx\.)?doi\.org\/)(10\.\d{4,9}\/[-._;()/:A-Z0-9]{1,400})/gi,
    )) {
      const prefix = line.slice(0, m.index).trim()
      if (prefix.length > 130 || /\[\d+\]|et al\.|dataset|data availability|supplementary/i.test(prefix)) continue
      candidates.add(normalize(m[1]!))
    }
  }
  return candidates.size === 1 ? [...candidates][0]! : ''
}
function group<T>(map: Map<string, T[]>, key: string, item: T) {
  const values = map.get(key)
  if (values) values.push(item)
  else map.set(key, [item])
}

// Read the reference list locally. A naked DOI outside of a bibliography can be
// a dataset, a supplement, or a link in the header. Never count it as a citation.
export function readList(paper: StudyPaper) {
  let reading = false,
    finished = false,
    truncated = false
  const entries: Passage[] = [],
    mentions: Passage[] = []
  const text: Passage[] = []
  let pending: Passage | undefined
  const flush = () => {
    if (pending) entries.push(pending)
    pending = undefined
  }
  for (const pg of paper.pages) {
    if (finished) break
    const body: string[] = []
    for (const raw of pg.text.split(/\r?\n/)) {
      const line = raw.trim()
      if (!line) continue
      if (section.test(line)) {
        reading = true
        continue
      }
      if (!reading) {
        if (mentions.length < 500 && line.includes('10.')) mentions.push({ page: pg.page, text: line.slice(0, 3000) })
        body.push(line)
        continue
      }
      if (stop.test(line)) {
        flush()
        finished = true
        break
      }
      if (entries.length >= 1500) {
        truncated = true
        finished = true
        break
      }
      const author = !number.test(pending?.text ?? '') && year.test(line.slice(0, 165)) && /^[\p{L}]/u.test(line)
      if (
        pending &&
        (number.test(line) ||
          (author && year.test(pending.text)) ||
          pending.text.length > 1600 ||
          pending.page !== pg.page)
      )
        flush()
      if (pending) pending.text += '\n' + line.slice(0, 2000)
      else pending = { page: pg.page, text: line.slice(0, 2000) }
    }
    if (body.length) text.push({ page: pg.page, text: body.join('\n') })
  }
  flush()
  return { entries, mentions, body: text, listed: reading, truncated }
}
function context(pg: Passage, at: number, len: number) {
  const before = pg.text.slice(Math.max(0, at - 170), at)
  const after = pg.text.slice(at + len, at + len + 120)
  const left =
    Math.max(before.lastIndexOf('\n'), before.lastIndexOf('。'), before.lastIndexOf('! '), before.lastIndexOf('? ')) + 1
  const end = after.search(/\n|[。！？]|[.!?](?=\s|$)/)
  return {
    page: pg.page,
    text: (before.slice(left) + pg.text.slice(at, at + len) + after.slice(0, end < 0 ? after.length : end + 1)).trim(),
  }
}
function authorYear(entry: string) {
  const title = entry.replace(number, '')
  const surname = title.match(/^([\p{L}'’\-]{2,45})/u)?.[1]
  const date = title.match(year)?.[0]
  return date && surname ? compact(surname) + ':' + date.toLowerCase() : ''
}
// Resolve a year only if exactly one bibliography entry has the same lead author.
// This is location help, never used as the identity of a publication.
function narrativeContext(body: Passage[], entries: Passage[]) {
  const counts = new Map<string, number>(),
    hits = new Map<string, Passage>()
  for (const row of entries) {
    const key = authorYear(row.text)
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  if (!counts.size) return hits
  const citation =
    /(?:^|[\s(（,，;；])([\p{L}'’\-]{2,45}?)(?:(?:\s+et\s+al\.?)|(?:\s+(?:and|&)\s+[\p{L}'’\-]{2,45})|等)?\s*[,，(（]\s*((?:18|19|20)\d{2}[a-z]?)(?!\d)/giu
  for (const pg of body) {
    for (const match of pg.text.matchAll(citation)) {
      const key = compact(match[1]!) + ':' + match[2]!.toLowerCase()
      if (counts.get(key) === 1 && !hits.has(key)) hits.set(key, context(pg, match.index, match[0].length))
    }
  }
  return hits
}
function numericContext(body: Passage[]) {
  const hits = new Map<number, Passage>()
  for (const pg of body) {
    for (const match of pg.text.matchAll(/[\[［]\s*(\d{1,4}(?:\s*[,，;；–-]\s*\d{1,4})*)\s*[\]］]/g)) {
      const fragment = context(pg, match.index, match[0].length)
      if (match[1]!.length > 300) continue
      for (const pair of match[1]!.split(/[,，;；]/)) {
        const [a, b] = pair.split(/[–-]/).map(Number)
        if (!a || (b && b - a > 30)) continue
        for (let i = a; i <= (b || a); i++) if (!hits.has(i)) hits.set(i, fragment)
      }
    }
  }
  return hits
}
function historicTitleKey(text: string) {
  const normalized = compact(text.replace(number, ''))
  return normalized.length >= 25 && year.test(text) ? normalized.slice(0, 170) : ''
}
export function createIndex(papers: readonly StudyPaper[]) {
  const byDOI = new Map<string, StudyPaper[]>(),
    byTitle = new Map<string, { title: string; id: string }[]>()
  const graph: Network = {
    edges: [],
    missing: new Map(),
    listed: new Set(),
    truncated: new Set(),
    unresolved: [],
    incoming: new Map(),
    outgoing: new Map(),
  }
  for (const p of papers) {
    const doi = cleanDoi(p.doi)
    if (doi) group(byDOI, doi, p)
    const title = compact(p.title)
    if (title.length >= 12) group(byTitle, title.slice(0, 12), { title, id: p.id })
  }
  function titleMatches(raw: string) {
    const key = compact(raw),
      hits = new Set<string>()
    for (let start = 0; start <= key.length - 12; start++) {
      const candidates = byTitle.get(key.slice(start, start + 12))
      if (candidates)
        for (const candidate of candidates) {
          if (key.startsWith(candidate.title, start)) hits.add(candidate.id)
          if (hits.size > 1) return [...hits]
        }
    }
    return [...hits]
  }
  function add(edge: Relation) {
    graph.edges.push(edge)
    group(graph.outgoing, edge.from, edge)
    if (edge.to) group(graph.incoming, edge.to, edge)
  }
  function index(p: StudyPaper) {
    if (!p.pages.length) return
    const { entries, mentions, body, listed, truncated } = readList(p)
    if (listed) graph.listed.add(p.id)
    if (truncated) graph.truncated.add(p.id)
    const seen = new Set<string>()
    const positions = entries.length ? numericContext(body) : new Map<number, Passage>()
    const narrative = narrativeContext(body, entries)
    function handle(row: Passage, inList: boolean) {
      const matches = [...row.text.matchAll(idRx)].map((m) => normalize(m[0])).slice(0, 32)
      if (!matches.length && inList) matches.push('')
      for (const doi of matches) {
        if (doi && cleanDoi(p.doi) === doi) continue
        const ids = doi ? (byDOI.get(doi) ?? []).map((r) => r.id) : titleMatches(row.text)
        if (ids.length === 1 && ids[0] === p.id) continue
        const to = ids.length === 1 ? ids[0]! : ''
        const key = doi || historicTitleKey(row.text)
        if (!key && !to) continue
        const identity = to || key
        if (seen.has(identity)) continue
        seen.add(identity)
        const kind: LinkKind = !inList
          ? 'mention'
          : ids.length > 1
            ? 'ambiguous'
            : !to
              ? 'unknown'
              : doi
                ? 'doi'
                : 'title'
        const label = doi || row.text.replace(number, '').replace(/\s+/g, ' ').slice(0, 160)
        const code = row.text.match(number)
        const n = Number(code?.[1] || code?.[2])
        const place = positions.get(n) ?? narrative.get(authorYear(row.text))
        const hit: Relation = {
          from: p.id,
          to,
          label,
          kind,
          ...row,
          ...(doi ? { doi } : {}),
          ...(n ? { index: n } : {}),
          ...(place && inList ? { place } : {}),
        }
        if (kind === 'unknown') group(graph.missing, key, hit)
        if (kind === 'ambiguous' || kind === 'mention') graph.unresolved.push(hit)
        else add(hit)
      }
    }
    for (const entry of entries) handle(entry, true)
    for (const m of mentions) handle(m, false)
  }
  return { graph, index, add }
}

export function buildReferenceNetwork(papers: StudyPaper[]) {
  const { graph, index } = createIndex(papers)
  for (const p of papers) index(p)
  return graph
}
export function sharedReferences(graph: Network) {
  return [...graph.missing.values()].filter((v) => v.length > 1).sort((a, b) => b.length - a.length)
}
