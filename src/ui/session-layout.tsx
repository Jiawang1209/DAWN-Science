import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t, tf } from './i18n/index.js'
import { 代码文件图标, 文本文件图标, LiteratureIcon, 侧栏图标, 对话图标, 关闭图标 } from './icons.js'
import { DockIcon } from './dock-icons.js'
import { 房客名, type DockPanel } from './dock-tabs.js'
import { Button } from './primitives.js'
import { SideSash } from './sash.js'
import { arrangements, diagram, type Arrangement } from './pane-arrangements.js'
import {
  chooseArrangement, defaultLayout, studyLayout, studyPanes, type LayoutMode, readSessionLayout, resizePane, saveSessionLayout, sessionGeometry, swapPanes,
  type SessionGeometry, type SessionLayout, type SessionPane,
} from './session-layout-model.js'

export function useSessionLayout(enabled: boolean, viewport: number, visible: SessionPane[], mode: LayoutMode = 'session') {
  const body = useRef<HTMLDivElement>(null)
  const [saved, setSaved] = useState(() => readSessionLayout(mode))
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
    if (commit) saveSessionLayout(value, mode)
  }
  const layout = saved ?? (mode === 'study' ? studyLayout : defaultLayout)
  const geometry = sessionGeometry(layout, visible, viewport, height)
  const sashes = active && geometry.dividers.map(divider => {
    const { panes, area, horizontal, key, min, max, value } = divider
    const name = panes.map(paneName).join(' / ')
    return <div key={key} className="session-divider" style={{ gridArea: area }}>
      <SideSash attach="edge" width={value} min={min} max={max}
        label={horizontal ? tf("调整{0}高度", name) : tf("调整{0}宽度", name)}
        orientation={horizontal ? 'horizontal' : 'vertical'}
        onResize={(size, phase) => change(resizePane(layout, divider, size), phase === 'commit')}
        onReset={() => change(resizePane(layout, divider))} />
    </div>
  })
  return { body, active, layout, geometry, change, sashes }
}

function paneName(pane: SessionPane) {
  return { sidebar: t("侧栏"), chat: t("会话"), editor: 'IDE', panel: t("面板"),
    discussion: t("问答"), library: t("文献库"), reader: 'PDF' }[pane]
}
function Diagram({ arrangement, count }: { arrangement: Arrangement; count: number }) {
  const path = diagram(count, arrangement).map(({ x, y, width, height }) => {
    const corner = 'M' + (2 + x * 2.5) + ' ' + (2 + y * 1.5)
    return (x ? corner + 'v' + height * 1.5 : '') + (y ? corner + 'h' + width * 2.5 : '')
  }).join('')
  return <svg width="34" height="22" viewBox="0 0 34 22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="2" y="2" width="30" height="18" rx="3" /><path d={path} />
  </svg>
}

function layoutLabels(count: number): Record<Arrangement, string> {
  return {
    columns: t("左右并排"), right: count === 2 ? t("上下排列") : t("右侧分栏"),
    left: t("左侧分栏"), center: t("中间分栏"), grid: t("四宫格"),
    rows: t("上下排列"), top: t("上方分栏"), middle: t("中行分栏"), bottom: t("下方分栏"),
    leftFull: t("左一右三"), rightFull: t("左三右一"), topFull: t("上一下三"), bottomFull: t("上三下一"),
    leftTop: t("左栏通高，右上分栏"), leftBottom: t("左栏通高，右下分栏"),
    rightTop: t("右栏通高，左上分栏"), rightBottom: t("右栏通高，左下分栏"),
    topLeft: t("上行通宽，左下分行"), topRight: t("上行通宽，右下分行"),
    bottomLeft: t("下行通宽，左上分行"), bottomRight: t("下行通宽，右上分行"),
  }
}

export type LayoutAction = 'chat' | 'both' | 'sidebar' | 'editor' | 'literature' | 'panel' | 'reset'

