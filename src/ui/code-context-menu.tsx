import { openSearchPanel } from '@codemirror/search'
import { Text } from '@codemirror/state'
import { useState, type ReactNode, type RefObject } from 'react'
import type { SelectionCommands } from './code-selection-actions.js'
import type { EditorView } from '@codemirror/view'
import { undo, redo, undoDepth, redoDepth, selectAll, isolateHistory } from '@codemirror/commands'
import { SessionMenu } from './session-menu-items.js'
import { Button } from './primitives.js'
import { t } from './i18n/index.js'

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
const mod = mac ? '⌘' : 'Ctrl+'

export function CodeContext({ editor, label, ask, generate, report, commands, runSelection, children }: {
  commands: RefObject<SelectionCommands|null> | undefined
  runSelection: (()=>void) | undefined
  editor: RefObject<EditorView | null>
  label: string
  generate: (() => void) | undefined
  ask: (() => void) | undefined
  report: (error: string) => void
  children: ReactNode
}) {
  const [menu, setMenu] = useState<{ view: EditorView; top: number; left: number }>()
  const close = () => setMenu(undefined)
  const content = (target: EventTarget) => target instanceof Node && editor.current?.contentDOM.contains(target)
  function open(point?: { x: number; y: number }) {
    const view = editor.current
    if (!view || view.composing) return
    view.focus()
    if (point) {
      const pos = view.posAtCoords(point)
      if (pos != null && !view.state.selection.ranges.some(r => pos >= r.from && pos <= r.to))
        view.dispatch({ selection: { anchor: pos } })
    }
    const rect = point ? null : view.coordsAtPos(view.state.selection.main.head)
    setMenu({ view, top: point?.y ?? rect?.bottom ?? 0, left: point?.x ?? rect?.left ?? 0 })
  }
  function renderMenu(view: EditorView) {
    if (!menu || view !== editor.current) return null
    const { selection, doc, readOnly } = view.state
    const selected = selection.ranges.some(r => !r.empty)
    const ai = selection.ranges.length === 1 && !readOnly
    const actions = selected && ai && commands?.current
    const first = doc.lineAt(selection.main.from).number
    const last = doc.lineAt(Math.max(selection.main.from, selection.main.to - 1)).number
    // Clipboard permission prompts may outlive the original selection or editor.
    const current = () => editor.current === view && view.hasFocus && !view.composing &&
      view.state.doc === doc && view.state.selection.eq(selection)
    function replace(text: string, userEvent: string) {
      if (!current() || view.state.readOnly) return
      view.dispatch({ ...view.state.replaceSelection(Text.of(text.split(/\r\n?|\n/))),
        annotations: isolateHistory.of('full'), userEvent, scrollIntoView: true })
    }
    async function copy(cut: boolean) {
      await navigator.clipboard.writeText(selection.ranges.map(r => view.state.sliceDoc(r.from, r.to)).join(view.state.lineBreak))
      if (cut) replace('', 'delete.cut')
    }
    const item = (name: string, action: () => unknown, disabled = false, shortcut?: string) =>
      <Button size="sm" variant="ghost" role="menuitem" aria-label={name} disabled={disabled} onClick={() => {
        close()
        view.focus()
        if (!current()) return
        void Promise.resolve(action()).catch(() => {
          if (current()) report(t("剪贴板操作失败，请检查权限或使用系统快捷键"))
        })
      }}>{name}{shortcut ? <span aria-hidden="true">{shortcut}</span> : null}</Button>
    return <SessionMenu label={t("代码操作")} position={menu} onClose={close} restoreFocus={() => view.focus()}>
      <div className="code-context-items">
        {ai && (selected ? ask || actions || runSelection : generate) ? <>
          <div className="code-context-source"><span title={label}>{label}</span> · L{first}{last === first ? '' : '–' + last}</div>
          {!selected && generate ? item(t("在此生成代码"), generate) : null}
          {actions && <>
            {item(t("改写选区"), actions.rewrite)}
            {item(t("解释代码"), actions.explain)}
            {item(t("优化选区"), actions.optimize)}
          </>}
          {selected && runSelection ? item(t("运行选区"),runSelection) : null}
          {selected && ask ? item(t("添加到对话"), ask, false, mod + "L") : null}
          <hr />
        </> : null}
        {item(t("撤销"), () => undo(view), !undoDepth(view.state) || readOnly, mod + 'Z')}
        {item(t("重做"), () => redo(view), !redoDepth(view.state) || readOnly, mac ? '⌘⇧Z' : 'Ctrl+Y')}
        <hr />
        {item(t("剪切"), () => copy(true), !selected || readOnly, mod + 'X')}
        {item(t("复制"), () => copy(false), !selected, mod + 'C')}
        {item(t("粘贴"), async () => {
          const text = await navigator.clipboard.readText()
          if (text) replace(text, 'input.paste')
        }, readOnly, mod + 'V')}
        {item(t("删除"), () => replace('', 'delete.selection'), !selected || readOnly)}
        <hr />
        {item(t("查找替换"), () => openSearchPanel(view), false, mod + 'F')}
        {item(t("全选"), () => selectAll(view), !doc.length, mod + 'A')}
      </div>
    </SessionMenu>
  }
  return <div className="code-context" onMouseDownCapture={e => {
    if (content(e.target) && (e.button === 2 || (mac && e.button === 0 && e.ctrlKey))) {
      e.preventDefault()
      e.stopPropagation()
    }
  }} onContextMenuCapture={e => {
    if (!content(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    open(e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : undefined)
  }} onKeyDownCapture={e => {
    if (content(e.target) && ask && !e.nativeEvent.isComposing && !e.altKey && !e.shiftKey &&
        (mac ? e.metaKey : e.ctrlKey) && e.key.toLowerCase() === 'l') {
      const view = editor.current
      if (view && !view.state.readOnly && !view.composing && !view.state.selection.main.empty) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) ask()
        return
      }
    }
    if (!content(e.target) || !(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) return
    e.preventDefault()
    e.stopPropagation()
    open()
  }}>
    {children}
    {menu && renderMenu(menu.view)}
  </div>
}
