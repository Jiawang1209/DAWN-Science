import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Button } from '../primitives.js'
import { LiteratureIcon, 返回图标 } from '../icons.js'
import { TopbarNavigation } from '../topbar-navigation.js'
import { ShortcutPanel } from '../shortcut-panel.js'
import { resolveWorkbenchLayout } from '../workbench-layout.js'
import { StudyLayoutMenu, useSessionLayout, type StudyLayoutAction } from '../session-layout.js'
import type { SessionPane } from '../session-layout-model.js'
import { SideSash } from '../sash.js'
import { ButtonHintLayer } from '../topbar.js'
import { DiscussionSlot } from './discussion-tools.js'
import { AnswerPreview } from './discussion-results.js'
import { x } from './common.js'

/** Geometry belongs to the literature window. Never write the analysis sidebar preferences. */
function useWidth(key: string, fallback: number, min: number, max: number) {
  const [preferred, set] = useState(() => Number(localStorage.getItem(key)) || undefined)
  const width = Math.max(min, Math.min(max, preferred ?? fallback))
  return {
    width,
    min,
    max,
    onResize(px: number, phase: 'drag' | 'commit') {
      set(px)
      if (phase === 'commit') localStorage.setItem(key, String(px))
    },
    onReset() {
      set(undefined)
      localStorage.removeItem(key)
    },
  }
}

