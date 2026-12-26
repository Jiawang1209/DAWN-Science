import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CodeEditorDiff } from '../../src/ui/code-editor-diff.js'
import { AgentMarkdown } from '../../src/ui/markdown.js'
import { CodeEditingContext } from '../../src/ui/code-editing-context.js'
import * as codeVisibility from '../../src/ui/code-block-visibility.js'
import type { ScriptEditRequest } from '../../src/ui/code-editor-ai.js'

const baseline = 'library(ggplot2)\np <- ggplot(iris)\nprint(p)\n'
const request: ScriptEditRequest = {
  id: 'request-a', documentId: 'doc-a', scopeKey: 'scope-a', sessionId: 'session-a',
  language: 'R', label: '/work/analysis.R', baseline,
  selection: { from: baseline.indexOf('print(p)'), to: baseline.indexOf('print(p)') + 8, text: 'print(p)', fromLine: 3, toLine: 3 },
  prompt: 'a complete source request',
}
const revised = baseline.replace('print(p)', 'print(p + theme_minimal())')

Object.defineProperties(HTMLDialogElement.prototype, {
  showModal: { configurable: true, writable: true, value() {} },
  close: { configurable: true, writable: true, value() {} },
})
beforeEach(() => {
  vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function (this: HTMLDialogElement) { this.setAttribute('open', '') })
  vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (this: HTMLDialogElement) { this.removeAttribute('open') })
})
afterEach(() => vi.restoreAllMocks())

