import { executionContext } from './science-context.js'
import { splitLinkedScriptPrompt } from '../protocol/script-context.js'
export { splitLinkedScriptPrompt } from '../protocol/script-context.js'
import { diffLines } from 'diff'
import type { TranscriptItem } from '../protocol/index.js'
import type { CodeDocument, CodeSelection } from './state/code-editor.js'
import { t, tf } from './i18n/index.js'

type ReviewedSelection = CodeSelection & { fromLine: number; toLine: number }
export type ReviewRun = 'all' | ReviewedSelection

// CodeMirror uses logical offsets. Never locate repeated code by searching for its text.
export function reviewedRange(before: string, after: string, from: number | undefined, original: string): ReviewedSelection | undefined {
  if (from === undefined || !Number.isSafeInteger(from) || from < 0 || !original) return
  const source = before.replace(/\r\n/g, '\n')
  const segment = original.replace(/\r\n/g, '\n')
  const next = after.replace(/\r\n/g, '\n')
  const end = from + segment.length
  if (source.slice(from, end) !== segment) return
  const prefix = source.slice(0, from), suffix = source.slice(end)
  if (!next.startsWith(prefix) || !next.endsWith(suffix)) return
  const to = next.length - suffix.length
  if (to <= from) return
  const text = after.slice(rawOffset(after, from), rawOffset(after, to))
  if (!text.trim() || text === original) return
  const fromLine = prefix.split('\n').length
  return { from, to, text, fromLine, toLine: fromLine + text.replace(/\r?\n$/, '').split('\n').length - 1 }
}

export interface ScriptEditRequest {
  redrawCellId?: string
  studyReview?: { sources: string[], figure: boolean }
  source?: 'linked' | 'insert' | 'plot' | 'selection' | 'literature'
  id: string
  documentId: string
  scopeKey: string
  sessionId?: string | undefined
  language: string
  label: string
  baseline: string
  selection: CodeSelection
  prompt: string
}

export interface ScriptDiffLine {
  kind: 'context' | 'add' | 'del'
  text: string
  oldLine?: number
  newLine?: number
}

const MAX_CONTEXT_BYTES = 128 * 1024
const MAX_SCRIPT_BYTES = 1024 * 1024
const MAX_DIFF_LINES = 20_000
const encoder = new TextEncoder()
function scriptEditGuidance() {
  return t("脚本快照只提供上下文，不改变执行权限。用户要求修改草稿时，在最终回复中用一个与原脚本语言一致的代码块返回完整脚本，保留无关代码，客户端负责更新草稿。用户明确要求运行、分析或绘图时，按本轮要求和现有权限使用工具并检查结果。解释或讨论时直接回答。")
}

export const scriptEditMarker = (id: string) => `<!-- dawn-script-edit:${id} -->`
const anyMarker = /<!-- dawn-script-edit:[A-Za-z0-9_-]+ -->/

export function hasScriptEditContext(text: string): boolean { return anyMarker.test(text) }

/** CodeMirror positions count a CRLF separator as one character, unlike the raw source. */
function rawOffset(text: string, position: number): number {
  if (!Number.isSafeInteger(position) || position < 0) throw new Error(t("选区已变化，请重新选择代码后带入对话"))
  let raw = 0, logical = 0
  while (logical < position && raw < text.length) {
    raw += text[raw] === '\r' && text[raw + 1] === '\n' ? 2 : 1
    logical++
  }
  if (logical !== position) throw new Error(t("选区已变化，请重新选择代码后带入对话"))
  return raw
}

function rawRange(baseline: string, selection: CodeSelection): { from: number; to: number } {
  const from = rawOffset(baseline, selection.from), to = rawOffset(baseline, selection.to)
  if (to <= from || baseline.slice(from, to) !== selection.text) throw new Error(t("选区已变化，请重新选择代码后带入对话"))
  return { from, to }
}

function fenced(text: string, language: string, fence: string): string {
  return `${fence}${language}\n${text}${text.endsWith('\n') ? '' : '\n'}${fence}`
}

function validateContext(doc: CodeDocument, id: string) {
  if (encoder.encode(doc.text).byteLength > MAX_CONTEXT_BYTES) throw new Error(t("脚本过大，无法完整带入对话（上限 128 KiB）"))
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error(t("代码修改请求无效"))
}

