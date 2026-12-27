import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import type { LiteratureModel, LiteratureModels } from '../../protocol/literature-window.js'
import { 三角图标, 关闭图标, 勾图标, 对话描边图标 } from '../icons.js'
import { Button, Row } from '../primitives.js'
import { ServiceMark } from '../service-mark.js'
import { message, x } from './common.js'
import './model-picker.css'

export const routeName = (model: LiteratureModel) => model.provider + '/' + model.model

export function unavailableModel(models: LiteratureModels) {
  if (models.selected)
    return x(
      '单独选择的模型已不可用。请重新选择文献模型或恢复跟随。',
      'The selected model is unavailable. Choose another model or follow the session.',
    )
  if (models.source === 'unavailable' && models.choices.length)
    return x(
      '当前会话没有可跟随的 API 模型。请单独选择文献模型。',
      'No API model is available for this session. Choose a literature model.',
    )
  return x(
    '请在主窗口的「模型服务」中配置 API 模型。',
    'Configure an API model under Model services in the main window.',
  )
}

function followLabel(models: LiteratureModels) {
  if (!models.follow) return unavailableModel({ ...models, selected: null })
  const name = routeName(models.follow)
  if (models.source === 'default')
    return x('无活动会话，使用 DAWN 默认模型', 'No active session. Using the DAWN default') + ' · ' + name
  return name
}

function providerName(models: LiteratureModels, provider: string) {
  const name = models.providerNames?.[provider]
  return typeof name === 'string' && name ? name : provider
}

function ModelOptions({
  models,
  search,
  locked,
  onPick,
}: {
  models: LiteratureModels
  search: string
  locked: boolean
  onPick: (choice: LiteratureModel) => void
}) {
  const term = search.toLowerCase().trim()
  const groups = new Map<string, LiteratureModel[]>()
  for (const choice of models.choices) {
    if (
      term &&
      !routeName(choice).toLowerCase().includes(term) &&
      !providerName(models, choice.provider).toLowerCase().includes(term)
    )
      continue
    const group = groups.get(choice.provider)
    if (group) group.push(choice)
    else groups.set(choice.provider, [choice])
  }
  if (!models.choices.length)
    return (
      <p>
        {x(
          '暂无可选模型。请在主窗口的「模型服务」中添加服务和模型。',
          'No models available. Add a provider and model under Model services in the main window.',
        )}
      </p>
    )
  if (!groups.size) return <p>{x('没有匹配的模型', 'No matching models')}</p>
  return (
    <ul className="model-list study-model-options">
      {[...groups].map(([provider, choices]) => (
        <li key={provider} className="model-group">
          <p className="model-group-head">{providerName(models, provider)}</p>
          <ul>
            {choices.map((choice) => {
              const picked = models.selected?.provider === provider && models.selected.model === choice.model
              return (
                <li key={choice.model}>
                  <Row
                    className="study-model-option"
                    active={picked}
                    aria-label={routeName(choice)}
                    data-tooltip={routeName(choice)}
                    aria-pressed={picked}
                    disabled={locked}
                    onClick={() => onPick(choice)}
                  >
                    <ServiceMark provider={provider} label={providerName(models, provider)} />
                    <span className="name">{choice.model}</span>
                    {picked && <勾图标 className="model-check" />}
                  </Row>
                </li>
              )
            })}
          </ul>
        </li>
      ))}
    </ul>
  )
}

