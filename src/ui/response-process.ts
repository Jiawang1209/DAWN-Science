import type { TranscriptItem } from '../protocol/events.js'
import { isAbsoluteFilePath, relativeFilePath } from './file-navigation.js'

type Turn = Extract<TranscriptItem, { type: 'turn' }>
type Tool = Extract<TranscriptItem, { type: 'tool' }>
export type ProcessEntry =
  | { kind: 'tool'; item: Tool }
  | { kind: 'progress'; id: string; text: string }
  | { kind: 'thought'; id: string; turnId: string; text: string; active: boolean }

export type PhaseEntry = Exclude<ProcessEntry, { kind: 'progress' }>
export type ProcessSection = Extract<ProcessEntry, { kind: 'progress' }>
  | { kind: 'phase'; id: string; entries: PhaseEntry[] }

/** Progress prose closes one phase and introduces the next one. */
export function responseSections(entries: readonly ProcessEntry[]): ProcessSection[] {
  const sections: ProcessSection[] = []
  let phaseId = 'initial'
  for (const entry of entries) {
    const previous = sections.at(-1)
    if (entry.kind === 'progress') {
      sections.push(entry)
      phaseId = `after:${entry.id}`
    } else if (previous?.kind === 'phase') {
      previous.entries.push(entry)
    } else {
      sections.push({ kind: 'phase', id: phaseId, entries: [entry] })
    }
  }
  return sections
}

export function processToolCommand(item: Tool): string | undefined {
  if (item.name !== 'bash') return
  if (typeof item.input === 'string') return item.input
  if (!item.input || typeof item.input !== 'object') return
  const command = (item.input as Record<string, unknown>).command
  if (typeof command === 'string') return command
}

export function processToolPurpose(item: Tool): string | undefined {
  if (item.name !== 'bash' && item.name !== 'run_code') return
  if (!item.input || typeof item.input !== 'object') return
  const input = item.input as Record<string, unknown>
  for (const value of [input.description, input.title]) {
    if (typeof value !== 'string' || !value.trim()) continue
    const title = value.trim().replace(/\s+/g, ' ')
    return title.length > 160 ? `${title.slice(0, 159)}…` : title
  }
}

export interface ResponseProcess {
  turnId: string
  beforeIndex: number
  afterRequest: boolean
  itemIds: string[]
  thinkingTurnIds: string[]
  agentTurnIds: string[]
  entries: ProcessEntry[]
  provider?: string | undefined
  model?: string | undefined
  timing: Turn['responseTiming']
  hasAnswer: boolean
  complete: boolean
  latest: boolean
  awaitingInput: boolean
  stopped: boolean
  failed: number
  failedRun: boolean
}

