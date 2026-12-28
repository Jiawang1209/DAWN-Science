import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { Button } from '../primitives.js'
import { 上箭头图标, 下箭头图标, 星图标, PDF文件图标, 勾图标, 侧栏图标 } from '../icons.js'
import { coverage, Modal, x } from './common.js'
import type { StudyPaper } from './types.js'
import { incomplete, pageCount, textCount } from './catalog.js'
import './reference-table.css'

const sizes = { title: 160, authors: 110, year: 68, journal: 130, file: 76, status: 77, tags: 140, doi: 178, added: 112, recent: 112 }
type Column = keyof typeof sizes
const keys = Object.keys(sizes) as Column[]
const defaults: Column[] = ['title', 'authors', 'year', 'journal', 'file', 'status']
const labels = () => ({
  title: x('题名', 'Title'), authors: x('作者', 'Author'), year: x('年份', 'Year'), journal: x('期刊', 'Journal'),
  file: x('全文', 'Text'), status: x('筛选', 'Decision'), tags: x('标签', 'Tags'), doi: 'DOI',
  added: x('添加日期', 'Added'), recent: x('修改日期', 'Modified'),
})
type Preferences = { columns: Column[]; widths: Partial<Record<Column, number>> }
type Sort = { column: Column; descending: boolean }
const preferenceKey = 'study.library.columns.v1'
const bound = (key: Column, px: number) => Math.round(Math.min(1100, Math.max(key === 'title' ? 160 : 64, px)))
const defaultPrefs = (): Preferences => ({ columns: defaults, widths: {} })
function loadPrefs(): Preferences {
  try {
    const raw = JSON.parse(localStorage.getItem(preferenceKey) ?? 'null')
    if (!Array.isArray(raw?.columns)) return defaultPrefs()
    const widths: Preferences['widths'] = {}
    for (const key of keys) {
      if (Number.isFinite(raw.widths?.[key])) widths[key] = bound(key, raw.widths[key])
    }
    return { columns: keys.filter(k => k === 'title' || raw.columns.includes(k)), widths }
  } catch { return defaultPrefs() }
}

// Keep the view state in this window when a reader replaces the library. Only
// column preferences persist across windows. Nothing is stored on the papers.
export function useReferenceView() {
  const [prefs, set] = useState(loadPrefs)
  const [details, showDetails] = useState(true)
  const [sort, order] = useState<Sort>({ column: 'added', descending: true })
  const position = useRef({ y: 0, x: 0, resultKey: '' })
  function apply(next: Preferences, save = true) {
    set(next)
    if (save) {
      try { localStorage.setItem(preferenceKey, JSON.stringify(next)) } catch { /* session-only preferences */ }
    }
  }
  function changeOrder(column: Column, toggle = false) {
    const descending = toggle && sort.column === column ? !sort.descending :
      column === 'year' || column === 'added' || column === 'recent'
    order({ column, descending })
  }
  return { prefs, apply, details, showDetails, sort, changeOrder, position }
}

type View = ReturnType<typeof useReferenceView>
const statusOf = (paper: StudyPaper, topic: string) => paper.decisions?.findLast(d => d.topic === topic)?.status
const statuses = () => ({
  include: x('纳入', 'Included'), exclude: x('排除', 'Excluded'), unsure: x('待定', 'Pending'),
})
const collate = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
export function compareReferences({ column, descending }: Sort, topic: string) {
  const rank = (p: StudyPaper) => {
    switch (column) {
      case 'added': return p.createdAt
      case 'recent': return p.modified
      case 'file': return p.hasPdf ? 0 : p.abstract ? 1 : 2
      case 'status': return statusOf(p, topic)
      case 'tags': return p.tags.join(', ')
      default: return p[column]
    }
  }
  return (a: StudyPaper, b: StudyPaper) => {
    const av = rank(a), bv = rank(b)
    // Undated and otherwise empty fields belong at the end in either direction.
    if (av == null || av === '') return bv == null || bv === '' ? 0 : 1
    if (bv == null || bv === '') return -1
    const delta = typeof av === 'number' && typeof bv === 'number' ? av - bv : collate.compare(String(av), String(bv))
    return descending ? -delta : delta
  }
}