type MenuProps = {
  layout: SessionLayout
  change: (value: SessionLayout) => void
  geometry: SessionGeometry
}
export type StudyLayoutAction = 'sidebar' | 'discussion' | 'library' | 'reader' | 'focus' | 'both' | 'reset'
type Action = { label: string; click: () => void; pressed?: boolean }
export function SessionLayoutMenu({ panel, onAction, ...props }: MenuProps & {
  panel: DockPanel | undefined
  onAction: (action: LayoutAction) => void
}) {
  const visible = props.geometry.ordered
  return <PaneLayoutMenu {...props} title={t("会话布局")} panel={panel}
    presets={[
      { label: t("仅会话"), click: () => onAction('chat') },
      { label: t("会话 + IDE + 文献"), click: () => onAction('both') },
    ]}
    toggles={[
      { label: t("侧栏"), pressed: visible.includes('sidebar'), click: () => onAction('sidebar') },
      { label: 'IDE', pressed: visible.includes('editor'), click: () => onAction('editor') },
      { label: t("文献"), pressed: panel === 'literature', click: () => onAction('literature') },
      { label: panel && panel !== 'literature' ? 房客名(panel) : t("文件"), pressed: !!panel && panel !== 'literature', click: () => onAction('panel') },
    ]}
    reset={() => onAction('reset')} />
}

export function StudyLayoutMenu({ onAction, ...props }: MenuProps & {
  onAction: (action: StudyLayoutAction) => void
}) {
  const visible = props.geometry.ordered
  return <PaneLayoutMenu {...props} title={t("文献布局")}
    presets={[
      { label: t("专注阅读"), click: () => onAction('focus') },
      { label: t("文献库 + 问答 + PDF"), click: () => onAction('both') },
    ]}
    toggles={studyPanes.map(pane => ({
      label: paneName(pane), pressed: visible.includes(pane), click: () => onAction(pane),
    }))}
    reset={() => onAction('reset')} />
}

