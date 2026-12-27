import { useLayoutEffect, useRef } from 'react'
import { 关闭图标 } from '../icons.js'
import { Button } from '../primitives.js'
import { x } from './common.js'
import './paper-tabs.css'

interface Props {
  tabs: readonly { id: string; title: string }[]
  current: string
  select: (id: string) => void
  close: (id: string) => void
}

// The dock and the standalone window use the session tab appearance, with
// paper-specific commands. Never scroll the PDF or focus away from the draft.
export function PaperTabs({ tabs, current, select, close }: Props) {
  const strip = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const container = strip.current
    const active = container?.querySelector<HTMLElement>('[data-current=true]')
    if (!container || !active) return
    const reveal = () => {
      const bounds = container.getBoundingClientRect()
      const tab = active.getBoundingClientRect()
      if (tab.left < bounds.left) container.scrollLeft += tab.left - bounds.left
      else if (tab.right > bounds.right) container.scrollLeft += tab.right - bounds.right
    }
    reveal()
    const resize = new ResizeObserver(reveal)
    resize.observe(container)
    return () => resize.disconnect()
  }, [current, tabs.length])

  return (
    <div className="study-paper-tabs" role="tablist" ref={strip} aria-label={x('已打开的文献', 'Open papers')}>
      {tabs.map(({ id, title }, index) => (
        <div key={id} className={'study-tab session-tab-wrap' + (id === current ? ' current' : '')} data-current={id === current}>
          <Button
            role="tab"
            className="session-tab"
            variant="ghost"
            size="inline"
            aria-selected={id === current}
            data-tooltip={title}
            onClick={() => select(id)}
            onKeyDown={event => {
              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
              const last = tabs.length - 1
              const next = event.key === 'ArrowLeft' ? (index || tabs.length) - 1
                : event.key === 'ArrowRight' ? (index + 1) % tabs.length
                : event.key === 'Home' ? 0 : event.key === 'End' ? last : undefined
              if (next === undefined) return
              event.preventDefault()
              strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus({ preventScroll: true })
              select(tabs[next]!.id)
            }}
          >
            <span className="session-tab-dot" aria-hidden="true" />
            <span className="session-tab-title">{title}</span>
          </Button>
          <Button
            variant="ghost"
            size="inline"
            className="session-tab-close"
            aria-label={x('关闭文献 ', 'Close paper ') + title}
            data-tooltip={x('关闭文献', 'Close paper')}
            onClick={() => close(id)}
          >
            <关闭图标 />
          </Button>
        </div>
      ))}
    </div>
  )
}
