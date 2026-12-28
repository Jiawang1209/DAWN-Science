import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t, tf } from './i18n/index.js'
import { 代码文件图标, 侧栏图标, 对话图标, 关闭图标 } from './icons.js'
import { DockIcon } from './dock-icons.js'
import { 房客名, type DockPanel } from './dock-tabs.js'
import { Button } from './primitives.js'
import { SideSash } from './sash.js'
import {
  arrangements, defaultLayout, readSessionLayout, resizePane, saveSessionLayout, sessionGeometry, swapPanes,
  type Arrangement, type SessionGeometry, type SessionLayout, type SessionPane,
} from './session-layout-model.js'

export function useSessionLayout(enabled: boolean, viewport: number, visible: SessionPane[]) {
  const body = useRef<HTMLDivElement>(null)
  const [saved, setSaved] = useState(readSessionLayout)
  const [height, setHeight] = useState(800)
  const active = enabled && !!saved
  useLayoutEffect(() => {
    const node = body.current
    if (!node || !active) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.height > 0) setHeight(entry.contentRect.height)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [active])
  const change = (value: SessionLayout | undefined, commit = true) => {
    setSaved(value)
    if (commit) saveSessionLayout(value)
  }
  const layout = saved ?? defaultLayout
  const geometry = sessionGeometry(layout, visible, viewport, height)
  const sashes = active && geometry.dividers.map(divider => {
    const { column, horizontal, key, min, max, value } = divider
    const names = geometry.columns[column]!
    const name = names.map(paneName).join(' / ')
    return <div key={key} className="session-divider" style={{ gridColumn: column + 1, height: horizontal ? value : '100%' }}>
      <SideSash attach="edge" width={value} min={min} max={max}
        label={horizontal ? tf("调整{0}高度", paneName(names[0]!)) : tf("调整{0}宽度", name)}
        orientation={horizontal ? 'horizontal' : 'vertical'}
        onResize={(size, phase) => change(resizePane(layout, divider, size), phase === 'commit')}
        onReset={() => change(resizePane(layout, divider))} />
    </div>
  })
  return { body, active, layout, geometry, change, sashes }
}

function paneName(pane: SessionPane) {
  return { sidebar: t("侧栏"), chat: t("会话"), editor: 'IDE', panel: t("面板") }[pane]
}
function Diagram({ arrangement, count }: { arrangement: Arrangement; count: number }) {
  const path = count === 2 && arrangement !== 'columns' ? 'M2 11h28' : {
    columns: count === 2 ? 'M16 2v18' : count === 3 ? 'M11 2v18M21 2v18' : 'M9 2v18M16 2v18M23 2v18',
    left: count === 3 ? 'M16 2v18M2 11h14' : 'M12 2v18M22 2v18M2 11h10',
    right: count === 3 ? 'M16 2v18M16 11h14' : 'M10 2v18M20 2v18M20 11h10',
    grid: 'M16 2v18M2 11h28',
  }[arrangement]
  return <svg width="32" height="22" viewBox="0 0 32 22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="2" y="2" width="28" height="18" rx="3" /><path d={path} />
  </svg>
}

export type LayoutAction = 'chat' | 'both' | 'sidebar' | 'editor' | 'literature' | 'panel' | 'reset'

