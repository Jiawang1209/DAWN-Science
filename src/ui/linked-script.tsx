import { scriptEditMarker } from './code-editor-ai.js'
import { $drafts } from './state/view.js'
import { useState } from 'react'
import { useStore } from '@nanostores/react'
import type { CodeEditorStore, EditorScope } from './state/code-editor.js'
import { Button } from './primitives.js'
import { t, tf } from './i18n/index.js'

/** Entering an editor is the intent signal; no extra association click is required. */
export function followEditorScript(store: CodeEditorStore, scopeKey: string) {
  const doc = store.current(scopeKey)
  if (!doc || doc.scope.kind !== 'native' || !doc.scope.sessionId) return
  store.linkScript(doc.id, doc.path ?? doc.draftPath ?? (doc.language === 'R' ? 'analysis.R' : doc.language === 'python' ? 'analysis.py' : 'script.txt'))
}

/** A late file read must not undo an explicit end of script mode. */
export async function openEditorFile(store: CodeEditorStore, scope: EditorScope, path: string, isCurrent: () => boolean): Promise<boolean> {
  const previousLink = store.$linkedScripts.get()[scope.key]
  const id = await store.openFile(scope, path)
  if (!isCurrent() || store.current(scope.key)?.id !== id || store.$linkedScripts.get()[scope.key] !== previousLink) return false
  followEditorScript(store, scope.key)
  return true
}

/** Association survives closing the editor; entering another script editor replaces its target. */
export function LinkedScript({ store, scopeKey, onOpen, onEnd, onCollapse, placement = 'editor' }: {
  store: CodeEditorStore
  scopeKey: string
  onOpen: () => void
  onEnd?: (() => void) | undefined
  onCollapse?: (() => void) | undefined
  placement?: 'editor' | 'header' | 'menu' | undefined
}) {
  const drafts = useStore($drafts)
  const requests = useStore(store.$editRequests)
  const links = useStore(store.$linkedScripts)
  const active = useStore(store.$active)
  const docs = useStore(store.$documents)
  const [error, setError] = useState<string>()
  const link = links[scopeKey]
  if (!link) return null
  const doc = docs[link.documentId]
  const draft = drafts[doc?.scope.sessionId ?? ''] ?? ''
  // A selection already in the composer wins over later focus changes.
  const pending = draft.includes('<!-- dawn-script-edit:') ? requests.find(r =>
    r.scopeKey === scopeKey && r.source !== 'linked' && draft.includes(scriptEditMarker(r.id))) : undefined
  const label = pending?.label ?? doc?.path ?? link.label
  const filename = label.split(/[\\/]/).pop() || t("未保存脚本")
  const targetId = pending?.documentId ?? link.documentId
  const collapse = active[scopeKey] === targetId ? onCollapse : undefined
  const action = (name: string) => collapse ? tf("收起关联脚本：{0}", name) : tf("打开关联脚本：{0}", name)
  const toggle = () => {
    setError(undefined)
    if (collapse) { collapse(); return }
    try {
      if (pending) store.activate(scopeKey, pending.documentId)
      else store.openLinkedScript(scopeKey)
      onOpen()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }
  const end = <Button variant="ghost" size="sm" onClick={() => { store.unlinkScript(scopeKey); setError(undefined); onEnd?.() }}>{t("结束脚本联动")}</Button>
  if (placement === 'menu') return end
  return <div className={`linked-script linked-script--${placement}`} aria-label={t("会话关联脚本")} aria-description={t("发送时附上最新草稿 · 直接修改可撤销")}>
    {placement === 'editor' ? <span>{t("正在修改")}</span> : null}
    <Button className="linked-script-file" variant="ghost" size={placement === 'header' ? 'icon' : 'inline'}
      aria-label={action(label)} data-tooltip={action(filename)} aria-expanded={placement === 'header' ? !!collapse : undefined}
      onClick={toggle}>
      <span className={collapse && !pending ? "sr-only" : undefined}>{filename}{pending ? ' · L' + pending.selection.fromLine : ''}</span>
      {placement === 'header' && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L12 5m2 6a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19"/>
      </svg>}
    </Button>
    {placement === 'editor' ? end : null}
    {error ? <p className="field-error" role="alert">{error}</p> : null}
  </div>
}
