import { useEffect, useRef, useState, type ReactNode } from 'react'
import rpIcon from '../../../packaging/icon.svg'
import { Button } from '../primitives.js'
import { 侧栏图标 } from '../icons.js'
import { SideSash } from '../sash.js'
import { ButtonHintLayer } from '../topbar.js'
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
  rail: ReactNode
  children: ReactNode
  onHome: () => void
}
export function StudyLayout({ navigation, actions, rail, children, onHome }: Props) {
  const [viewport, resize] = useState(window.innerWidth)
  const compact = viewport < 1040
  const [collapsed, collapse] = useState(() => localStorage.getItem('study.nav.collapsed') === '1')
  const [drawer, reveal] = useState(false)
  const header = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const navigationRef = useRef<HTMLDivElement>(null)
  const shown = compact ? drawer : !collapsed
  const label = shown ? x('收起侧边栏', 'Collapse sidebar') : x('展开侧边栏', 'Expand sidebar')
  const side = useWidth(
    'study.nav.width',
    Math.min(300, Math.round(viewport * 0.21)),
    222,
    compact ? 380 : Math.min(420, viewport - 770),
  )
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
    if (drawer) navigationRef.current?.querySelector<HTMLButtonElement>('[aria-current="page"]')?.focus()
  }, [drawer])
  return (
    <>
      <header ref={header} className="topbar study-top">
        <ButtonHintLayer root={header} className="study-top" />
        <div className="brand-stack">
          <Button variant="text" size="inline" className="brand" onClick={onHome}>
            <img className="brand-mark" src={rpIcon} alt="" />
            <span className="brand-name">DAWN Science</span>
          </Button>
          <Button
            ref={toggle}
            variant="ghost"
            size="icon"
            className="side-toggle"
            aria-expanded={shown}
            aria-label={label}
            data-tooltip={label}
            aria-controls="study-navigation"
            onClick={() => {
              if (compact) reveal(!drawer)
              else {
                localStorage.setItem('study.nav.collapsed', collapsed ? '0' : '1')
                collapse(!collapsed)
              }
            }}
          >
            <侧栏图标 />
          </Button>
        </div>
        <span className="study-mode-name">{x('文献模式', 'Literature')}</span>
        {actions}
      </header>
      <div
        className="study-body"
        data-compact={compact}
        onKeyDown={(event) => {
          if (compact && drawer && event.key === 'Escape') {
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
          style={{ width: side.width }}
          onClick={(event) => {
            if (compact && (event.target as Element).closest('button:not([aria-expanded])')) close()
          }}
        >
          <ButtonHintLayer root={navigationRef} className="study-navigation" />
          {navigation}
          {!compact && <SideSash attach="edge" {...side} />}
        </div>
        {rail && (
          <div className="study-middle" style={{ width: middle.width }} inert={compact && drawer}>
            {rail}
            <SideSash attach="edge" label={x('调整文献会话宽度', 'Resize literature chat')} {...middle} />
          </div>
        )}
        <div className="study-content" inert={compact && drawer}>
          {children}
        </div>
      </div>
    </>
  )
}