// Only the literature window subscribes. The host owns both the provider list
// and the saved choice, so this view cannot switch or persist a chat model.
export function StudyModelPicker({
  busy,
  onRevision,
  target,
}: {
  busy: boolean
  onRevision: (revision: string) => void
  target?: HTMLElement | null | undefined
}) {
  const [models, update] = useState<LiteratureModels>()
  const [open, show] = useState(false)
  const [search, filter] = useState('')
  const [saving, save] = useState(false)
  const [error, fail] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const restoreFocus = useRef(false)
  const order = useRef(0)
  const bridge = window.literature
  const searchable = !!models?.choices.length
  const refresh = useCallback(async () => {
    if (!bridge) return
    const serial = ++order.current
    try {
      const latest = await bridge.models()
      if (serial !== order.current) return
      update(latest)
      onRevision(latest.revision)
      fail('')
    } catch (e) {
      if (serial !== order.current) return
      update(undefined)
      fail(message(e))
    }
  }, [bridge, onRevision])
  useEffect(() => {
    if (!bridge) return
    const off = bridge.onModelsChanged(refresh)
    window.addEventListener('focus', refresh)
    void refresh()
    return () => {
      order.current++
      window.removeEventListener('focus', refresh)
      off()
    }
  }, [bridge, refresh])

  function toggle() {
    if (busy || saving) return
    if (!open) {
      filter('')
      void refresh()
    }
    show(!open)
  }

  function close() {
    show(false)
    trigger.current?.focus()
  }

  // The same picker opens above the composer or below the header. Keep the
  // menu out of the scrollable study panes without loading the chat workbench.
  useLayoutEffect(() => {
    const button = trigger.current
    const panel = menu.current
    if (!open && restoreFocus.current) {
      restoreFocus.current = false
      button?.focus()
    }
    if (!open || !button || !panel) return
    if (busy) return show(false)
    const place = () => {
      const rect = button.getBoundingClientRect()
      const above = rect.top > window.innerHeight - rect.bottom
      const room = above ? rect.top : window.innerHeight - rect.bottom
      panel.style.right =
        Math.max(8, Math.min(window.innerWidth - rect.right, window.innerWidth - panel.offsetWidth - 8)) + 'px'
      panel.style.top = above ? 'auto' : rect.bottom + 8 + 'px'
      panel.style.bottom = above ? window.innerHeight - rect.top + 8 + 'px' : 'auto'
      panel.style.maxHeight = 'min(60vh, ' + (room - 16) + 'px)'
    }
    const outside = (event: Event) => {
      if (event.target instanceof Node && !button.contains(event.target) && !panel.contains(event.target)) show(false)
    }
    place()
    const focus = panel.querySelector('input') ?? panel
    focus.focus({ preventScroll: true })
    window.addEventListener('resize', place)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      window.removeEventListener('resize', place)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open, busy, target, searchable])

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return
    const input = event.target instanceof HTMLInputElement
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      return close()
    }
    const keys = input ? ['ArrowDown', 'ArrowUp', 'Enter'] : ['ArrowDown', 'ArrowUp', 'Home', 'End']
    if (!keys.includes(event.key)) return
    event.preventDefault()
    const filtered = input && search.trim()
    const selector = filtered ? '.model-list .row' : '.study-model-option'
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(selector + ':not(:disabled)'))
    if (event.key === 'Enter') {
      if (filtered && rows.length === 1) rows[0]?.click()
      else rows[0]?.focus()
      return
    }
    const index = rows.indexOf(event.target as HTMLButtonElement)
    const down = event.key === 'ArrowDown'
    if (event.key === 'Home' || (index < 0 && down)) rows[0]?.focus()
    else if (event.key === 'End' || index < 0) rows.at(-1)?.focus()
    else rows[(index + (down ? 1 : -1) + rows.length) % rows.length]?.focus()
  }

  async function select(choice: LiteratureModel | null) {
    if (busy || saving || !bridge) return
    save(true)
    fail('')
    const serial = ++order.current
    try {
      const updated = await bridge.selectModel(choice)
      if (serial === order.current) {
        update(updated)
        onRevision(updated.revision)
      }
      restoreFocus.current = Boolean(
        menu.current && (document.activeElement === document.body || menu.current.contains(document.activeElement)),
      )
      show(false)
    } catch (e) {
      fail(message(e))
    } finally {
      save(false)
    }
  }

  const label = x('文献模型', 'Literature model')
  const follow = x('跟随当前会话', 'Follow current session')
  const mode = models?.selected
    ? x('独立', 'Separate')
    : models?.source === 'default'
      ? x('默认', 'Default')
      : x('跟随', 'Session')
  const current = models?.effective
  const title = current ? mode + ' · ' + routeName(current) : models ? unavailableModel(models) : error || label
  const searchLabel = x('搜索服务或模型', 'Search providers or models')
  const picker = (
    <span className="pill model-pill study-model-pill">
      <Button
        ref={trigger}
        variant="ghost"
        size="sm"
        className="model-trigger study-model-trigger"
        aria-label={label}
        aria-description={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        data-tooltip={title}
        disabled={busy || saving}
        onClick={toggle}
        onKeyDown={(event) => {
          if (open && event.key === 'Escape') return close()
          if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault()
            toggle()
          }
        }}
      >
        <ServiceMark
          provider={current?.provider}
          label={models && current ? providerName(models, current.provider) : label}
        />
        <span className="model-name">
          {current?.model ?? (models || error ? x('模型不可用', 'Unavailable') : label)}
        </span>
        <三角图标 className={open ? 'model-caret open' : 'model-caret'} />
      </Button>
      {open &&
        createPortal(
          <div
            id={menuId}
            ref={menu}
            className="model-menu study-model-menu"
            role="dialog"
            aria-label={label}
            tabIndex={-1}
            onKeyDown={navigate}
          >
            <div className="study-model-toolbar">
              {searchable ? (
                <input
                  type="search"
                  className="control study-model-search"
                  placeholder={searchLabel}
                  aria-label={searchLabel}
                  value={search}
                  onChange={(event) => filter(event.target.value)}
                />
              ) : (
                <strong>{label}</strong>
              )}
              <Button
                variant="ghost"
                size="icon"
                aria-label={x('关闭', 'Close')}
                data-tooltip={x('关闭', 'Close')}
                onClick={close}
              >
                <关闭图标 />
              </Button>
            </div>
            {error && <p role="alert">{error}</p>}
            {models ? (
              <>
                <Row
                  className="study-model-option"
                  active={!models.selected}
                  aria-label={follow}
                  aria-pressed={!models.selected}
                  disabled={saving || busy}
                  onClick={() => void select(null)}
                >
                  <对话描边图标 />
                  <span className="name">
                    {follow}
                    <small className="sub">{followLabel(models)}</small>
                  </span>
                  {!models.selected && <勾图标 className="model-check" />}
                </Row>
                {models.selected && !current && (
                  <p role="alert">
                    {routeName(models.selected)} · {unavailableModel(models)}
                  </p>
                )}
                <ModelOptions models={models} search={search} locked={saving || busy} onPick={select} />
                {models.choices.length > 0 && (
                  <p className="model-menu-foot">
                    {x(
                      '单独选择仅用于文献问答、翻译和提取，主会话模型保持不变。',
                      'Separate choices apply only to literature questions, translation and extraction. The main chat keeps its model.',
                    )}
                  </p>
                )}
              </>
            ) : error ? (
              <div className="study-model-toolbar">
                <Button variant="outline" size="sm" disabled={saving || busy} onClick={() => void refresh()}>
                  {x('重试', 'Retry')}
                </Button>
                <Button variant="outline" size="sm" disabled={saving || busy} onClick={() => void select(null)}>
                  {x('恢复跟随当前会话', 'Restore session model')}
                </Button>
              </div>
            ) : (
              <p>
                {bridge
                  ? x('正在读取模型…', 'Loading models…')
                  : x('请在 DAWN 桌面窗口使用模型', 'Open in DAWN desktop')}
              </p>
            )}
          </div>,
          document.body,
        )}
    </span>
  )
  return target ? createPortal(picker, target) : picker
}