function PaneLayoutMenu({ layout, change, geometry, panel, title, presets, toggles, reset }: MenuProps & {
  panel?: DockPanel | undefined
  title: string
  presets: Action[]
  toggles: Action[]
  reset: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [expanded, expand] = useState(false)
  const [candidate, preview] = useState<Arrangement>()
  const [selected, select] = useState<SessionPane>()
  const dragged = useRef<SessionPane | undefined>(undefined)
  const [over, hover] = useState<SessionPane>()
  const close = () => { setOpen(false); expand(false); preview(undefined); select(undefined); hover(undefined); dragged.current = undefined }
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
  const visible = geometry.ordered
  const count = visible.length
  const name = (pane: SessionPane) => pane === 'panel' && panel ? 房客名(panel) : paneName(pane)
  const icon = (pane: SessionPane) => pane === 'panel' ? <DockIcon who={panel ?? 'files'} /> :
    pane === 'library' ? <LiteratureIcon /> : pane === 'reader' ? <文本文件图标 /> :
    pane === 'sidebar' ? <侧栏图标 /> : pane === 'chat' || pane === 'discussion' ? <对话图标 /> : <代码文件图标 />
  const swap = (from: SessionPane, to: SessionPane) => {
    if (from !== to) change(swapPanes(layout, from, to))
    select(undefined)
    hover(undefined)
  }
  const toggle = (
    <Button ref={trigger} variant="ghost" size="icon" className="session-layout-trigger"
      data-tooltip={open ? undefined : title} aria-label={title} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => open ? close() : setOpen(true)}>
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <rect x="2" y="2.5" width="16" height="15" rx="2.5" /><path d="M9 2.5v15m0-7.5h9" />
      </svg>
    </Button>
  )
  if (!open) return <div ref={root} className="session-layout">{toggle}</div>
  const action = (run: () => void) => { select(undefined); preview(undefined); run() }
  const options = arrangements(count)
  const labels = layoutLabels(count)
  const extra = count === 4
  const groups = [
    [t("横向分行"), ['rows', 'top', 'middle', 'bottom']],
    [t("一大三小"), ['leftFull', 'rightFull', 'topFull', 'bottomFull']],
    [t("左右组合"), ['leftTop', 'leftBottom', 'rightTop', 'rightBottom']],
    [t("上下组合"), ['topLeft', 'topRight', 'bottomLeft', 'bottomRight']],
  ] as const
  const primary: Arrangement[] = extra ? ['columns', 'left', 'center', 'right', 'grid'] : options
  if (!expanded && !primary.includes(geometry.requested)) primary.push(geometry.requested)
  const sample = candidate && options.includes(candidate) ? candidate : undefined
  const previewMode = sample ?? geometry.actual
  const boxes = diagram(count, previewMode)
  const choice = (mode: Arrangement) => <Button key={mode} variant="ghost" size="sm"
    aria-label={labels[mode]} aria-pressed={geometry.requested === mode} data-arrangement={mode}
    onMouseEnter={() => preview(mode)} onMouseLeave={() => preview(undefined)}
    onFocus={event => { if (event.currentTarget.matches(':focus-visible')) preview(mode) }}
    onBlur={() => preview(undefined)}
    onClick={() => action(() => change(chooseArrangement(layout, count, mode)))}>
    <Diagram arrangement={mode} count={count} />
  </Button>
  return <div ref={root} className="session-layout">
    {toggle}
    <div className="session-layout-menu" role="dialog" aria-label={title}>
      <header>
        <strong>{title}</strong>
        <Button variant="ghost" size="icon" aria-label={t("关闭布局设置")} onClick={done}><关闭图标 /></Button>
      </header>
      <div className="layout-presets">
        {presets.map(item => <Button key={item.label} variant="outline" size="sm" onClick={() => action(item.click)}>{item.label}</Button>)}
      </div>
      <section className="layout-picker">
        <h3>{t("显示区域")}</h3>
        <div className="layout-show">
          {toggles.map((item, index) => <Button key={index} variant="outline" size="sm"
            aria-pressed={item.pressed} onClick={() => action(item.click)}>{item.label}</Button>)}
        </div>
      </section>
      {count > 1 && <div className="layout-picker">
        <div className="layout-shape-heading">
          <strong>{tf("{0} 个分区", count)}</strong>
          <span>{labels[sample ?? geometry.requested]}</span>
          {extra && <Button variant="ghost" size="sm" aria-expanded={expanded}
            onClick={() => { preview(undefined); expand(!expanded) }}>
            {expanded ? t("收起布局") : t("更多布局")}
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="m2 4 4 4 4-4" />
            </svg>
          </Button>}
        </div>
        <div className="layout-choices">{primary.map(choice)}</div>
        {extra && expanded && <div className="layout-extra">
          {groups.map(([label, modes]) =>
            <div key={label} className="layout-choices" role="group" aria-label={label}>
              <span>{label}</span>
              {modes.map(choice)}
            </div>)}
        </div>}
      </div>}
      <div className="layout-preview" role="group" aria-label={t("布局预览")} data-sample={sample && sample !== geometry.actual || undefined}>
        {visible.map((pane, i) => {
          const { x, y, width, height } = boxes[i]!
          return <Button key={pane} variant="ghost" size="inline" draggable={count > 1}
            data-small={height <= 4 || undefined}
            style={{ gridArea: [y + 1, x + 1, y + height + 1, x + width + 1].join(' / ') }}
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
          </Button>
        })}
      </div>
      {count > 1 && <span className="layout-hint" role="status">
        {sample && sample !== geometry.requested ? t("点击应用此布局") :
          selected ? tf("已选{0}，点击另一区域换位", name(selected)) : t("拖动或依次点击两个区域换位")}
        {geometry.compact && !sample && <span>{tf("窗口较窄，暂用{0}", labels[geometry.actual])}</span>}
      </span>}
      <footer>
        <Button variant="outline" size="sm" onClick={() => action(reset)}>
          <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 3v5h5M3 8a7 7 0 1 1 .5 5" />
          </svg>
          {t("恢复默认")}
        </Button>
        <Button variant="primary" size="sm" onClick={done}>{t("完成调整")}</Button>
      </footer>
    </div>
  </div>
}