export function SessionLayoutMenu({ layout, change, geometry, panel, onAction }: {
  layout: SessionLayout
  change: (value: SessionLayout) => void
  geometry: SessionGeometry
  panel: DockPanel | undefined
  onAction: (action: LayoutAction) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [selected, select] = useState<SessionPane>()
  const dragged = useRef<SessionPane | undefined>(undefined)
  const [over, hover] = useState<SessionPane>()
  const close = () => { setOpen(false); select(undefined); hover(undefined); dragged.current = undefined }
  const done = () => { close(); trigger.current?.focus({ preventScroll: true }) }
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) close() }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); event.stopPropagation(); done() }
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])
  const visible = geometry.columns.flat()
  const count = visible.length
  const name = (pane: SessionPane) => pane === 'panel' && panel ? 房客名(panel) : paneName(pane)
  const icon = (pane: SessionPane) => pane === 'panel' ? <DockIcon who={panel ?? 'files'} /> :
    pane === 'sidebar' ? <侧栏图标 /> : pane === 'chat' ? <对话图标 /> : <代码文件图标 />
  const swap = (from: SessionPane, to: SessionPane) => {
    if (from !== to) change(swapPanes(layout, from, to))
    select(undefined)
    hover(undefined)
  }
  const action = (id: LayoutAction) => { select(undefined); onAction(id) }
  const toggle = (id: LayoutAction, label: string, active: boolean) =>
    <Button variant={active ? 'secondary' : 'ghost'} size="sm" aria-pressed={active} onClick={() => action(id)}>{label}</Button>
  const options = arrangements.slice(0, count)
  const labels = { columns: t("左右并排"), right: count === 2 ? t("上下排列") : t("右侧分栏"), left: t("左侧分栏"), grid: t("四宫格") }
  return <div ref={root} className="session-layout">
    <Button ref={trigger} variant="ghost" size="sm" className="session-layout-trigger"
      data-tooltip={open ? undefined : t("会话布局")} aria-label={t("会话布局")} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => open ? close() : setOpen(true)}>
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <rect x="2" y="2.5" width="16" height="15" rx="2.5" /><path d="M9 2.5v15m0-7.5h9" />
      </svg>
      <span>{t("布局")}</span>
    </Button>
    {open && <div className="session-layout-menu" role="dialog" aria-label={t("会话布局")}>
      <header>
        <strong>{t("会话布局")}</strong>
        <Button variant="ghost" size="icon" aria-label={t("关闭布局设置")} onClick={done}><关闭图标 /></Button>
      </header>
      <div className="layout-presets">
        <Button variant="outline" size="sm" onClick={() => action('chat')}>{t("仅会话")}</Button>
        <Button variant="outline" size="sm" onClick={() => action('both')}>{t("会话 + IDE + 文献")}</Button>
      </div>
      <div className="layout-show">
        <span>{t("显示区域")}</span>
        {toggle('sidebar', t("侧栏"), visible.includes('sidebar'))}
        {toggle('editor', 'IDE', visible.includes('editor'))}
        <span className="layout-separator" aria-hidden="true" />
        {toggle('literature', t("文献"), panel === 'literature')}
        {toggle('panel', panel && panel !== 'literature' ? 房客名(panel) : t("文件"), !!panel && panel !== 'literature')}
      </div>
      {count > 1 && <div className="layout-choices">
        {options.map(mode => <Button key={mode} variant="ghost" size="sm" data-tooltip={labels[mode]} aria-label={labels[mode]}
          aria-pressed={(options.includes(layout.arrangement) ? layout.arrangement : 'right') === mode}
          onClick={() => { select(undefined); change({ ...layout, arrangement: mode }) }}>
          <Diagram arrangement={mode} count={count} />
        </Button>)}
      </div>}
      <div className="layout-preview" role="group" aria-label={t("布局预览")}>
        {geometry.columns.map((column, i) => <div key={i}>
          {column.map(pane => <Button key={pane} variant="ghost" size="inline" draggable={count > 1}
            data-pane={pane} data-over={over === pane || undefined} aria-pressed={selected === pane}
            aria-label={tf("移动{0}", name(pane))} disabled={count === 1}
            onDragStart={event => {
              dragged.current = pane
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('application/x-dawn-pane', pane)
              select(pane)
            }}
            onDragOver={event => { if (dragged.current) { event.preventDefault(); hover(pane) } }}
            onDrop={event => {
              if (!dragged.current) return
              event.preventDefault()
              swap(dragged.current, pane)
              dragged.current = undefined
            }}
            onDragEnd={() => { dragged.current = undefined; hover(undefined); select(undefined) }}
            onClick={() => count > 1 && (selected ? swap(selected, pane) : select(pane))}>
            {icon(pane)}<span>{name(pane)}</span>
            {count > 1 && <svg aria-hidden="true" className="layout-grip" width="14" height="8" viewBox="0 0 14 8">
              <path d="M2 2h10M2 6h10" stroke="currentColor" strokeLinecap="round" />
            </svg>}
          </Button>)}
        </div>)}
      </div>
      {count > 1 && <span className="layout-hint" role="status">
        {selected ? tf("已选{0}，点击另一区域换位", name(selected)) : t("拖动或依次点击两个区域换位")}
        {geometry.compact && <span>{t("窗口较窄，已自动分行")}</span>}
      </span>}
      <footer>
        <Button variant="ghost" size="sm" onClick={() => action('reset')}>{t("恢复默认")}</Button>
        <Button variant="primary" size="sm" onClick={done}>{t("完成调整")}</Button>
      </footer>
    </div>}
  </div>
}
