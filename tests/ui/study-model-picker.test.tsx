import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LiteratureBridge, LiteratureModel, LiteratureModels } from '../../src/protocol/literature-window.js'
import { $lang } from '../../src/ui/i18n/index.js'
import { useStudyAI } from '../../src/ui/study/assistant.js'

const session = { provider: 'one', model: 'alpha' }
const other = { provider: 'two', model: 'alpha' }
const initial: LiteratureModels = {
  choices: [session, other], follow: session, source: 'session', selected: null, effective: session, revision: 's1',
}

beforeEach(() => {
  $lang.set('zh')
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(() => { delete window.literature })

const button = (name: string) => screen.getByRole('button', { name })
const send = () => fireEvent.click(button('request'))
const approve = async () => fireEvent.click(await screen.findByRole('button', { name: '同意并继续' }))

function mount(route = initial) {
  const ask = vi.fn<LiteratureBridge['ask']>().mockResolvedValue('answer')
  const models = vi.fn(async () => route)
  const selectModel = vi.fn(async (selected: LiteratureModel | null) => {
    route = { ...route, selected, effective: selected ?? route.follow, revision: selected ? 'manual' : 'back' }
    return route
  })
  const onReply = vi.fn()
  const failed = vi.fn()
  const removed = vi.fn()
  const batch = new AbortController()
  let notify!: () => void
  window.literature = {
    models,
    onModelsChanged: (listener: () => void) => { notify = listener; return removed },
    selectModel, ask, cancelAsk: vi.fn(async () => {}),
  } as unknown as LiteratureBridge
  function App() {
    const ai = useStudyAI()
    return (
      <>
        {ai.picker}{ai.dialog}
        <button disabled={ai.busy} onClick={() => void ai.ask('read', 'one page', undefined, onReply).catch(failed)}>request</button>
        <button disabled={ai.busy} onClick={() => void ai.ask('batch', 'paper', batch.signal).catch(failed)}>batch</button>
      </>
    )
  }
  const view = render(<App />)
  return { ask, failed, onReply, selectModel, removed, view, models,
    change: async (next: LiteratureModels, announce = true) => {
      route = next
      if (announce) await act(async () => notify())
    },
  }
}

it('uses explicit provider and model pairs, filters the directory and restores follow without a model call', async () => {
  const { selectModel, ask, view, removed } = mount()
  const menu = button('文献模型')
  await waitFor(() => expect(menu.title).toContain('one/alpha'))
  fireEvent.click(menu)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'TWO' } })
  expect(screen.queryByRole('button', { name: 'one/alpha' })).toBeNull()
  fireEvent.click(button('two/alpha'))
  await waitFor(() => expect(menu.title).toContain('two/alpha'))
  expect(selectModel).toHaveBeenCalledWith(other)
  fireEvent.click(menu)
  expect(button('two/alpha').getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(button('跟随当前会话'))
  await waitFor(() => expect(menu.title).toContain('one/alpha'))
  expect(selectModel).toHaveBeenLastCalledWith(null)
  expect(ask).not.toHaveBeenCalled()
  view.unmount()
  expect(removed).toHaveBeenCalled()
})

it('invalidates a visible confirmation when the main session changes, even for the same model name', async () => {
  const { ask, change, failed, onReply } = mount()
  send()
  const allow = await screen.findByText('同意并继续')
  await change({ ...initial, revision: 's2' })
  expect(allow.hasAttribute('disabled')).toBe(true)
  fireEvent.click(button('取消'))
  await waitFor(() => expect(failed).toHaveBeenCalled())
  expect(ask).not.toHaveBeenCalled()
  send()
  await approve()
  await waitFor(() => expect(onReply).toHaveBeenCalledWith('one/alpha'))
  expect(ask).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('one page'), 'one/alpha', 's2')
  send()
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(2))
  await change({ ...initial, revision: 's3' })
  send()
  await screen.findByText('确认文献模型')
  expect(ask).toHaveBeenCalledTimes(2)
})

it('checks the approved route immediately before sending even if a notification was missed', async () => {
  const { change, ask, failed } = mount()
  send()
  await screen.findByText('确认文献模型')
  await change({ ...initial, revision: 'changed-endpoint' }, false)
  await approve()
  await waitFor(() => expect(failed).toHaveBeenCalled())
  expect(ask).not.toHaveBeenCalled()
})

it('never splits a multi-paper job across two approved routes', async () => {
  const { ask, change, failed, onReply } = mount()
  fireEvent.click(button('batch'))
  await approve()
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
  await change({ ...initial, selected: other, effective: other, revision: 'new' })
  send()
  await approve()
  await waitFor(() => expect(onReply).toHaveBeenCalledWith('two/alpha'))
  fireEvent.click(button('batch'))
  await waitFor(() => expect(failed).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('已停止') })))
  expect(ask).toHaveBeenCalledTimes(2)
})

it('never silently substitutes the default for an unavailable override or a CLI session', async () => {
  const { ask, failed, change } = mount({ ...initial, choices: [session], selected: other, effective: null })
  send()
  await waitFor(() => expect(failed).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('重新选择') })))
  fireEvent.click(button('文献模型'))
  expect(screen.getByRole('alert').textContent).toContain('two/alpha')
  fireEvent.click(button('关闭'))
  await change({ ...initial, source: 'unavailable', follow: null, effective: null, revision: 'cli' })
  send()
  await waitFor(() => expect(failed).toHaveBeenLastCalledWith(expect.objectContaining({ message: expect.stringContaining('单独选择') })))
  expect(ask).not.toHaveBeenCalled()
})

it('refreshes when refocused and discards a slower, obsolete provider response', async () => {
  const { change, models } = mount()
  const menu = button('文献模型')
  await waitFor(() => expect(menu.title).toContain('one/alpha'))
  const pending = Promise.withResolvers<LiteratureModels>()
  models.mockReturnValueOnce(pending.promise)
  fireEvent.focus(window)
  await change({ ...initial, selected: other, effective: other, revision: 'new' })
  expect(menu.title).toContain('two/alpha')
  await act(async () => pending.resolve(initial))
  expect(menu.title).toContain('two/alpha')
  await change(initial, false)
  fireEvent.focus(window)
  await waitFor(() => expect(menu.title).toContain('one/alpha'))
})

it('can explicitly clear an invalid saved model without sending any paper text', async () => {
  const { ask, models, selectModel } = mount()
  models.mockRejectedValueOnce(Error('文献模型设置损坏'))
  fireEvent.click(button('文献模型'))
  fireEvent.click(await screen.findByText('恢复跟随当前会话'))
  await waitFor(() => expect(selectModel).toHaveBeenCalledWith(null))
  expect(ask).not.toHaveBeenCalled()
})
