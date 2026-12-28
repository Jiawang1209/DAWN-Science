import type { StudyPage, StudyPaper } from './types.js'

export type EvidenceStatus = 'candidate' | 'verified' | 'rejected' | 'missing' | 'figure' | 'conflict'
export type State = EvidenceStatus | 'stale' | 'empty'
export type Judgment = 'pending' | 'supports' | 'partial' | 'contradicts' | 'insufficient'
export interface Field {
  id: string
  name: string
  hint: string
  options?: string[]
  multiple?: boolean
}
export function choices(value: string) {
  return [
    ...new Set(
      value
        .split(/[\n·]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ]
}
export function validValue(field: Field, value: string) {
  if (!value.trim()) return false
  if (!field.options) return true
  const selected = choices(value)
  return (
    selected.length > 0 &&
    (!!field.multiple || selected.length === 1) &&
    selected.every((v) => field.options!.includes(v))
  )
}
export function definition(field: Field) {
  if (!field.options) return field.hint
  const rule = field.multiple ? 'Select one or more as a JSON array' : 'Select exactly one'
  return [field.hint, rule + ' · ' + field.options.join(' / ')].filter(Boolean).join(' · ')
}
export interface StudyUnit {
  study: string
  treatment: string
  control: string
  secondary: boolean
}
export interface Comparison {
  id: string
  paperId: string
  label: string
  unit?: StudyUnit
}
export interface Evidence {
  value: string
  page: number // 0 means abstract, never a PDF page.
  quote: string
  status: EvidenceStatus
  origin: StudyPage['origin'] | 'abstract'
  stamp: string
  note: string
  scope: string
  author: 'manual' | 'model'
  at: number
}
export interface Cell {
  revision: number
  data: Evidence
  history: Evidence[]
}
export interface Source {
  key: string
  row: Comparison
  field: Field
  paper: StudyPaper
  cell: Cell
  state: State
}
export interface Link {
  key: string
  judgment: Judgment
  assessedText: string
  assessedRevision: number
  assessedUnit?: string
  note: string
}
export interface Claim {
  id: string
  text: string
  links: Link[]
  /** Local reading pointers only. Never treated as verified evidence or exported as citations. */
  passages?: { paperId: string; page: number; quote: string }[]
}
export interface Section {
  id: string
  name: string
  claims: Claim[]
}
export type CitationStyle = 'numeric' | 'author-year'
export interface Ledger {
  /** Verbatim manuscript sources have no outcome, sample or comparison row. */
  passages?: Record<string, { paperId: string; field: Field; cell: Cell }>
  units?: Record<string, StudyUnit>
  citationStyle?: CitationStyle
  plan?: { requirements: string; framework: string; checks: string; accepted: string; reviewed: string }
  question: string
  fields: Field[]
  hidden: string[]
  rows: Comparison[]
  cells: Record<string, Cell>
  sections: Section[]
  activeSection: string
  activeClaim: string
  focusKey: string
  drafts: Record<string, Pick<Evidence, 'value' | 'quote' | 'page' | 'note'> & { scope?: string }>
}

export function createLedger(en = false): Ledger {
  const fields: Field[] = (
    en
      ? [
          ['Design', 'Treatment, control, sampling'],
          ['Sample size', 'Independent units and repeats'],
          ['Method', 'Model, covariates, validation'],
          ['Outcome', 'Effect, uncertainty and units'],
          ['Limitations', 'Limitations reported by the authors'],
        ]
      : [
          ['研究设计', '处理、对照和抽样设计'],
          ['样本量', '独立实验单元、样本量与重复测量'],
          ['分析方法', '模型、协变量及验证方式'],
          ['主要结果', '效应方向、大小、单位及不确定性'],
          ['研究局限', '作者明确报告的限制'],
        ]
  ).map(([name, hint], n) => ({ id: 'f' + n, name: name!, hint: hint! }))
  const sections = (
    en
      ? ['Background', 'Methods and differences', 'Findings and limitations']
      : ['研究背景', '方法与差异', '主要发现与局限']
  ).map((name, i) => ({ id: 's' + i, name, claims: [] }))
  return {
    question: '',
    fields,
    hidden: [],
    rows: [],
    cells: {},
    sections,
    activeSection: 's0',
    activeClaim: '',
    focusKey: '',
    drafts: {},
  }
}
export function columns(ledger: Ledger) {
  return ledger.fields.filter((f) => !ledger.hidden.includes(f.id))
}
export function rowsFor(ledger: Ledger, papers: StudyPaper[]): Comparison[] {
  const groups = new Map<string, Comparison[]>()
  for (const row of ledger.rows) {
    if (!groups.has(row.paperId)) groups.set(row.paperId, [])
    groups.get(row.paperId)!.push(row)
  }
  return papers
    .flatMap((paper) => [{ id: paper.id, paperId: paper.id, label: '' }, ...(groups.get(paper.id) ?? [])])
    .map((row) => {
      const unit = ledger.units?.[row.id]
      return unit ? { ...row, unit } : row
    })
}
export function cellKey(rowId: string, fieldId: string) {
  return JSON.stringify([rowId, fieldId])
}
export function updateCell(ledger: Ledger, key: string, data: Evidence): Ledger {
  const current = ledger.cells[key]
  // Every explicit edit creates a revision. A restored value must be assessed again.
  const cell: Cell = {
    revision: (current?.revision ?? 0) + 1,
    data,
    history: current ? [current.data, ...current.history] : [],
  }
  return { ...ledger, cells: { ...ledger.cells, [key]: cell } }
}
export function visibleSources(ledger: Ledger, papers: StudyPaper[], includePassages = true) {
  const sources = new Map<string, Source>(),
    byId = new Map(papers.map((p) => [p.id, p]))
  for (const row of rowsFor(ledger, papers)) {
    const paper = byId.get(row.paperId)!
    for (const field of columns(ledger)) {
      const key = cellKey(row.id, field.id),
        cell = ledger.cells[key]
      if (cell) sources.set(key, { key, row, paper, field, cell, state: evidenceState(cell.data, paper) })
    }
  }
  if (includePassages && ledger.passages) {
    const linked = new Set(ledger.sections.flatMap(s => s.claims.flatMap(c => c.links.map(l => l.key))))
    for (const [key, { paperId, field, cell }] of Object.entries(ledger.passages)) {
      if (!linked.has(key)) continue
      const paper = byId.get(paperId)
      if (!paper) continue
      const row = { id: paperId, paperId, label: '' }
      sources.set(key, { key, row, paper, field, cell, state: evidenceState(cell.data, paper) })
    }
  }
  return sources
}

const pageStamps = new WeakMap<StudyPage, { text: string; stamp: string }>()
// Version hint only. The actual passage is always matched against current text as well.
export function textVersion(text: string) {
  let a = 0,
    b = 0
  for (let i = 0; i < text.length; i++) {
    a = (Math.imul(a, 31) + text.charCodeAt(i)) | 0
    b = (Math.imul(b, 131) + text.charCodeAt(i)) | 0
  }
  return [text.length, a, b].join('/')
}
function pageStamp(page: StudyPage) {
  const last = pageStamps.get(page)
  if (last?.text === page.text) return last.stamp
  const stamp = textVersion(page.text)
  pageStamps.set(page, { text: page.text, stamp })
  return stamp
}
function normalized(value: string) {
  return value
    .normalize('NFC')
    .replace(/\u00ad/g, '')
    .replace(/\s+/gu, ' ')
    .trim()
}
function containsQuote(text: string, quote: string) {
  const needle = normalized(quote),
    hay = normalized(text)
  if (!needle) return false
  // Don't accept the interior of a signed or decimal numeric token as its source.
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) {
    if (/^\d/.test(needle) && /([−+\-±<>≤≥]\s*|[\d.,])$/.test(hay.slice(Math.max(0, i - 8), i))) continue
    if (/\d$/.test(needle) && /^(?:\d|[.,]\d)/.test(hay.slice(i + needle.length))) continue
    return true
  }
  return false
}
export function original(paper: StudyPaper, page: number): StudyPage | undefined {
  return page === 0
    ? paper.abstract.trim()
      ? { page: 0, text: paper.abstract, origin: 'native' }
      : undefined
    : paper.pages.find((p) => p.page === page)
}
export function attestation(paper: StudyPaper, page: number, quote: string) {
  const src = original(paper, page)
  const origin: Evidence['origin'] = page === 0 ? 'abstract' : (src?.origin ?? 'native')
  return {
    stamp: src ? (paper.fingerprint ?? '') + '/' + pageStamp(src) : '',
    origin,
    matched: !!src && containsQuote(src.text, quote),
  }
}
export function evidenceState(evidence: Evidence, paper: StudyPaper): State {
  if (evidence.status === 'rejected') return 'rejected'
  if (!evidence.quote && evidence.status !== 'verified') return evidence.status
  const current = attestation(paper, evidence.page, evidence.quote)
  return current.matched && current.stamp === evidence.stamp && current.origin === evidence.origin
    ? evidence.status
    : 'stale'
}
export interface ExtractSource {
  pages: StudyPage[]
  scope: string
  truncated: boolean
  paper: StudyPaper
}
export function extractSource(paper: StudyPaper, budget = 72000): ExtractSource {
  const pages: StudyPage[] = []
  let remaining = budget
  const full = paper.pages.filter((p) => p.text.trim())
  const available = full.length ? full : [original(paper, 0)].filter((p): p is StudyPage => !!p)
  let truncated = false
  for (const page of available) {
    remaining -= 32
    if (remaining <= 0) {
      truncated = true
      break
    }
    if (page.text.length > remaining) {
      pages.push({ ...page, text: page.text.slice(0, remaining) })
      truncated = true
      break
    }
    pages.push(page)
    remaining -= page.text.length
  }
  const ranges: number[][] = []
  for (const { page } of pages) {
    const last = ranges.at(-1)
    if (last && last[1]! + 1 === page) last[1] = page
    else ranges.push([page, page])
  }
  const range = ranges.map(([a, b]) => (a === b ? String(a) : a + '–' + b)).join(', ')
  const scope = (!pages.length ? '—' : !full.length ? 'Abstract' : 'PDF p. ' + range) + (truncated ? ' · …' : '')
  return { paper, pages, scope, truncated }
}
export function locate(source: ExtractSource, quote: string, preferred?: number) {
  if (!quote.trim()) return undefined
  const found = source.pages.filter(
    (p) => (preferred === undefined || p.page === preferred) && containsQuote(p.text, quote),
  )
  return found.length === 1 ? found[0]!.page : undefined
}
function dataObject(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
}
export function parseObject(reply: string) {
  const start = reply.indexOf('{'),
    end = reply.lastIndexOf('}')
  if (start < 0 || end <= start) throw Error('Invalid JSON')
  return dataObject(JSON.parse(reply.slice(start, end + 1)))
}
function asText(x: unknown) {
  return typeof x === 'number' || typeof x === 'string' ? String(x).trim() : ''
}
export function parseFields(reply: string, fields: Field[], source: ExtractSource) {
  const parsed = parseObject(reply)
  const entries = parsed.fields ?? parsed.answers ?? parsed
  const answers: { field: Field; evidence: Evidence }[] = []
  fields.forEach((field, i) => {
    const names = ['F' + (i + 1), field.name, field.id]
    const entry = Array.isArray(entries)
      ? entries.find((item) =>
          names.includes(asText(dataObject(item).field ?? dataObject(item).name ?? dataObject(item).id)),
        )
      : Object.entries(dataObject(entries)).find(([name]) => names.includes(name))?.[1]
    if (entry === undefined) return
    const obj = dataObject(entry)
    const raw = obj.value ?? obj.values ?? entry
    const value = (Array.isArray(raw) ? raw.map(asText).filter(Boolean).join(' · ') : asText(raw)).slice(0, 4000)
    const quote = asText(obj.excerpt ?? obj.quote).slice(0, 6000)
    const page = locate(source, quote, obj.page == null ? undefined : Number(obj.page))
    const fallback = source.pages[0]?.page ?? 1
    const { stamp, origin } = attestation(source.paper, page ?? fallback, page === undefined ? '' : quote)
    answers.push({
      field,
      evidence: {
        value,
        quote: page === undefined ? '' : quote,
        page: page ?? fallback,
        stamp,
        origin,
        status: !value ? 'missing' : 'candidate',
        author: 'model',
        scope: source.scope,
        note: '',
        at: Date.now(),
      },
    })
  })
  return answers
}
export function pendingLink(key: string): Link {
  return { key, judgment: 'pending', assessedText: '', assessedRevision: 0, note: '' }
}
export function bindClaim(text: string, keys: string[] = []): Claim {
  return { id: crypto.randomUUID(), text, links: Array.from(new Set(keys)).map(pendingLink) }
}
export function unitSignature(row: Comparison) {
  const u = row.unit
  return u && (u.study.trim() || u.treatment.trim() || u.control.trim() || u.secondary)
    ? JSON.stringify([u.study.trim(), u.treatment.trim(), u.control.trim(), u.secondary])
    : ''
}
export function assess(claim: Claim, source: Source, judgment: Judgment, note: string): Claim {
  return {
    ...claim,
    links: claim.links.map((link) =>
      link.key !== source.key
        ? link
        : {
            ...link,
            assessedText: claim.text,
            assessedRevision: source.cell.revision,
            assessedUnit: unitSignature(source.row),
            note,
            judgment: claim.text.trim() && source.state === 'verified' ? judgment : 'pending',
          },
    ),
  }
}
export function effectiveJudgment(claim: Claim, link: Link, source: Source | undefined): Judgment {
  return source?.state === 'verified' &&
    source.cell.revision === link.assessedRevision &&
    unitSignature(source.row) === (link.assessedUnit ?? '') &&
    claim.text === link.assessedText
    ? link.judgment
    : 'pending'
}
export function claimReady(claim: Claim, sources: Map<string, Source>) {
  return (
    !!claim.text.trim() &&
    claim.links.length > 0 &&
    claim.links.every((link) => {
      const verdict = effectiveJudgment(claim, link, sources.get(link.key))
      return verdict !== 'pending' && (verdict === 'supports' || !!link.note.trim())
    })
  )
}