describe('script modification review', () => {
  it('runs only the reviewed fragment when the user explicitly chooses selection mode', () => {
    const onApply = vi.fn()
    render(<CodeEditorDiff canRun request={request} code="print(42)" onApply={onApply} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('radio', { name: /^仅替换所选代码$/ }))
    expect(screen.queryByText('应用并运行整个脚本')).toBeNull()
    expect(onApply).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('应用并运行 L3'))
    expect(onApply).toHaveBeenCalledExactlyOnceWith('selection', [], expect.objectContaining({ text: 'print(42)', fromLine: 3 }))
  })

  it('reviews linked revisions as a whole script without referring to a selection', () => {
    render(<CodeEditorDiff request={{ ...request, source: 'linked' }} code={revised} onApply={() => {}} onClose={() => {}} />)
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.getByText('基于发送时的完整草稿')).toBeTruthy()
    expect(screen.queryByText('原选区：L3–3')).toBeNull()
  })

  it('shows the original destination and actual line diff before allowing an explicit apply', () => {
    const onApply = vi.fn(), onClose = vi.fn()
    const { container } = render(<CodeEditorDiff request={request} code={revised} onApply={onApply} onClose={onClose} />)
    const dialog = screen.getByRole('dialog', { name: /^审阅脚本修改$/ })
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()
    expect(within(dialog).getByText('修改目标：/work/analysis.R')).toBeTruthy()
    expect(within(dialog).getByText('原选区：L3–3')).toBeTruthy()
    expect(container.querySelector('.code-editor-diff')).toBeNull() // Modal is outside any clipped dock.
    expect(dialog.querySelector('[data-kind="del"]')?.textContent).toContain('print(p)')
    expect(dialog.querySelector('[data-kind="add"]')?.textContent).toContain('print(p + theme_minimal())')
    expect(onApply).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: /^应用到原脚本$/ }))
    expect(onApply).toHaveBeenCalledExactlyOnceWith('document')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('can explicitly treat a returned fragment as a replacement for just the selected range', () => {
    const onApply = vi.fn()
    render(<CodeEditorDiff request={request} code="print(p + theme_bw())" onApply={onApply} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('radio', { name: /^仅替换所选代码$/ }))
    const dialog = screen.getByRole('dialog')
    expect(dialog.querySelectorAll('[data-kind="del"]')).toHaveLength(1)
    expect(dialog.querySelector('[data-kind="context"]')?.textContent).toContain('library(ggplot2)')
    expect(onApply).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /^应用到原脚本$/ }))
    expect(onApply).toHaveBeenCalledExactlyOnceWith('selection')
  })

  it('blocks unchanged candidates and stale draft errors without invoking apply', () => {
    const onApply = vi.fn()
    const panel = render(<CodeEditorDiff request={request} code={baseline} onApply={onApply} onClose={() => {}} />)
    expect(screen.getByText('AI 回复与原脚本相同，没有可应用的修改')).toBeTruthy()
    expect(screen.getByRole('button', { name: /^应用到原脚本$/ }).hasAttribute('disabled')).toBe(true)
    panel.rerender(<CodeEditorDiff request={request} code={revised} onApply={onApply} onClose={() => {}} problem="草稿已改变，请重新带入对话" />)
    expect(screen.getByRole('alert').textContent).toBe('草稿已改变，请重新带入对话')
    fireEvent.click(screen.getByRole('button', { name: /^应用到原脚本$/ }))
    expect(onApply).not.toHaveBeenCalled()
  })

  it('blocks oversized responses whose exact diff cannot be reviewed', () => {
    const onApply = vi.fn()
    render(<CodeEditorDiff request={request} code={'x'.repeat(2 * 1024 * 1024)} onApply={onApply} onClose={() => {}} />)
    expect(screen.getByRole('alert').textContent).toBeTruthy()
    expect(screen.getByRole('button', { name: /^应用到原脚本$/ }).hasAttribute('disabled')).toBe(true)
    expect(onApply).not.toHaveBeenCalled()
  })

  it('closes on native Escape cancellation, backdrop and close button, restoring the opener focus', () => {
    function Host() {
      const [open, setOpen] = useState(false)
      return <><button onClick={() => setOpen(true)}>查看差异</button>{open ? <CodeEditorDiff request={request} code={revised} onApply={() => {}} onClose={() => setOpen(false)} /> : null}</>
    }
    render(<Host />)
    const opener = screen.getByRole('button', { name: /^查看差异$/ })
    opener.focus(); fireEvent.click(opener)
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
    fireEvent.click(opener)
    fireEvent.click(screen.getByRole('dialog'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
    fireEvent.click(opener)
    fireEvent.click(screen.getByRole('button', { name: /^收起差异预览$/ }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('restores the actual markdown review trigger after a pointer click that leaves the composer focused', async () => {
    function Host() {
      const [open, setOpen] = useState(false)
      return <>
        <textarea aria-label="Draft composer" />
        <CodeEditingContext.Provider value={{ openCode: () => {}, openFile: () => {}, editReply: () => ({ status: 'pending', requestId: request.id }), reviewCode: () => setOpen(true) }}>
          <AgentMarkdown streaming={false} sourceId="review-reply" text={`\`\`\`r\n${revised}\`\`\``} />
        </CodeEditingContext.Provider>
        {open ? <CodeEditorDiff request={request} code={revised} onApply={() => {}} onClose={() => setOpen(false)} /> : null}
      </>
    }
    render(<Host />)
    const opener = await screen.findByRole('button', { name: /^查看差异$/ })
    screen.getByRole('textbox', { name: 'Draft composer' }).focus()
    // fireEvent.click leaves focus where it was, as macOS pointer activation can.
    fireEvent.click(opener)
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it.each([false, true])('restores focus in the same block after lazy highlighting (replace toolbar button: %s)', async replace => {
    const reveals = new Map<Element, () => void>()
    vi.spyOn(codeVisibility, 'observeCodeBlockVisibility').mockImplementation((element, visible) => { reveals.set(element, visible); return () => {} })
    function Host() {
      const [open, setOpen] = useState(false)
      return <>
        <CodeEditingContext.Provider value={{ openCode: () => {}, openFile: () => {}, editReply: () => ({ status: 'pending', requestId: request.id }), reviewCode: () => setOpen(true) }}>
          <AgentMarkdown streaming={false} sourceId="unrelated-reply" text={'```python\nprint("unrelated")\n```'} />
          <AgentMarkdown streaming={false} sourceId="lazy-review-reply" text={`\`\`\`r\n${revised}\`\`\``} />
        </CodeEditingContext.Provider>
        {open ? <CodeEditorDiff request={request} code={revised} onApply={() => {}} onClose={() => setOpen(false)} /> : null}
      </>
    }
    render(<Host />)
    const original = (await screen.findAllByRole('button', { name: /^查看差异$/ }))[1]!
    const wrapper = original.closest('[data-code-highlighted]')!
    expect(wrapper.getAttribute('data-code-highlighted')).toBe('false')
    fireEvent.click(original)
    act(() => { reveals.get(wrapper)!() })
    expect(original.isConnected).toBe(true)
    expect(wrapper.isConnected).toBe(true)
    expect(wrapper.getAttribute('data-code-highlighted')).toBe('true')
    // Highlighting now keeps the toolbar mounted. Also cover the fallback for a replaced button.
    if (replace) original.replaceWith(original.cloneNode(true))
    const target = screen.getAllByRole('button', { name: /^查看差异$/ })[1]!
    expect(target === original).toBe(!replace)
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(target)
  })
})

it('navigates separated changes and expands all omitted context without changing the candidate', () => {
  const before = Array.from({ length: 500 }, (_, n) => 'value_' + n + ' = 0').join('\n')
  const after = before.replace('value_20 = 0', 'value_20 = 1').replace('value_480 = 0', 'value_480 = 2')
  const apply = vi.fn()
  render(<CodeEditorDiff request={{ ...request, source: 'linked', baseline: before }} code={after} onApply={apply} onClose={() => {}} />)
  const dialog = screen.getByRole('dialog')
  expect(dialog.querySelectorAll('[data-kind="context"]')).toHaveLength(12)
  expect(dialog.querySelector('[data-current]')?.textContent).toContain('value_20 = 0')
  fireEvent.click(screen.getByText('后一处变更'))
  expect(dialog.querySelector('[data-current]')?.textContent).toContain('value_480 = 0')
  fireEvent.click(screen.getByText('显示完整代码'))
  expect(dialog.querySelectorAll('[data-kind="context"]')).toHaveLength(498)
  fireEvent.click(screen.getByText('折叠未改行'))
  fireEvent.click(screen.getByText('前一处变更'))
  expect(dialog.querySelector('[data-current]')?.textContent).toContain('value_20 = 0')
  expect(apply).not.toHaveBeenCalled()
})