/** Outcomes and interactive cards stay in the outer transcript, independently of the disclosure. */
export function responseProcesses(items: readonly TranscriptItem[]): ResponseProcess[] {
  const result: ResponseProcess[] = []
  const indices = new Map(items.map((item, index) => [item, index]))
  const positionOf = (item: TranscriptItem) => indices.get(item)!
  let start = 0
  let request: Turn | undefined

  const collect = (end: number) => {
    const slice = items.slice(start, end)
    const turns = slice.filter((item): item is Turn => item.type === 'turn' && item.who === 'agent')
    const tools = slice.filter((item): item is Tool => item.type === 'tool')
    const timing = request?.responseTiming
    const failedRun = slice.some(item => item.type === 'notice' && item.failed === true)
    const latestPlan = slice.findLast(item => item.type === 'plan')
    const awaitingInput = latestPlan?.type === 'plan' && latestPlan.status === 'proposed'
      || slice.some(item => item.type === 'question' && item.state === 'pending')
    if (!turns.length && !tools.length && !timing && !failedRun && !awaitingInput) return

    const first = slice.find(item => item.type === 'tool' || item.type === 'turn' && item.who === 'agent')
    const firstPosition = first ? positionOf(first) : start
    const beforeIndex = timing && request ? positionOf(request) : firstPosition
    const orderedTools = new Map(tools.map(tool => [tool.id, tool]))
    const pending: { position: number; order: number; entry: ProcessEntry }[] = []
    for (const tool of tools) pending.push({ position: positionOf(tool), order: 1, entry: { kind: 'tool', item: tool } })
    for (const turn of turns) {
      if (turn.progress && turn.text.trim()) {
        pending.push({ position: positionOf(turn), order: Number.MAX_SAFE_INTEGER, entry: { kind: 'progress', id: turn.id, text: turn.text } })
      }
      if (!turn.thinking) continue
      const fragments = turn.thinkingSegments?.length ? turn.thinkingSegments : [{ text: turn.thinking }]
      fragments.forEach((fragment, index) => {
        const anchor = fragment.afterToolCallId ? orderedTools.get(fragment.afterToolCallId) : undefined
        const position = anchor ? positionOf(anchor) + 0.5
          : turn.thinkingSegments && !fragment.afterToolCallId ? firstPosition - 0.5 : positionOf(turn)
        const active = !turn.final && Boolean(turn.thinkingActive ?? (!turn.text && turn.thinkingMs === undefined))
        pending.push({ position, order: index + 2, entry: {
          kind: 'thought', id: `${turn.id}:${index}`, turnId: turn.id, text: fragment.text,
          active: active && index === fragments.length - 1,
        } })
      })
    }
    const last = turns.at(-1)
    const running = tools.some(tool => tool.status === 'running')
    const stopped = Boolean(tools.at(-1)?.interrupted && !running && !last?.thinkingActive)
    const latest = end === items.length
    const complete = !latest || (timing
      ? timing.endedAt !== undefined
      : failedRun || stopped || Boolean(last?.final && !last.thinkingActive && !running))
    result.push({
      turnId: request?.id ?? 'history',
      beforeIndex,
      afterRequest: timing !== undefined && request !== undefined,
      itemIds: [...tools.map(tool => tool.id), ...turns.filter(turn => turn.progress).map(turn => turn.id)],
      thinkingTurnIds: turns.filter(turn => turn.thinking).map(turn => turn.id),
      agentTurnIds: turns.map(turn => turn.id),
      entries: pending.sort((a, b) => a.position - b.position || a.order - b.order).map(item => item.entry),
      provider: turns[0]?.by ?? timing?.provider,
      model: turns[0]?.model ?? (turns[0]?.by && turns[0].by !== timing?.provider ? undefined : timing?.model),
      hasAnswer: Boolean(last && !last.progress && last.text.trim()),
      timing, complete, latest, awaitingInput, stopped, failedRun,
      failed: tools.filter(tool => tool.status === 'error' && !tool.interrupted).length,
    })
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!
    if (item.type !== 'turn' || item.who !== 'user') continue
    collect(i)
    start = i + 1
    request = item
  }
  collect(items.length)
  return result
}

const fileTools = new Set(['read', 'read_file', 'edit', 'edit_file', 'write', 'write_file'])

/** Only link structured file arguments and literal paths in simple interpreter invocations. */
export function processToolFile(item: Tool, workspace?: string): string | undefined {
  if (!item.input || typeof item.input !== 'object') return
  const input = item.input as Record<string, unknown>
  let path: unknown
  if (fileTools.has(item.name)) {
    path = input.path ?? input.file_path
  } else if (item.name === 'bash' && typeof input.command === 'string') {
    const literal = input.command.match(/^\s*(?:Rscript|python(?:3(?:\.\d+)?)?)\s+(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s;&|<>]+))(?=\s|$)/)
    const script = literal?.[1] ?? literal?.[2] ?? literal?.[3]
    if (script && !/^[-~]/.test(script) && !/[$`\\]/.test(script) && /\.(?:r|py)$/i.test(script)) path = script
  }
  if (typeof path !== 'string' || !path.trim() || /[\x00-\x1f]/.test(path)) return
  const relative = isAbsoluteFilePath(path) ? (workspace ? relativeFilePath(workspace, path) : undefined) : path
  if (!relative || relative.split(/[\\/]/).includes('..') || /^(?:~|[a-z][a-z\d+.-]*:)/i.test(relative)) return
  return relative
}
