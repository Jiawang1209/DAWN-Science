import { stripAnsi } from './ansi.js'
import { ensureSyntaxTree, matchBrackets } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import type { Cell } from '../protocol/notebook-cells.js'
import type { CodeDocument } from './state/code-editor.js'
import { t } from './i18n/index.js'

export interface SymbolRange { name: string; line: number; end: number; kind: 'function' | 'variable' | 'section' | 'class' }
export function outline(state: EditorState, language: string) {
  const { doc } = state
  const tree = ensureSyntaxTree(state, doc.length, 100)
  if (!tree) throw new Error(t("脚本仍在解析，请稍后重试"))
  const symbols: SymbolRange[] = []
  const python = language === 'python'
  if (python) tree.iterate({ enter(n) {
    if (n.name !== 'FunctionDefinition' && n.name !== 'ClassDefinition' && n.name !== 'AssignStatement') return
    const name = n.node.getChild('VariableName')
    if (!name) return
    const start = n.node.parent?.name === 'DecoratedStatement' ? n.node.parent.from : n.from
    symbols.push({ name: doc.sliceString(name.from, name.to), line: doc.lineAt(start).number,
      end: doc.lineAt(Math.max(start, n.to - 1)).number, kind: n.name === 'AssignStatement' ? 'variable' : n.name === 'ClassDefinition' ? 'class' : 'function' })
  } })
  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i)
    const offset = line.text.search(/\S/)
    if (offset < 0) continue
    const node = tree.resolveInner(line.from + offset, 1)
    if (/string/i.test(node.name)) continue
    if (/^\s*#\s*%%/.test(line.text) || (language === 'R' && /^\s*#.*-{4,}\s*$/.test(line.text))) {
      symbols.push({ name: line.text.trim(), line: i, end: i, kind: 'section' })
    }
    if (language !== 'R') continue
    const found = /^\s*([\p{L}_.][\p{L}_.\d]*)\s*(?:<-|=(?!=))\s*(function\s*\()?/u.exec(line.text)
    if (!found) continue
    const symbol: SymbolRange = { name: found[1]!, line: i, end: i, kind: 'variable' }
    if (found[2]) {
      const args = matchBrackets(state, line.from + found[0].lastIndexOf('('), 1)
      if (args?.matched && args.end) {
        const rest = doc.sliceString(args.end.to, args.end.to + 2048)
        const brace = /^\s*\{/.exec(rest)
        const match = brace && matchBrackets(state, args.end.to + brace[0].length - 1, 1)
        if (match?.matched && match.end) {
          symbol.end = doc.lineAt(match.end.from).number
          symbol.kind = 'function'
        }
      }
    }
    symbols.push(symbol)
  }
  return symbols.sort((a, b) => a.line - b.line)
}

export function executionRange(state: EditorState, language: string, kind: 'line' | 'function' | 'section') {
  const { doc } = state
  const cursor = doc.lineAt(state.selection.main.head).number
  let first = cursor, last = cursor
  if (kind === 'function') {
    const fn = outline(state, language).filter(s => s.kind === 'function' && s.line <= cursor && s.end >= cursor).at(-1)
    if (!fn) throw new Error(t("请把光标放在完整函数内，或手动选择代码"))
    first = fn.line
    last = fn.end
  }
  if (kind === 'section') {
    const markers = outline(state, language).filter(s => s.kind === 'section')
    if (!markers.length) throw new Error(t("请先用 # %% 分隔代码段"))
    first = (markers.filter(s => s.line <= cursor).at(-1)?.line ?? 0) + 1
    last = (markers.find(s => s.line > cursor)?.line ?? doc.lines + 1) - 1
    if (last < first) throw new Error(t("没有可运行的代码"))
  }
  const from = doc.line(first).from, to = doc.line(last).to
  const text = state.sliceDoc(from, to)
  if (!text.trim()) throw new Error(t("没有可运行的代码"))
  return { from, to, text, fromLine: first, toLine: last }
}

export function kernelIssue(doc: CodeDocument, cell?: Cell) {
  const run = doc.lastRun
  if (!run || run.snapshot !== doc.text || cell?.id !== run.cellId || cell?.interrupted) return
  const error = cell?.outputs.find(item => item.output.kind === 'error')?.output
  if (error?.kind !== 'error' || error.ename === 'KeyboardInterrupt') return
  const trace = stripAnsi(error.traceback.join('\n'))
  const match = /(?:Cell In\[\d+\], line |<ipython-input[^>]*>["']?, line |<string>["']?, line |<text>:|--+>\s*)(\d+)/i.exec(trace + '\n' + error.evalue)
  const relative = !run.code.includes('\n') ? 1 : Number(match?.[1])
  const line = relative > 0 && relative <= run.code.split('\n').length ? relative + (run.firstLine ?? 1) - 1 : undefined
  return { message: stripAnsi(error.ename + ': ' + error.evalue).slice(0, 2000), line }
}

// A single missing column in pandas or dplyr. Ignore ambiguous multi-column errors.
export function missingName(error: string) {
  const column = /KeyError:\s*["']?\[['"]([^'"\n]{1,64})['"]\] not in index/i.exec(error)
    ?? /Column [`‘'"]([^`’'"\n]{1,64})[`’'"] (?:doesn['’]t exist|does not exist|not found)/i.exec(error)
  if (column) return { key: column[1]!, kind: 'column' }
  const match = /(KeyError|NameError|object|对象)[^'“‘"]{0,35}['“‘"]([^'’”"\n]{2,64})['’”"]/i.exec(error)
  if (!match || match[2]!.startsWith('[')) return
  const type = match[1]!.toLowerCase()
  return { key: match[2]!, kind: type === 'keyerror' ? 'column' : type === 'nameerror' ? 'variable' : 'either' }
}

export function nearNames(error: string, rows: readonly { name: string; members?: readonly string[] }[]) {
  const missing = missingName(error)
  if (!missing) return []
  const key = missing.key.toLowerCase()
  const hints = new Set<string>()
  function offer(name: string) {
    if (name === missing!.key || Math.abs(name.length - key.length) > 1) return
    const s = name.toLowerCase()
    let i = 0
    while (i < s.length && s[i] === key[i]) i++
    const swapped = s.length === key.length && s[i] === key[i + 1] && s[i + 1] === key[i] &&
      s.slice(i + 2) === key.slice(i + 2)
    if (swapped || s.slice(i + Number(s.length >= key.length)) === key.slice(i + Number(key.length >= s.length)))
      hints.add(name)
  }
  for (const row of rows) {
    if (missing.kind !== 'column') offer(row.name)
    if (hints.size === 3) break
    if (missing.kind !== 'variable') for (const member of row.members ?? []) {
      offer(member)
      if (hints.size === 3) return [...hints]
    }
  }
  return [...hints]
}
