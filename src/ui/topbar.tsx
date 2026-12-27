import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

export function Topbar({ children, active = true }: { children: ReactNode; active?: boolean }) {
  return <ButtonHints className="topbar" active={active}>{children}</ButtonHints>
}

/** One delegated tooltip per container, outside any scroll clipping. */
export function ButtonHints({ children, className, active = true }: { children: ReactNode; className: string; active?: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  return <div ref={root} className={className}>
    {children}
    <ButtonHintLayer root={root} className={className} active={active} />
  </div>
}

/** Keep hover updates local even on a long conversation. */
export function ButtonHintLayer({ root, className, active = true }: {
  root: RefObject<HTMLElement | null>; className: string; active?: boolean
}) {
  const tip = useRef<HTMLSpanElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const id = useId()
  const [owner, setOwner] = useState<HTMLElement>()
  const [position, setPosition] = useState({ left: 8, top: 0 })
  const cancel = useCallback(() => { clearTimeout(timer.current); timer.current = undefined }, [])
  const hide = useCallback(() => { cancel(); setOwner(undefined) }, [cancel])
  const target = useCallback((node: EventTarget | null) => {
    const button = node instanceof Element ? node.closest<HTMLElement>('button[data-tooltip], [data-hint-anchor][data-tooltip]') : null
    return button && root.current?.contains(button) && !button.matches(":disabled") && button.getAttribute('data-tooltip')?.trim() ? button : undefined
  }, [root])
  const show = useCallback((button: HTMLElement) => {
    cancel()
    if (active && button.isConnected && !button.matches(":disabled")) setOwner(button)
  }, [active, cancel])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') hide() }
    document.addEventListener('keydown', escape)
    window.addEventListener('resize', hide)
    return () => {
      cancel()
      document.removeEventListener('keydown', escape)
      window.removeEventListener('resize', hide)
    }
  }, [cancel, hide])
  useEffect(() => {
    // Transcript auto-scroll must not cancel a pending hover or hide a stationary queue hint.
    const scroll = (event: Event) => {
      if (event.target === document || (owner && event.target instanceof Node && event.target.contains(owner))) hide()
    }
    document.addEventListener('scroll', scroll, true)
    return () => document.removeEventListener('scroll', scroll, true)
  }, [owner, hide])
  useLayoutEffect(() => {
    // An item can leave the queue without a pointerout (e.g. when the model takes it).
    if (owner && (!active || !owner.isConnected || owner.matches(":disabled"))) hide()
  })
  useLayoutEffect(() => {
    if (!owner || !active || !tip.current) return
    const panel = className === 'files-view' ? root.current?.getBoundingClientRect() : undefined
    // Measure after wrapping long project paths so the hint stays inside the file dock.
    if (panel) tip.current.style.maxWidth = `${Math.floor(Math.min(panel.width, window.innerWidth)) - 16}px`
    const button = owner.getBoundingClientRect(), box = tip.current.getBoundingClientRect()
    const fits = panel && panel.width >= box.width + 16
    const left = fits ? Math.max(8, panel.left + 8) : 8
    const right = fits ? Math.min(panel.right, window.innerWidth) : window.innerWidth
    setPosition({
      left: Math.max(left, Math.min(button.left + button.width / 2 - box.width / 2, right - box.width - 8)),
      top: Math.max(8, button.bottom + 6 + box.height <= window.innerHeight - 8 ? button.bottom + 6 : button.top - box.height - 6),
    })
    const descriptions = owner.getAttribute('aria-describedby')?.split(/\s+/).filter(Boolean) ?? []
    owner.setAttribute('aria-describedby', [...descriptions, id].join(' '))
    return () => {
      const remaining = owner.getAttribute('aria-describedby')?.split(/\s+/).filter(value => value && value !== id) ?? []
      if (remaining.length) owner.setAttribute('aria-describedby', remaining.join(' '))
      else owner.removeAttribute('aria-describedby')
    }
  }, [owner, active, id, root, className])
  // Native delegation also sees controls rendered here through a React portal.
  useEffect(() => {
    const header = root.current
    if (!header || !active) return
    const over = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const button = target(event.target)
      if (button && button === target(event.relatedTarget)) return
      hide()
      if (button) timer.current = setTimeout(() => show(button), 250)
    }
    const out = (event: PointerEvent) => { if (target(event.target) !== target(event.relatedTarget)) hide() }
    const focus = (event: FocusEvent) => { const button = target(event.target); if (button) show(button); else hide() }
    header.addEventListener('pointerover', over)
    header.addEventListener('pointerout', out)
    header.addEventListener('focus', focus, true)
    header.addEventListener('blur', hide, true)
    header.addEventListener('click', hide, true)
    header.addEventListener('contextmenu', hide, true)
    header.addEventListener('pointerdown', hide, true)
    return () => {
      cancel()
      header.removeEventListener('pointerover', over)
      header.removeEventListener('pointerout', out)
      header.removeEventListener('focus', focus, true)
      header.removeEventListener('blur', hide, true)
      header.removeEventListener('click', hide, true)
      header.removeEventListener('contextmenu', hide, true)
      header.removeEventListener('pointerdown', hide, true)
    }
  }, [active, cancel, hide, show, target, root])
  return active && owner ? createPortal(<span ref={tip} id={id} role="tooltip" className="topbar-tooltip" data-scope={className} style={position}>{owner.getAttribute('data-tooltip')}</span>, owner.closest('[data-tooltip-portal]') ?? document.body) : null
}
