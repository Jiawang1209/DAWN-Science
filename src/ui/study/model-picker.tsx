import { useCallback, useEffect, useRef, useState } from 'react'
import type { LiteratureModel, LiteratureModels } from '../../protocol/literature-window.js'
import { 模型图标, 下拉图标, 勾图标 } from '../icons.js'
import { Button } from '../primitives.js'
import { message, Modal, x } from './common.js'

export const routeName = (model: LiteratureModel) => model.provider + '/' + model.model

export function unavailableModel(models: LiteratureModels) {
  if (models.selected)
    return x('单独选择的模型已不可用。请重新选择文献模型或恢复跟随。', 'The selected model is unavailable. Choose another model or follow the session.')
  if (models.source === 'unavailable' && models.choices.length)
    return x('当前会话没有可跟随的 API 模型。请单独选择文献模型。', 'No API model is available for this session. Choose a literature model.')
  return x('请在主窗口的「模型服务」中配置 API 模型。', 'Configure an API model under Model services in the main window.')
}

function followLabel(models: LiteratureModels) {
  if (!models.follow) return unavailableModel({ ...models, selected: null })
  const name = routeName(models.follow)
  if (models.source === 'default') return x('无活动会话，使用 DAWN 默认模型', 'No active session. Using the DAWN default') + ' · ' + name
  return name
}

// Only the literature window subscribes. The host owns both the provider list
// and the saved choice, so this view cannot switch or persist a chat model.
export function StudyModelPicker({ busy, onRevision }: { busy: boolean; onRevision: (revision: string) => void }) {
  const [models, update] = useState<LiteratureModels>()
  const [open, show] = useState(false)
  const [search, filter] = useState('')
  const [saving, save] = useState(false)
  const [error, fail] = useState('')
  const order = useRef(0)
  const bridge = window.literature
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
      show(false)
    } catch (e) {
      fail(message(e))
    } finally {
      save(false)
    }
  }

  const label = x('文献模型', 'Literature model')
  const follow = x('跟随当前会话', 'Follow current session')
  const mode = models?.selected ? x('独立', 'Separate') :
    models?.source === 'default' ? x('默认', 'Default') : x('跟随', 'Session')
  const current = models?.effective
  const title = current ? mode + ' · ' + routeName(current) : models ? unavailableModel(models) : error || label
  const term = search.toLowerCase().trim()
  const choices = open ? models?.choices.filter((m) => routeName(m).toLowerCase().includes(term)) : undefined
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="study-model-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={title}
        disabled={busy || saving}
        onClick={() => {
          filter('')
          show(true)
          void refresh()
        }}
      >
        <模型图标 />
        <span>{current ? mode + ' · ' + current.model : models || error ? x('模型不可用', 'Unavailable') : label}</span>
        <下拉图标 />
      </Button>
      {open && (
        <Modal title={label} close={() => show(false)}>
          {error && <p role="alert">{error}</p>}
          {models ? (
            <>
              <Button
                variant="ghost"
                size="menu-row"
                className="study-model-option"
                aria-label={follow}
                aria-pressed={!models.selected}
                disabled={saving || busy}
                onClick={() => void select(null)}
              >
                <span>{follow}<small>{followLabel(models)}</small></span>
                {!models.selected && <勾图标 />}
              </Button>
              {models.selected && !current && <p role="alert">{routeName(models.selected)} · {unavailableModel(models)}</p>}
              <div>
                <strong>{x('单独选择', 'Use a separate model')}</strong>
                <p className="study-caption">
                  {x('用于文献问答、翻译和提取。主会话继续使用原模型。', 'Use this model for literature questions, translations and extraction. The main chat keeps its own model.')}
                </p>
              </div>
              {models.choices.length > 0 ? (
                <>
                  <input
                    type="search"
                    className="study-model-search"
                    placeholder={x('搜索服务或模型', 'Search providers or models')}
                    aria-label={x('搜索服务或模型', 'Search providers or models')}
                    value={search}
                    onChange={(event) => filter(event.target.value)}
                  />
                  <div className="study-model-options">
                    {choices?.length ? choices.map((choice) => {
                      const picked = models.selected?.provider === choice.provider && models.selected.model === choice.model
                      return (
                        <Button
                          key={JSON.stringify([choice.provider, choice.model])}
                          variant="ghost"
                          size="menu-row"
                          className="study-model-option"
                          aria-label={routeName(choice)}
                          aria-pressed={picked}
                          disabled={saving || busy}
                          onClick={() => void select(choice)}
                        >
                          <span>{choice.model}<small>{choice.provider}</small></span>
                          {picked && <勾图标 />}
                        </Button>
                      )
                    }) : <p className="study-caption">{x('没有匹配的模型', 'No matching models')}</p>}
                  </div>
                </>
              ) : <p>{x('暂无可选模型。请在主窗口的「模型服务」中添加服务和模型。', 'No models available. Add a provider and model under Model services in the main window.')}</p>}
            </>
          ) : error ? (
            <div className="study-actions">
              <Button variant="outline" size="sm" onClick={() => void refresh()}>{x('重试', 'Retry')}</Button>
              <Button variant="outline" size="sm" disabled={saving || busy} onClick={() => void select(null)}>
                {x('恢复跟随当前会话', 'Restore session model')}
              </Button>
            </div>
          ) : <p>{x('正在读取模型…', 'Loading models…')}</p>}
        </Modal>
      )}
    </>
  )
}