export function ReferenceOptions({ view, hasRows, children }: { view: View; hasRows: boolean; children: React.ReactNode }) {
  const [open, show] = useState(false)
  const { prefs, sort, apply, details, showDetails } = view
  const names = labels()
  const action = details ? x('收起文献详情', 'Hide details') : x('展开文献详情', 'Show details')
  const reverse = sort.descending ? x('改为升序', 'Sort ascending') : x('改为降序', 'Sort descending')
  return <>
    <div className="study-sort">
      <select className="control" value={sort.column} aria-label={x('排序', 'Sort')}
        onChange={e => view.changeOrder(e.target.value as Column)}>
        {(['added', 'recent', ...keys.filter(k => k !== 'added' && k !== 'recent')] as Column[]).map(k =>
          <option value={k} key={k}>{names[k]}</option>)}
      </select>
      <Button variant="ghost" size="icon" aria-label={reverse} data-tooltip={reverse}
        onClick={() => view.changeOrder(sort.column, true)}>
        {sort.descending ? <下箭头图标 /> : <上箭头图标 />}
      </Button>
    </div>
    {children}
    <div className="study-columns">
      <Button variant="ghost" size="sm" onClick={() => show(true)}>{x('显示列', 'Columns')}</Button>
      <Button variant="ghost" size="icon" className="study-detail-toggle" disabled={!hasRows} aria-label={action}
        data-tooltip={action} aria-expanded={details && hasRows} onClick={() => showDetails(!details)}>
        <侧栏图标 />
      </Button>
    </div>
    {open && <Modal title={x('显示列', 'Columns')} close={() => show(false)}>
      <div className="study-column-options">
        {keys.map(k => <label key={k} className="study-check">
          <input type="checkbox" checked={prefs.columns.includes(k)} disabled={k === 'title'}
            onChange={e => apply({ ...prefs, columns: keys.filter(key => key === k ? e.target.checked : prefs.columns.includes(key)) })} />
          {names[k]}
        </label>)}
      </div>
      <small>{x('拖动表头分隔线调整列宽，双击分隔线可还原。', 'Drag a header divider to resize. Double-click to reset.')}</small>
      <div className="study-actions">
        <Button size="sm" variant="ghost" onClick={() => apply(defaultPrefs())}>{x('恢复默认列', 'Reset columns')}</Button>
        <Button size="sm" variant="primary" onClick={() => show(false)}>{x('完成', 'Done')}</Button>
      </div>
    </Modal>}
  </>
}

interface Props {
  papers: StudyPaper[]
  resultKey: string
  topic: string
  current: string
  selected: string[]
  view: View
  partial: boolean
  focus: (id: string) => void
  open: (id: string) => void
  select: (ids: string[]) => void
}

