import { Prec, StateEffect, StateField } from '@codemirror/state'
import { closeCompletion } from '@codemirror/autocomplete'
import { Decoration, EditorView, keymap, WidgetType } from '@codemirror/view'
import { unfence } from './code-revisions.js'
import { t } from './i18n/index.js'

class Suggestion extends WidgetType {
  constructor(readonly text: string) { super() }
  toDOM() {
    const span = document.createElement('span')
    span.className = 'code-ghost'
    span.textContent = this.text
    span.setAttribute('aria-hidden', 'true')
    return span
  }
}
const show = StateEffect.define<string>()
const ghost = StateField.define<string>({
  create: () => '',
  update(value, tr) {
    if (tr.docChanged || tr.selection) return ''
    return tr.effects.find(e => e.is(show))?.value ?? value
  },
  provide: field => EditorView.decorations.compute([field, 'selection'], state => {
    const text = state.field(field)
    return text ? Decoration.set([Decoration.widget({ widget: new Suggestion(text), side: 1 }).range(state.selection.main.head)]) : Decoration.none
  }),
})

export function inlineExtension(request: () => void, cancel: () => void) {
  return [ghost, Prec.highest(keymap.of([
    { key: 'Alt-/', run(view) { if (!view.composing) request(); return true } },
    { key: 'Escape', run(view) {
      cancel()
      if (!view.state.field(ghost)) return false
      view.dispatch({ effects: show.of('') })
      return true
    } },
    { key: 'Tab', run(view) {
      const value = view.state.field(ghost)
      if (!value || view.composing || view.state.readOnly) return false
      view.dispatch({ ...view.state.replaceSelection(value), userEvent: 'input.complete', scrollIntoView: true })
      return true
    } },
  ]))]
}

export async function requestInline(view: EditorView, language: string, ask: (payload: unknown) => Promise<string>, current: () => boolean) {
  const { doc, selection } = view.state
  const pos = selection.main.head
  if (view.composing || !selection.main.empty || selection.ranges.length !== 1) return
  const prefix = doc.sliceString(Math.max(0, pos - 4000), pos)
  const suffix = doc.sliceString(pos, Math.min(doc.length, pos + 1200))
  const raw = await ask({ language, prefix, suffix })
  if (!current() || !view.hasFocus || view.composing || doc !== view.state.doc || !selection.eq(view.state.selection)) return
  const text = unfence(raw).split(/\r?\n/)[0]!.slice(0, 500)
  if (!text.trim() || suffix.startsWith(text) || text.startsWith('```')) throw new Error(t("没有新的行内建议"))
  closeCompletion(view)
  view.dispatch({ effects: show.of(text) })
}
