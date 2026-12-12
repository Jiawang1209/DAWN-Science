import { EditorState, type Extension } from '@codemirror/state'
import {
  EditorView,
  showTooltip,
  Decoration,
  ViewPlugin,
  hoverTooltip,
  type ViewUpdate,
  type DecorationSet,
} from '@codemirror/view'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import type { CompletionContext } from '@codemirror/autocomplete'
import type { VariableRow } from './panels.js'
import { t, tf } from './i18n/index.js'

export function fieldContext(state: EditorState, pos: number, language: string) {
  const text = state.sliceDoc(Math.max(state.doc.lineAt(pos).from, pos - 256), pos)
  const match =
    language === 'R' ? /([\w.]+)(\$|::)([\w.]*)$/.exec(text) : /([\w]+)(\[["']|\.)([^"'\[\]\s.]*)$/.exec(text)
  if (!match) return
  const from = pos - match[3]!.length
  const node = syntaxTree(state).resolveInner(from - match[2]!.length, -1)
  if (/comment|string/i.test(node.name)) return
  return { name: match[1]!, op: match[2]!, from }
}

export function objectSource(language: string, load: (symbol?:string) => Promise<readonly VariableRow[]>) {
  return async (context: CompletionContext) => {
    const { state, pos } = context
    const field = fieldContext(state, pos, language)
    if (!field && !context.explicit) return null
    if (!field && /comment|string/i.test(syntaxTree(state).resolveInner(pos, -1).name)) return null
    const rows = await load(field?.op==='::'?undefined:field?.name)
    if (context.aborted) return null
    if (field) {
      const row = rows.find((r) => r.name === field.name && (field.op === '::') === (r.type === 'package'))
      if (!row?.members?.length) return null
      const quote = field.op.startsWith('[') ? field.op[1] : undefined
      const end = state.sliceDoc(pos, pos + 2)
      const close = quote && !end.startsWith(quote) && (!end || end.startsWith(']')) ? quote + (end ? '' : ']') : ''
      const options = row.members
        .filter((n) => n && !/[\r\n]/.test(n) && (field.op !== '.' || /^\w+$/.test(n)))
        .map((label) => ({
          label,
          detail: field.name,
          type: 'property',
          apply: quote
            ? label.replaceAll('\\', '\\\\').replaceAll(quote, '\\' + quote) + close
            : language === 'R' && !/^[\p{L}.][\p{L}\d_.]*$/u.test(label)
              ? '`' + label.replaceAll('`', '\\`') + '`'
              : label,
        }))
      return { from: field.from, options }
    }
    const word = context.matchBefore(/[\w.]+/)
    return {
      from: word?.from ?? pos,
      options: rows.map((r) => ({ label: r.name, type: 'variable', detail: r.type, info: r.preview })),
    }
  }
}

// A complete R statement ends only at a balanced line without a continuation operator.
export function rStatements(state: EditorState) {
  const { doc } = state
  const ranges: { from: number; to: number }[] = []
  const stack: string[] = []
  let from = -1,
    quote = '',
    error = -1
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n)
    let end = ''
    for (let i = 0; i < line.length; i++) {
      const c = line.text[i]!
      if (quote) {
        if (c === '\\') i++
        else if (c === quote) {
          quote = ''
          end += 'x'
        }
        continue
      }
      if (c === '#') break
      if (/\s/.test(c)) continue
      if (from < 0) from = line.from
      if (c === '"' || c === "'" || c === '`') {
        quote = c
        continue
      }
      const index = '([{'.indexOf(c)
      if (index >= 0) stack.push(')]}'[index]!)
      if (')]}'.includes(c) && stack.pop() !== c) {
        error = line.from + i
        break
      }
      end += c
    }
    if (error >= 0) break
    if (
      from >= 0 &&
      end &&
      !quote &&
      !stack.length &&
      !/[+*/^=<>~|&$:@!%,-]$/.test(end) &&
      !/(?:^if|^for|^while|function)\([^()]*\)$/.test(end)
    ) {
      ranges.push({ from, to: line.to })
      from = -1
    }
  }
  return { ranges, error: error < 0 ? from : error }
}

export function smartRange(state: EditorState, language: string) {
  const {
    doc,
    selection: { main },
  } = state
  const line = doc.lineAt(main.head)
  const fail = () => new Error(t("无法确认完整表达式，请手动选择要运行的代码"))
  let { from, to } = main
  if (main.empty) {
    if (!line.text.trim() || line.text.trimStart().startsWith('#')) throw fail()
    if (language === 'python') {
      const tree = ensureSyntaxTree(state, doc.length, 80)
      if (!tree) throw fail()
      let node = tree.resolveInner(line.from + line.text.search(/\S/), 1)
      while (node.parent?.parent) node = node.parent
      if (!node.parent || node.type.isError || node.name === 'Comment') throw fail()
      let invalid = false
      tree.iterate({
        from: node.from,
        to: node.to,
        enter(n) {
          if (n.type.isError) invalid = true
        },
      })
      if (invalid) throw fail()
      from = node.from
      to = node.to
      while (to > from && doc.lineAt(to).from === to) to--
    } else {
      const range = rStatements(state).ranges.find((r) => r.from <= main.head && main.head <= r.to)
      if (!range) throw fail()
      from = range.from
      to = range.to
    }
  }
  const toLine = doc.lineAt(Math.max(from, to - 1)).number
  let next = toLine + 1
  while (next <= doc.lines && /^\s*(?:#|$)/.test(doc.line(next).text)) next++
  return {
    range: { from, to, text: state.sliceDoc(from, to), fromLine: doc.lineAt(from).number, toLine },
    next: next > doc.lines ? doc.length : doc.line(next).from,
  }
}

export function syntaxProblems(state: EditorState, language: string) {
  if (state.doc.length > 150000) return []
  if (language === 'R') {
    const { error } = rStatements(state)
    return error < 0 ? [] : [error]
  }
  const issues: number[] = []
  ensureSyntaxTree(state, state.doc.length, 12)?.iterate({
    enter(n) {
      if (n.type.isError && issues.length < 40) issues.push(n.from)
    },
  })
  return issues
}

// A unique identifier used as the sole argument of print has no local declaration.
// This hint deliberately makes no claim about the contents of a live kernel.
export function loneNames(state: EditorState, language: string) {
  const missing: number[] = []
  if (state.doc.length > 50000) return missing
  const text = state.sliceDoc()
  const seen = new Map<string, number>()
  for (const [name] of text.matchAll(/[\p{L}_][\p{L}_\d.]*/gu)) seen.set(name, (seen.get(name) ?? 0) + 1)
  for (const m of text.matchAll(/^[ \t]*print\(\s*([a-zA-Z_]\w*)\s*\)/gm)) {
    if (seen.get(m[1]!) !== 1 || /^(True|False|None|TRUE|FALSE|NA|NULL|Inf|NaN|pi|T|F)$/.test(m[1]!)) continue
    const pos = m.index + m[0].indexOf('print')
    const node = syntaxTree(state).resolveInner(pos, 1)
    if (/comment|string/i.test(node.name) || !['python', 'R'].includes(language)) continue
    missing.push(state.doc.lineAt(pos).from)
    if (missing.length === 20) break
  }
  return missing
}

const signatures = new WeakMap<EditorState['doc'], Map<string, string>>()
export function callSignature(state: EditorState, language: string) {
  const { head, empty } = state.selection.main
  if (!empty || state.doc.length > 50000) return
  const prefix = state.sliceDoc(Math.max(state.doc.lineAt(head).from, head - 256), head)
  const call = /(?:^|[^\w.])([A-Za-z_]\w*)\([^()]*$/.exec(prefix)
  if (!call || /comment|string/i.test(syntaxTree(state).resolveInner(head, -1).name)) return
  let defs = signatures.get(state.doc)
  if (!defs) {
    defs = new Map()
    const pattern =
      language === 'R'
        ? /^\s*([\w.]+)\s*(?:<-|=)\s*function\s*(\([^()\n]{0,180}\))/gm
        : /^\s*(?:async\s+)?def\s+(\w+)\s*(\([^()\n]{0,180}\))/gm
    for (const m of state.sliceDoc().matchAll(pattern)) defs.set(m[1]!, m[1]! + m[2]!)
    signatures.set(state.doc, defs)
  }
  return defs.get(call[1]!)
}

export function intelligence(language: string, load: (symbol?:string) => Promise<readonly VariableRow[]>): Extension {
  if (!['python', 'R'].includes(language)) return []
  const source = objectSource(language, load)
  return [
    ...(language === 'python' ? [EditorState.languageData.of(() => [{ autocomplete: source }])] : []),
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet = Decoration.none
        timer: ReturnType<typeof setTimeout> | undefined
        constructor(readonly view: EditorView) {
          this.schedule()
        }
        update(u: ViewUpdate) {
          if (u.docChanged) this.schedule()
        }
        schedule() {
          clearTimeout(this.timer)
          this.decorations = Decoration.none
          this.timer = setTimeout(() => {
            const { state } = this.view
            const starts = new Set(syntaxProblems(state, language).map((i) => state.doc.lineAt(i).from))
            this.decorations = Decoration.set(
              [
                ...loneNames(state, language)
                  .filter((p) => !starts.has(p))
                  .map((p) =>
                    Decoration.line({
                      class: 'code-syntax-warning',
                      attributes: { title: t("当前稿未找到定义，请确认内核中已有此名称") },
                    }).range(p),
                  ),
                ...[...starts].map((p) =>
                  Decoration.line({
                    class: 'code-syntax-warning',
                    attributes: { title: t("可能存在语法错误或未闭合表达式") },
                  }).range(p),
                ),
              ],
              true,
            )
            this.view.dispatch({})
          }, 450)
        }
        destroy() {
          clearTimeout(this.timer)
        }
      },
      { decorations: (v) => v.decorations },
    ),
    showTooltip.compute(['doc', 'selection'], (state) => {
      const label = callSignature(state, language)
      if (!label) return null
      return {
        pos: state.selection.main.head,
        above: true,
        create() {
          const dom = document.createElement('code')
          dom.textContent = label
          return { dom }
        },
      }
    }),
    hoverTooltip(
      async (view, pos) => {
        const state = view.state
        const word = state.wordAt(pos)
        if (!word || /comment|string/i.test(syntaxTree(state).resolveInner(word.from, 1).name)) return null
        const name = state.sliceDoc(word.from, word.to)
        const row = (await load(name)).find((r) => r.name === name)
        if (view.state.doc !== state.doc || !row) return null
        return {
          pos: word.from,
          end: word.to,
          create() {
            const dom = document.createElement('div')
            dom.className = 'code-object-preview'
            dom.textContent = [
              tf("内核对象 · {0}", name),
              row.type,
              row.dimensions,
              row.preview + (row.previewTruncated ? '…' : ''),
            ]
              .filter(Boolean)
              .join('\n')
            return { dom }
          },
        }
      },
      { hoverTime: 500 },
    ),
  ]
}