// A fixed row height makes the scrollbar represent the entire result even
// when only a small window of bibliographic records exists in the DOM.
const rowHeight = 36
const headHeight = 34
const chunk = 80
const windowStart = (y: number) => Math.max(0, Math.floor(y / (rowHeight * 10)) * 10 - 20)
export function ReferenceTable({ papers, resultKey, topic, current, selected, view, partial, focus, open, select }: Props) {
  const { prefs, apply, sort, changeOrder, position } = view
  const { columns, widths } = prefs
  const names = labels(), states = statuses()
  const list = useRef<HTMLDivElement>(null)
  const anchor = useRef<string | undefined>(undefined)
  const drag = useRef<{ x: number; width: number } | undefined>(undefined)
  const [offset, scroll] = useState(() => windowStart(position.current.y))
  const marked = useMemo(() => new Set(selected), [selected])
  const all = !!selected.length && papers.every(p => marked.has(p.id))
  const some = !!selected.length && papers.some(p => marked.has(p.id))
  const start = Math.max(0, Math.min(papers.length - chunk, offset))
  const end = Math.min(papers.length, start + chunk)
  const width = (key: Column) => widths[key] ?? sizes[key]
  const minWidth = columns.reduce((sum, k) => sum + width(k), 36)
  const keyboard = useRef('')
  const remember = (el: HTMLDivElement) => {
    position.current = { y: el.scrollTop, x: el.scrollLeft, resultKey }
    scroll(windowStart(el.scrollTop))
  }
  useLayoutEffect(() => {
    const el = list.current!
    if (position.current.resultKey !== resultKey) {
      position.current.y = 0
      anchor.current = undefined
    }
    // Removing a focused row during a jump can clamp scrollTop while the
    // spacers are being replaced. Restore the target after the DOM commit.
    el.scrollTo(position.current.x, position.current.y)
    remember(el)
  }, [resultKey, start, papers.length])
  useLayoutEffect(() => {
    if (keyboard.current && keyboard.current === current) {
      list.current?.querySelector<HTMLButtonElement>('[data-current="true"] .study-paper-select')?.focus({ preventScroll: true })
      keyboard.current = ''
    }
  })
  function selectResults(add: boolean) {
    const next = new Set(marked)
    for (const paper of papers) {
      if (add) next.add(paper.id)
      else next.delete(paper.id)
    }
    select([...next])
  }
  function selectRow(id: string, range: boolean) {
    const from = range ? papers.findIndex(p => p.id === (anchor.current ?? current)) : -1
    const next = new Set(marked)
    if (from >= 0) {
      const to = papers.findIndex(p => p.id === id)
      for (const p of papers.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(p.id)
    } else {
      if (marked.has(id)) next.delete(id)
      else next.add(id)
      anchor.current = id
    }
    focus(id)
    select([...next])
  }
  function click(e: MouseEvent, id: string) {
    if ((e.target as Element).closest('input, .study-open-paper')) return
    e.currentTarget.querySelector<HTMLButtonElement>('.study-paper-select')?.focus({ preventScroll: true })
    if (e.metaKey || e.ctrlKey || e.shiftKey) selectRow(id, e.shiftKey)
    else {
      anchor.current = id
      focus(id)
    }
  }
  function navigate(e: KeyboardEvent, index: number) {
    const el = list.current!
    const step = Math.max(1, Math.floor((el.clientHeight - headHeight) / rowHeight))
    let target: number
    switch (e.key) {
      case 'ArrowDown': target = index + 1; break
      case 'ArrowUp': target = index - 1; break
      case 'PageDown': target = index + step; break
      case 'PageUp': target = index - step; break
      case 'Home': target = 0; break
      case 'End': target = papers.length - 1; break
      case 'Enter': e.preventDefault(); open(papers[index]!.id); return
      case ' ': e.preventDefault(); selectRow(papers[index]!.id, e.shiftKey); return
      default: return
    }
    e.preventDefault()
    target = Math.max(0, Math.min(papers.length - 1, target))
    const id = papers[target]!.id
    if (target === index) return
    const y = target * rowHeight
    if (y < el.scrollTop) el.scrollTop = y
    else if (y + rowHeight > el.scrollTop + el.clientHeight - headHeight)
      el.scrollTop = y + rowHeight + headHeight - el.clientHeight
    remember(el)
    keyboard.current = id
    if (e.shiftKey) {
      anchor.current ??= papers[index]!.id
      selectRow(id, true)
    } else { anchor.current = id; focus(id) }
  }
  function resize(key: Column, px?: number, save = true) {
    const next = { ...widths }
    if (px == null) delete next[key]
    else next[key] = bound(key, px)
    apply({ columns, widths: next }, save)
  }
  function cell(p: StudyPaper, key: Column) {
    if (key === 'title') return <Button variant="ghost" size="inline" className="study-paper-select"
      aria-pressed={current === p.id} data-tooltip={p.title} tabIndex={current === p.id ? 0 : -1}>
      {p.starred && <星图标 />}<span className="study-row-title">{p.title}</span>
    </Button>
    if (key === 'file') return <Button variant="ghost" size="inline" className="study-open-paper"
      data-pdf={p.hasPdf} data-tooltip={coverage(p)} aria-label={p.hasPdf ? x('精读', 'Read') : x('查看', 'View')}
      onClick={() => open(p.id)}>
      {p.hasPdf ? <><PDF文件图标 />{incomplete(p) ? textCount(p) + ' / ' + pageCount(p) : 'PDF'}</> : coverage(p)}
    </Button>
    if (key === 'status') {
      const status = statusOf(p, topic)
      return <span data-status={status}>{status ? states[status] : '—'}</span>
    }
    const text = key === 'tags' ? p.tags.join(' · ') : key === 'added' || key === 'recent'
      ? new Date(key === 'added' ? p.createdAt : p.modified).toLocaleDateString() : p[key]
    return text ? <span data-hint-anchor data-tooltip={text}>{text}</span> : '—'
  }
  const spacer = (n: number) => n > 0 && <tr aria-hidden="true"><td colSpan={columns.length + 1} style={{ height: n * rowHeight }} /></tr>
  return (
    <div className="study-list study-catalog-scroll" ref={list} onScroll={e => remember(e.currentTarget)}>
      <table className="study-reference-table" aria-label={x('文献题录', 'References')} aria-rowcount={papers.length + 1}
        style={{ minWidth, width: widths.title ? minWidth : '100%' }}
        onKeyDown={e => {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault()
            if (!partial) selectResults(true)
          }
        }}>
        <colgroup><col style={{ width: 36 }} />{columns.map(key =>
          <col key={key} style={{ width: key === 'title' && !widths.title ? undefined : width(key) }} />)}</colgroup>
        <thead><tr aria-rowindex={1}>
          <th scope="col">
            <Button variant="ghost" size="inline" className="study-all-check" disabled={partial}
              aria-label={all ? x('取消全选', 'Deselect all') : x('选择全部', 'Select all')}
              aria-pressed={all ? true : some ? 'mixed' : false}
              data-tooltip={all ? x('取消选择当前结果', 'Deselect these results') : x('选择全部结果', 'Select all results')}
              onClick={() => selectResults(!all)}>
              {all && <勾图标 />}
            </Button>
          </th>
          {columns.map(key => <th key={key} scope="col" aria-sort={sort.column === key ? (sort.descending ? 'descending' : 'ascending') : 'none'}>
            <Button variant="ghost" size="inline" onClick={() => changeOrder(key, true)}>
              {names[key]}{sort.column === key && (sort.descending ? <下箭头图标 /> : <上箭头图标 />)}
            </Button>
            <span className="study-column-grip" role="separator" tabIndex={0} aria-orientation="vertical"
              aria-label={x('调整列宽 · ', 'Resize column · ') + names[key]} aria-valuenow={width(key)}
              aria-valuemin={bound(key, 0)} aria-valuemax={bound(key, Infinity)}
              onPointerDown={e => {
                if (e.button !== 0) return
                drag.current = { x: e.clientX, width: e.currentTarget.parentElement!.getBoundingClientRect().width }
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={e => {
                if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId))
                  resize(key, drag.current.width + e.clientX - drag.current.x, false)
              }}
              onPointerUp={e => {
                if (drag.current && e.clientX !== drag.current.x) resize(key, drag.current.width + e.clientX - drag.current.x)
                drag.current = undefined
              }}
              onPointerCancel={() => { drag.current = undefined }}
              onDoubleClick={() => resize(key)}
              onKeyDown={e => {
                if (e.key === 'Enter') resize(key)
                else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
                  resize(key, e.currentTarget.parentElement!.getBoundingClientRect().width + (e.key === 'ArrowRight' ? 12 : -12))
                else return
                e.preventDefault()
              }} />
          </th>)}
        </tr></thead>
        <tbody>
          {spacer(start)}
          {papers.slice(start, end).map((p, i) =>
            <tr key={p.id} className="study-row-paper" aria-rowindex={start + i + 2}
              data-current={current === p.id} data-checked={marked.has(p.id)}
              onClick={e => click(e, p.id)} onDoubleClick={e => {
                if (!(e.target as Element).closest('input, .study-open-paper')) open(p.id)
              }} onKeyDown={e => {
                if (!(e.target as Element).closest('input, .study-open-paper')) navigate(e, start + i)
              }}>
              <td><input aria-label={x('选择 ', 'Select ') + p.title} type="checkbox" checked={marked.has(p.id)}
                onChange={e => selectRow(p.id, (e.nativeEvent as globalThis.MouseEvent).shiftKey)} /></td>
              {columns.map(key => <td key={key} data-column={key}>{cell(p, key)}</td>)}
            </tr>)}
          {spacer(papers.length - end)}
        </tbody>
      </table>
    </div>
  )
}
