import { Decoration, ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { Text, type Range } from '@codemirror/state'
import { outline } from './code-navigation.js'

export function displayGuides(base: string | undefined, language: string) {
  const saved = base !== undefined && base.length < 500000 ? Text.of(base.split(/\r?\n/)) : undefined
  function draw(view: EditorView) {
    const { state } = view,
      { doc } = state,
      tree = syntaxTree(state)
    const marks: Range<Decoration>[] = []
    let budget = 4000
    for (const { from, to } of view.visibleRanges) {
      for (let i = doc.lineAt(from).number; i <= doc.lines && budget > 0; i++) {
        const line = doc.line(i)
        if (line.from > to) break
        if (line.length > 3000) continue
        if (saved && (i > saved.lines || saved.line(i).text !== line.text))
          marks.push(Decoration.line({ class: 'code-changed' }).range(line.from))
        const spaces = /^ +/.exec(line.text)?.[0].length ?? 0
        if (spaces >= state.tabSize)
          marks.push(
            Decoration.mark({ class: state.tabSize === 2 ? 'code-indent-two' : 'code-indent-four' }).range(
              line.from,
              line.from + spaces,
            ),
          )
        let level = 0
        for (const match of line.text.matchAll(/[()\[\]{}]/g)) {
          if (--budget <= 0) break
          const pos = line.from + match.index
          const node = tree.resolveInner(pos, 1)
          if (/string|comment/i.test(node.name)) continue
          const close = ')]}'.includes(match[0])
          if (close) level--
          marks.push(Decoration.mark({ class: 'code-bracket-' + (((level % 3) + 3) % 3) }).range(pos, pos + 1))
          if (!close) level++
        }
      }
    }
    return Decoration.set(marks, true)
  }
  return ViewPlugin.fromClass(
    class {
      decorations
      badge: HTMLElement
      timer?: ReturnType<typeof setTimeout>
      constructor(readonly view: EditorView) {
        this.decorations = draw(view)
        this.badge = document.createElement('span')
        this.badge.className = 'code-scope-hint'
        this.badge.hidden = true
        view.dom.appendChild(this.badge)
      }
      update(u: ViewUpdate) {
        if (!u.docChanged && !u.viewportChanged && syntaxTree(u.startState) === syntaxTree(u.state)) return
        this.decorations = draw(u.view)
        clearTimeout(this.timer)
        this.badge.hidden = true
        if (u.state.doc.length > 100000 || !u.view.viewport.from) return
        this.timer = setTimeout(() => {
          const state = this.view.state
          const n = state.doc.lineAt(this.view.lineBlockAtHeight(this.view.scrollDOM.scrollTop).from).number
          try {
            const fn = outline(state, language)
              .filter((f) => f.kind === 'function' && f.line < n && n <= f.end)
              .at(-1)
            if (fn) {
              this.badge.textContent = 'ƒ ' + fn.name
              this.badge.hidden = false
            }
          } catch {}
        }, 300)
      }
      destroy() {
        clearTimeout(this.timer)
        this.badge.remove()
      }
    },
    { decorations: (v) => v.decorations },
  )
}