type Props = {
  navigation: ReactNode
  actions: ReactNode
  toolsSlot: HTMLDivElement | null
  preview: React.ContextType<typeof AnswerPreview>
  rail: ReactNode
  railHidden: boolean
  primary: 'library' | 'reader' | undefined
  collection: ReactNode
  arrange: (action: StudyLayoutAction) => void
  children: ReactNode
  title: string
  onBack: () => void
  onHome: () => void
}
export function StudyLayout({ navigation, actions, rail, railHidden, primary, collection, arrange, toolsSlot, preview, children, title, onBack, onHome }: Props) {
  const [viewport, resize] = useState(window.innerWidth)
  const [collapsed, collapse] = useState(() => localStorage.getItem('study.nav.collapsed') === '1')
  const [drawer, reveal] = useState(false)
  // This standalone window also hosts menus rendered through portals.
  const hintRoot = useRef<HTMLElement>(document.body)
  const [shortcutsOpen, showShortcuts] = useState(false)
  const shortcuts = useRef<HTMLButtonElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const navigationRef = useRef<HTMLDivElement>(null)
  const visible: SessionPane[] = []
  if (!collapsed) visible.push('sidebar')
  if (!railHidden) visible.push('discussion')
  if (primary) visible.push(primary)
  if (collection) visible.push('library')
  const layout = useSessionLayout(!!primary, viewport, visible, 'study')
  const compact = !layout.active && viewport < 1040
  const shown = compact ? drawer : !collapsed
  function setSidebar(hidden: boolean) {
    localStorage.setItem('study.nav.collapsed', hidden ? '1' : '0')
    collapse(hidden)
  }
  function configure(action: StudyLayoutAction) {
    layout.change(action === 'reset' ? undefined : layout.layout)
    if (action === 'sidebar') { setSidebar(!collapsed); return }
    if (action === 'reset' || action === 'both' || action === 'focus') setSidebar(action === 'focus')
    arrange(action)
  }
  const backLabel = x('返回主窗口', 'Back to main window')
  const mode = x('文献模式', 'Literature mode')
  const side = useWidth(
    'study.nav.width',
    resolveWorkbenchLayout({ viewportWidth: viewport }).sidebarWidth,
    222,
    compact ? 380 : Math.min(420, viewport - 770),
  )
  const headerWidth = layout.active && layout.geometry.boxes.sidebar?.x === 0
    ? Math.min(layout.geometry.boxes.sidebar.width, 380) : side.width
  const space = viewport - (shown && !compact ? side.width + 8 : 0) - 24
  const middle = useWidth('study.chat.width', Math.round(space * 0.41), 300, Math.max(300, space - 432))
  const close = () => {
    reveal(false)
    toggle.current?.focus()
  }
  useEffect(() => {
    const update = () => resize(window.innerWidth)
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  useEffect(() => {
    reveal(false)
  }, [compact])
  useEffect(() => {
    const root = navigationRef.current
    if (!drawer || !root) return
    // A selected paper may be in a folded group. Escape still needs focus inside the drawer.
    const current = root.querySelector<HTMLButtonElement>('[aria-current="page"]')
    const fallback = root.querySelector<HTMLButtonElement>('.workspace-title')
    const target = current ?? fallback
    target?.focus()
  }, [drawer])
  return (
    <>
      <ButtonHintLayer root={hintRoot} className="study" />
      <header
        className="topbar study-top"
        data-sidebar-collapsed={!shown}
        style={{ '--dawn-sidebar-content-w': headerWidth + 'px' } as CSSProperties}
      >
        <TopbarNavigation
          back={
            <Button variant="ghost" size="icon" className="home-button" aria-label={backLabel} data-tooltip={backLabel}
              onClick={onBack}>
              <返回图标 />
            </Button>
          }
          brandHint={x('返回文献库', 'Back to library')}
          onBrand={() => { reveal(false); onHome() }}
          sidebarWidth={headerWidth}
          sidebarOpen={shown}
          sidebarId="study-navigation"
          sidebarRef={toggle}
          onToggleSidebar={() => {
            if (compact) reveal(!drawer)
            else setSidebar(!collapsed)
          }}
          shortcutsRef={shortcuts}
          shortcutsOpen={shortcutsOpen}
          onShortcuts={() => { reveal(false); showShortcuts(true) }}
        />
        <div className="topbar-conversation">
          <span className="study-mode-icon" role="img" aria-label={mode} data-hint-anchor data-tooltip={mode}>
            <LiteratureIcon className="conv-title-icon" />
          </span>
          <h1 className="conv-title" data-hint-anchor data-tooltip={title}>{title}</h1>
        </div>
        {primary && <StudyLayoutMenu layout={layout.layout} geometry={layout.geometry} change={layout.change} onAction={configure} />}
        {actions}
      </header>
      {shortcutsOpen && (
        <ShortcutPanel
          onClose={() => showShortcuts(false)}
          returnFocusRef={shortcuts}
          guide={{
            groups: mod => [
              { title: x('文献问答', 'Paper discussion'), rows: [
                { title: x('发送问题', 'Send question'), keys: 'Enter' },
                { title: x('输入换行', 'New line'), keys: 'Shift Enter' },
              ] },
              { title: x('精读', 'Reader'), rows: [
                { title: x('查找原文', 'Find in paper'), keys: mod + ' F', hint: x('焦点在阅读器内', 'With focus in the reader') },
                { title: x('上一页或下一页', 'Previous or next page'), keys: '← →', hint: x('焦点在 PDF 页面区域', 'With focus on the PDF viewport') },
              ] },
              { title: x('分栏布局', 'Layout'), rows: [
                { title: x('调整分栏宽度', 'Resize column'), keys: '← →' },
                { title: x('恢复默认宽度', 'Reset width'), keys: 'Enter' },
              ] },
            ],
            note: x('调整分栏前，先按 Tab 将焦点移到分隔线上。', 'Tab to a divider before resizing a column.'),
          }}
        />
      )}
      <div
        className="study-body"
        ref={layout.body}
        data-pane-layout={layout.active || undefined}
        data-short-panes={layout.active ? layout.geometry.short.join(' ') : undefined}
        data-wide-rows={layout.active ? layout.geometry.wideRows.join(' ') : undefined}
        style={layout.active ? layout.geometry.styles : undefined}
        data-compact={compact}
        onKeyDown={(event) => {
          if (compact && drawer && event.key === 'Escape' && !(event.target as Element).closest('[role="menu"]')) {
            event.preventDefault()
            close()
          }
        }}
      >
        {compact && drawer && <div className="study-shade" onClick={close} />}
        <div
          ref={navigationRef}
          className="study-navigation"
          id="study-navigation"
          hidden={!shown}
          style={layout.active ? undefined : { width: side.width }}
          onClick={(event) => {
            if (compact && (event.target as Element).closest('button:not([aria-expanded])')) close()
          }}
        >
          {navigation}
          {!compact && !layout.active && <SideSash attach="edge" {...side} />}
        </div>
        {rail && (
          <div id="study-discussion" className="study-middle" hidden={railHidden} style={layout.active ? undefined : { width: middle.width }} inert={compact && drawer}>
            {rail}
            {!layout.active && <SideSash attach="edge" label={x('调整文献会话宽度', 'Resize literature chat')} {...middle} />}
          </div>
        )}
        {layout.sashes}
        {collection && <div className="study-content" data-study-pane="library">{collection}</div>}
        <div className="study-content" data-study-pane={primary} inert={compact && drawer}>
          <DiscussionSlot.Provider value={toolsSlot}>
            <AnswerPreview.Provider value={preview}>{children}</AnswerPreview.Provider>
          </DiscussionSlot.Provider>
        </div>
      </div>
    </>
  )
}