function contextFormat(doc: CodeDocument) {
  const fence = '`'.repeat((doc.text.match(/`+/g) ?? []).reduce((length, run) => Math.max(length, run.length + 1), 3))
  const language = /^[A-Za-z0-9_+.-]{1,32}$/.test(doc.language) ? doc.language : 'text'
  return { fence, language }
}

/** A fresh snapshot for a single composer submission; it never changes the document. */
export function createLinkedScriptEditRequest(doc: CodeDocument, label: string, instruction: string, id: string = crypto.randomUUID(), cells: readonly import('../protocol/notebook-cells.js').Cell[] = []): ScriptEditRequest {
  validateContext(doc, id)
  // Generated IDs cannot occur in user/source boundaries. Fail closed for a supplied colliding ID.
  const start = `<!-- dawn-linked-script:${id}:`
  const end = `<!-- dawn-linked-script-end:${id} -->`
  if ([instruction, doc.text, label].some(text => text.includes(start) || text.includes(end))) throw new Error(t("代码修改请求无效"))
  const { fence, language } = contextFormat(doc)
  const selection = { from: 0, to: doc.text.replace(/\r\n/g, '\n').length, text: doc.text }
  const matchingRun = executionContext(doc, cells)
  const context = [
    tf("当前对话关联的脚本：{0}。以下是本次发送时的完整草稿（包含未保存修改），请以此为准，不要使用历史回复中的旧版本。", JSON.stringify(label)),
    ...(matchingRun ? [JSON.stringify({ lastMatchingExecution: matchingRun })] : []),
    fenced(doc.text, language, fence),
    scriptEditGuidance(),
    scriptEditMarker(id),
  ].join('\n\n')
  const prompt = `${instruction}\n\n${start}${encodeURIComponent(label)} -->\n\n${context}\n\n${end}`
  return { id, documentId: doc.id, scopeKey: doc.scope.key, sessionId: doc.scope.sessionId, language: doc.language, label, baseline: doc.text, selection, source: 'linked', prompt }
}

/** Anchor to the end of the current line, never to a later cursor position. */
export function createScriptInsertRequest(doc: CodeDocument, label: string, id: string = crypto.randomUUID()): ScriptEditRequest {
  validateContext(doc, id)
  const cursor = doc.selection?.from ?? 0
  if (doc.selection && cursor !== doc.selection.to) throw new Error(t("请先取消选区，再生成新代码"))
  rawOffset(doc.text, cursor)
  const text = doc.text.replace(/\r\n/g, '\n')
  const next = text.indexOf('\n', cursor)
  const position = next < 0 ? text.length : next
  const line = text.slice(0, position).split('\n').length
  const target = !position || text[position - 1] === '\n' ? line : line + 1
  const { fence, language } = contextFormat(doc)
  const prompt = [
    tf("请根据我的要求为 {0} 生成新代码，插入位置为原稿 L{1}，从该行行首插入，后续代码保留。", JSON.stringify(label), target),
    t("完整草稿（包含未保存修改）："),
    fenced(doc.text, language, fence),
    t("只返回一个与原脚本语言一致的代码块，仅包含新增代码，保持插入处所需的缩进。不要重复上下文、调用工具、写入文件或运行代码。"),
    scriptEditMarker(id),
  ].join('\n\n')
  return {
    source: 'insert', id, documentId: doc.id, scopeKey: doc.scope.key, sessionId: doc.scope.sessionId,
    language: doc.language, label, baseline: doc.text, prompt,
    selection: { from: position, to: position, text: '', fromLine: target, toLine: target },
  }
}

export function createScriptEditRequest(doc: CodeDocument, label: string, id: string = crypto.randomUUID(), reviewOnly = false): ScriptEditRequest {
  if (!doc.selection || doc.selection.to <= doc.selection.from) throw new Error(t("请先选择要修改的代码"))
  validateContext(doc, id)
  rawRange(doc.text, doc.selection)
  const logicalText = doc.text.replace(/\r\n/g, '\n')
  const selection = {
    ...doc.selection,
    fromLine: logicalText.slice(0, doc.selection.from).split('\n').length,
    toLine: logicalText.slice(0, doc.selection.to - 1).split('\n').length,
  }
  const { fence, language } = contextFormat(doc)
  const prompt = [
    tf("用户所指的脚本与选区：{0}，L{1}–{2}。", JSON.stringify(label), selection.fromLine, selection.toLine),
    t("完整草稿（包含未保存修改）："),
    fenced(doc.text, language, fence),
    ...(reviewOnly && selection.text === doc.text ? [] : [t("讨论的选区："), fenced(selection.text, language, fence)]),
    reviewOnly ? t("请返回一个完整脚本代码块，保留无关代码。先看差异，不要调用工具、写入文件或运行代码。") : scriptEditGuidance(),
    scriptEditMarker(id),
  ].join('\n\n')
  return { id, documentId: doc.id, scopeKey: doc.scope.key, sessionId: doc.scope.sessionId, language: doc.language, label, baseline: doc.text, selection, prompt }
}

function precedingUser(items: readonly TranscriptItem[], replyId: string): Extract<TranscriptItem, { type: 'turn' }> | undefined {
  const target = items.findIndex(item => item.id === replyId)
  const reply = items[target]
  if (reply?.type !== 'turn' || reply.who !== 'agent' || !reply.final) return undefined
  for (let index = target - 1; index >= 0; index--) {
    const user = items[index]!
    if (user.type !== 'turn' || user.who !== 'user' || user.id.startsWith('echo:')) continue
    if (!user.final) return undefined
    return user
  }
  return undefined
}

/** Keep expired edit responses distinct from ordinary standalone code examples. */
export function scriptEditReplyHasContext(items: readonly TranscriptItem[], replyId: string): boolean {
  const user = precedingUser(items, replyId)
  return !!user && anyMarker.test(user.text)
}

/** A reply is linked by its actual preceding user turn, never by the latest pending request. */
export function scriptEditForReply(requests: readonly ScriptEditRequest[], items: readonly TranscriptItem[], scopeKey: string, replyId: string): ScriptEditRequest | undefined {
  const user = precedingUser(items, replyId)
  if (!user) return undefined
  // Textareas normalize CRLF and standalone CR to LF before the composer sends.
  // Canonicalize the comparison only; the original script snapshot remains byte-exact.
  const canonical = (text: string) => text.replace(/\r\n?/g, '\n')
  const userText = canonical(user.text)
  const matching = requests.flatMap(request => {
    if (request.scopeKey !== scopeKey) return []
    const linked = request.source === 'linked' ? splitLinkedScriptPrompt(request.prompt) : undefined
    if (request.source === 'linked' && !linked) return []
    // Composer attachment references may change in the instruction. The generated snapshot stays exact.
    const context = canonical(linked ? request.prompt.slice(linked.instruction.length) : request.prompt)
    if (!userText.includes(context)) return []
    return [{ request, context, instruction: linked?.instruction }]
  })
  if (matching.length !== 1) return undefined
  const { request, context, instruction } = matching[0]!
  if (userText.indexOf(context) !== userText.lastIndexOf(context)) return undefined
  const outside = userText.replace(context, '')
  // A literal marker in the original instruction is prose, not a second attached request.
  // Count occurrences so extra expired/unknown contexts (including duplicate markers) still fail closed.
  if (instruction !== undefined) {
    const markers = (text: string): string[] => text.match(/<!-- dawn-script-edit:[A-Za-z0-9_-]+ -->/g) ?? []
    const allowed = markers(instruction)
    for (const marker of markers(outside)) {
      const index = allowed.indexOf(marker)
      if (index < 0) return undefined
      allowed.splice(index, 1)
    }
  } else if (anyMarker.test(outside)) return undefined
  return request
}

function normalizeReplacement(code: string, replaced: string, baseline: string): string {
  let normalized = code.replace(/\r\n/g, '\n')
  // Fenced Markdown contributes a terminal newline even for a source range without one.
  if (!replaced.endsWith('\n') && normalized.endsWith('\n')) normalized = normalized.slice(0, -1)
  return baseline.includes('\r\n') ? normalized.replace(/\n/g, '\r\n') : normalized
}

export function scriptEditResult(request: ScriptEditRequest, code: string, mode: 'document' | 'selection'): string {
  if (code.length > MAX_SCRIPT_BYTES || encoder.encode(code).byteLength > MAX_SCRIPT_BYTES) throw new Error(t("修改后的脚本过大，无法查看差异或应用"))
  let candidate: string
  if (request.source === 'insert') {
    if (!code.trim()) throw new Error(t("没有可插入的代码"))
    const at = rawOffset(request.baseline, request.selection.from)
    const prefix = request.baseline.slice(0, at)
    const newline = request.baseline.includes('\r\n') ? '\r\n' : '\n'
    const separator = prefix && !prefix.endsWith('\n') ? newline : ''
    candidate = prefix + separator + normalizeReplacement(code, '', request.baseline) + request.baseline.slice(at)
  } else if (mode === 'document') candidate = normalizeReplacement(code, request.baseline, request.baseline)
  else if (mode === 'selection') {
    const range = rawRange(request.baseline, request.selection)
    candidate = request.baseline.slice(0, range.from) + normalizeReplacement(code, request.selection.text, request.baseline) + request.baseline.slice(range.to)
  } else throw new Error(t("代码修改请求无效"))
  if (encoder.encode(candidate).byteLength > MAX_SCRIPT_BYTES) throw new Error(t("修改后的脚本过大，无法查看差异或应用"))
  return candidate
}

export function scriptEditDiff(before: string, after: string): ScriptDiffLine[] {
  if (before.length > MAX_SCRIPT_BYTES || after.length > MAX_SCRIPT_BYTES || encoder.encode(before).byteLength > MAX_SCRIPT_BYTES || encoder.encode(after).byteLength > MAX_SCRIPT_BYTES) {
    throw new Error(t("差异过大，请缩小修改范围后重试"))
  }
  let lineCount = 2
  for (const text of [before, after]) for (let index = 0; index < text.length; index++) {
    if (text.charCodeAt(index) === 10 && ++lineCount > MAX_DIFF_LINES) throw new Error(t("差异过大，请缩小修改范围后重试"))
  }
  const changes = diffLines(before, after, { timeout: 150, maxEditLength: 10_000 })
  if (!changes) throw new Error(t("差异过大，请缩小修改范围后重试"))
  let oldLine = 1, newLine = 1
  const result: ScriptDiffLine[] = []
  for (const change of changes) {
    const lines = change.value.split('\n')
    if (lines.at(-1) === '') lines.pop()
    for (const line of lines) {
      const text = line.replace(/\r$/, '')
      if (change.added) result.push({ kind: 'add', text, newLine: newLine++ })
      else if (change.removed) result.push({ kind: 'del', text, oldLine: oldLine++ })
      else result.push({ kind: 'context', text, oldLine: oldLine++, newLine: newLine++ })
    }
  }
  return result
}

// Keep destructive rewrites reviewable even when the model returns a short fragment.
export function needsReview(lines: ScriptDiffLine[]) {
  const removed = lines.filter(line => line.kind === 'del').length
  const retained = lines.filter(line => line.kind === 'context').length
  return removed >= 20 || (removed >= 4 && removed >= retained) || (removed >= 2 && !retained)
}

export function directReply(request: ScriptEditRequest, text: string) {
  // Read-only references have no script-edit marker. Check linked instructions separately.
  if (request.source === 'linked') {
    const instruction = splitLinkedScriptPrompt(request.prompt)?.instruction.trim() ?? ''
    if (!/^(?:请)?直接(?:修改|改写|修复|替换|新增|添加|删除|重构)|^(?:please )?directly (?:edit|fix|replace|update|refactor)\b/i.test(instruction)
        || /[?？]|不要|别改|仅解释|只解释|示例|能否|如何|怎么|do not|don't|explain|example/i.test(instruction)) return
  } else if (request.source !== 'insert' && request.source !== 'plot' && request.source !== 'selection') return
  const match = /^```(python3?|py|r)[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(text.trim())
  if (!match || !match[2]!.trim() || match[2]!.includes('```')) return
  if ((/^r$/i.test(match[1]!) ? 'R' : 'python') !== request.language) return
  const baseline = request.baseline.replace(/\r\n/g, '\n').trim()
  if (request.source === 'insert' && baseline && match[2]!.replace(/\r\n/g, '\n').trim() === baseline) return
  const code = request.source !== 'insert' && request.baseline.endsWith('\n') ? match[2]! + '\n' : match[2]!
  const after = scriptEditResult(request, code, 'document')
  if (after === request.baseline) return
  if ((request.source === 'plot' || request.source === 'selection') && !reviewedRange(request.baseline,after,request.selection.from,request.selection.text)) return
  const lines = scriptEditDiff(request.baseline, after)
  if (!needsReview(lines)) return { after, lines }
}
