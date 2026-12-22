import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConversationView, EmptyConversation } from '../../src/ui/views.js'
import { $drafts, setDraft } from '../../src/ui/state/view.js'
import type { SessionSummary } from '../../src/protocol/index.js'

const session: SessionSummary = { sessionId: 'paste-A', projectId: 'p1', agentId: 'ds-chat', kind: 'native', pinned: false, sortOrder: 0, state: 'alive', createdAt: '2026-10-15' }
afterEach(() => { delete window.dawn })

function mount(kind: 'welcome' | 'conversation') {
  const onSend = vi.fn()
  const view = render(kind === 'welcome'
    ? <EmptyConversation agents={['ds-chat']} onStart={onSend} onOpenSettings={() => {}} />
    : <ConversationView session={session} items={[]} onSend={onSend} />)
  const box = screen.getByPlaceholderText(/输入问题/) as HTMLTextAreaElement
  fireEvent.change(box, { target: { value: '前段后段尾部' } })
  return { ...view, box, onSend }
}
function paste(box: HTMLTextAreaElement, text = 'data.csv', start = 2, end = start) {
  box.focus(); box.setSelectionRange(start, end)
  fireEvent.paste(box, { clipboardData: { files: [], items: [], getData: (type: string) => type === 'text/plain' ? text : '' } })
}
function bridge(read: () => Promise<string[]>) {
  window.dawn = { clipboardFiles: read } as NonNullable<typeof window.dawn>
}

for (const kind of ['welcome', 'conversation'] as const) {
  describe(`文件名文本粘贴 · ${kind}`, () => {
    it('在光标处插入，光标停在新文字之后', async () => {
      bridge(async () => [])
      const { box } = mount(kind)
      paste(box)
      await waitFor(() => expect(box.value).toBe('前段data.csv后段尾部'))
      expect([box.selectionStart, box.selectionEnd]).toEqual([10, 10])
    })
    it('替换选区，保留前后文字', async () => {
      bridge(async () => [])
      const { box } = mount(kind)
      paste(box, 'data.csv', 2, 4)
      await waitFor(() => expect(box.value).toBe('前段data.csv尾部'))
    })
    it('系统读取失败也按原选区回退', async () => {
      bridge(async () => { throw new Error('clipboard unavailable') })
      const { box } = mount(kind)
      paste(box, 'data.csv', 2, 4)
      await waitFor(() => expect(box.value).toBe('前段data.csv尾部'))
    })
    it('真正的系统文件仍进入附件栏，保留等待期间输入的新字', async () => {
      let resolve!: (paths: string[]) => void
      bridge(() => new Promise(r => { resolve = r }))
      const { box } = mount(kind)
      paste(box)
      fireEvent.change(box, { target: { value: '前段后段尾部新字' } })
      await act(async () => resolve(['/tmp/data.csv']))
      expect(box.value).toBe('前段后段尾部新字 @data.csv ')
      expect(document.querySelectorAll('.at-rail-row')).toHaveLength(1)
    })
    it('没有桌面桥接时也不能吞文字', async () => {
      const { box } = mount(kind)
      paste(box)
      await waitFor(() => expect(box.value).toBe('前段data.csv后段尾部'))
    })
    it('等待期间继续输入并移动光标，不覆盖新字，也不改粘贴位置', async () => {
      let resolve!: (paths: string[]) => void
      bridge(() => new Promise(r => { resolve = r }))
      const { box } = mount(kind)
      paste(box)
      fireEvent.change(box, { target: { value: '前段后段尾部新字' } })
      box.setSelectionRange(8, 8)
      await act(async () => resolve([]))
      expect(box.value).toBe('前段data.csv后段尾部新字')
    })
    it('卸载后的迟到粘贴不能写进新输入框', async () => {
      let resolve!: (paths: string[]) => void
      bridge(() => new Promise(r => { resolve = r }))
      const { box, unmount } = mount(kind)
      paste(box); unmount()
      const fresh = mount(kind)
      await act(async () => resolve([]))
      expect(fresh.box.value).toBe('前段后段尾部')
    })
    it('异步结果返回时不打断中文组词，组词结束后再落下粘贴', async () => {
      let resolve!: (paths: string[]) => void
      bridge(() => new Promise(r => { resolve = r }))
      const { box } = mount(kind)
      paste(box)
      fireEvent.compositionStart(box)
      box.value = '前段后段尾部zh'
      await act(async () => resolve([]))
      expect(box.value).toBe('前段后段尾部zh')
      box.value = '前段后段尾部中文'
      fireEvent.compositionEnd(box)
      await waitFor(() => expect(box.value).toBe('前段data.csv后段尾部中文'))
    })
    it('等待期间在粘贴位置前插字，原选区跟着移动', async () => {
      let resolve!: (paths: string[]) => void
      bridge(() => new Promise(r => { resolve = r }))
      const { box } = mount(kind)
      paste(box, 'data.csv', 2, 4)
      fireEvent.change(box, { target: { value: '新前段后段尾部' } })
      await act(async () => resolve([]))
      expect(box.value).toBe('新前段data.csv尾部')
    })
    it('重复字符中的实际编辑位置由 beforeinput 选区决定', async () => {
      let resolve!: (paths: string[]) => void
      bridge(() => new Promise(r => { resolve = r }))
      const { box } = mount(kind)
      fireEvent.change(box, { target: { value: 'aaaaX' } })
      paste(box, 'a.csv')
      box.setSelectionRange(0, 0)
      fireEvent(box, new InputEvent('beforeinput', { inputType: 'insertText', data: 'a', bubbles: true }))
      fireEvent.input(box, { target: { value: 'aaaaaX', selectionStart: 1, selectionEnd: 1 }, inputType: 'insertText', data: 'a' })
      await act(async () => resolve([]))
      expect(box.value).toBe('aaaa.csvaaX')
    })
    it('两次粘贴即使查询逆序返回，也按粘贴顺序插入', async () => {
      const resolves: ((paths: string[]) => void)[] = []
      bridge(() => new Promise(r => { resolves.push(r) }))
      const { box } = mount(kind)
      paste(box, 'a.csv'); paste(box, 'b.csv')
      await act(async () => resolves[1]!([]))
      expect(box.value).toBe('前段后段尾部')
      await act(async () => resolves[0]!([]))
      expect(box.value).toBe('前段a.csvb.csv后段尾部')
    })
  })
}

it('同一个 ConversationView 切换会话后，旧请求不能污染新草稿', async () => {
  let resolve!: (paths: string[]) => void
  bridge(() => new Promise(r => { resolve = r }))
  const { box, rerender } = mount('conversation')
  paste(box)
  setDraft('paste-B', '另一段草稿')
  rerender(<ConversationView session={{ ...session, sessionId: 'paste-B' }} items={[]} onSend={() => {}} />)
  await act(async () => resolve([]))
  expect(box.value).toBe('另一段草稿')
  expect($drafts.get()['paste-B']).toBe('另一段草稿')
})

function pasteWithImage(target: Document | HTMLTextAreaElement, formats: Record<string, string>) {
  const image = new File(['png'], 'image.png', { type: 'image/png' })
  return fireEvent.paste(target, { clipboardData: {
    items: [{ kind: 'file', type: image.type, getAsFile: () => image }],
    files: [image],
    getData: (format: string) => formats[format] ?? '',
  } })
}

for (const kind of ['welcome', 'conversation'] as const) {
  describe(`图文混合粘贴 · ${kind}`, () => {
    it('Excel 纯文本优先，按选区替换并保留行、空列和单份图片', async () => {
      const { box } = mount(kind)
      box.focus()
      box.setSelectionRange(2, 4)
      const text = '项目\t\t值\r\n甲\t\t12'
      expect(pasteWithImage(box, { 'text/plain': text, 'text/html': '<table><tr><td>备用格式</td></tr></table>' })).toBe(false)
      const inserted = text.replace('\r\n', '\n')
      expect(box.value).toBe('前段' + inserted + '尾部')
      expect([box.selectionStart, box.selectionEnd]).toEqual([2 + inserted.length, 2 + inserted.length])
      await waitFor(() => expect(document.querySelectorAll('.attached-one')).toHaveLength(1))
      expect(box.value).toBe('前段' + inserted + '尾部')
    })
    it('只有 HTML 与图片时，读 Word / PPT 的可见段落、换行和表格，不渲染标记', async () => {
      const { box } = mount(kind)
      box.focus()
      box.setSelectionRange(2, 2)
      pasteWithImage(box, { 'text/plain': '\uFFFC', 'text/html': `未选中<!--StartFragment--><style>p { color: blue }</style>
        <p>标题 &amp; <b>正文</b><br>换行</p><p>下一段</p>
        <span hidden>忽略</span><script>不执行</script><img src="file:///ignored">
        <table><tr><th>甲</th><th>乙</th></tr><tr><td hidden>隐藏</td><td>2</td></tr></table><!--EndFragment-->未选中` })
      await waitFor(() => expect(document.querySelectorAll('.attached-one')).toHaveLength(1))
      expect(box.value).toBe('前段标题 & 正文\n换行\n下一段\n甲\t乙\n\t2后段尾部')
      expect(document.querySelector('img[src="file:///ignored"]')).toBeNull()
    })
    it('只有图片时不删除选区，Finder 文件路径不作为文本插入', async () => {
      const { box } = mount(kind)
      box.focus()
      box.setSelectionRange(2, 4)
      pasteWithImage(box, { 'text/html': '<img alt="图片">' })
      pasteWithImage(box, { 'text/uri-list': 'file:///tmp/image.png', 'text/plain': 'image.png' })
      await waitFor(() => expect(document.querySelectorAll('.attached-one')).toHaveLength(2))
      expect(box.value).toBe('前段后段尾部')
      expect([box.selectionStart, box.selectionEnd]).toEqual([2, 4])
    })
    it('页面级粘贴保留图文和 @ 保护', async () => {
      const { box } = mount(kind)
      box.setSelectionRange(2, 2)
      box.blur()
      pasteWithImage(document, { 'text/plain': '@R 示例' })
      await waitFor(() => expect(document.querySelectorAll('.attached-one')).toHaveLength(1))
      expect(box.value).toBe('前段@\u2060R 示例后段尾部')
    })
  })
}

for (const kind of ['welcome', 'conversation'] as const) {
  describe(`等待粘贴图片 · ${kind}`, () => {
    it('连续回车只发一次，正文和图片一起提交，不污染下一条草稿', async () => {
      const { box, onSend } = mount(kind)
      box.focus()
      pasteWithImage(box, { 'text/plain': '图注' })
      fireEvent.submit(box.form!)
      fireEvent.submit(box.form!)
      expect(onSend).not.toHaveBeenCalled()
      await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1))
      const args = onSend.mock.calls[0]!
      expect(args[kind === 'welcome' ? 1 : 0]).toContain('图注')
      expect(args[kind === 'welcome' ? 3 : 1]).toHaveLength(1)
      expect(box.value).toBe('')
      expect(document.querySelectorAll('.attached-one')).toHaveLength(0)
    })

    it('等待期间改写正文则取消自动发送，保留修改和图片', async () => {
      const { box, onSend } = mount(kind)
      pasteWithImage(document, { 'text/plain': '图注' })
      fireEvent.submit(box.form!)
      fireEvent.change(box, { target: { value: '还在修改' } })
      await waitFor(() => expect(document.querySelectorAll('.attached-one')).toHaveLength(1))
      expect(onSend).not.toHaveBeenCalled()
      expect(box.value).toBe('还在修改')
    })

    it('读图失败不单发文字，保留草稿并允许再次发送', async () => {
      const { box, onSend } = mount(kind)
      const reader = vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementationOnce(function (this: FileReader) {
        queueMicrotask(() => this.dispatchEvent(new ProgressEvent('error')))
      })
      try {
        pasteWithImage(box, { 'text/plain': '图注' })
        fireEvent.submit(box.form!)
        await screen.findByText(/读不出这张图/)
        expect(onSend).not.toHaveBeenCalled()
        expect(box.value).toContain('图注')
        fireEvent.submit(box.form!)
        expect(onSend).toHaveBeenCalledTimes(1)
      } finally {
        reader.mockRestore()
      }
    })
  })
}

it('连续两次粘图后立即发送，等两批图片都到齐', async () => {
  const { box, onSend } = mount('conversation')
  pasteWithImage(box, { 'text/plain': '第一张' })
  pasteWithImage(box, { 'text/plain': '第二张' })
  fireEvent.submit(box.form!)
  await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1))
  expect(onSend.mock.calls[0]![0]).toContain('第一张第二张')
  expect(onSend.mock.calls[0]![1]).toHaveLength(2)
  expect(document.querySelectorAll('.attached-one')).toHaveLength(0)
})

it('粘图后立即提交并切换会话，不发送旧草稿或把图片挂到新会话', async () => {
  const { box, onSend, rerender } = mount('conversation')
  const read = FileReader.prototype.readAsDataURL
  let resume!: () => Promise<void>
  const reader = vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementationOnce(function (this: FileReader, file) {
    resume = () => new Promise(resolve => {
      this.addEventListener('loadend', () => resolve())
      read.call(this, file)
    })
  })
  try {
    pasteWithImage(box, { 'text/plain': '旧图注' })
    fireEvent.submit(box.form!)
    await waitFor(() => expect(resume).toBeDefined())
    setDraft('paste-C', '新会话')
    rerender(<ConversationView session={{ ...session, sessionId: 'paste-C' }} items={[]} onSend={onSend} />)
    await act(resume)
    expect(onSend).not.toHaveBeenCalled()
    expect(box.value).toBe('新会话')
    expect(document.querySelectorAll('.attached-one')).toHaveLength(0)
  } finally {
    reader.mockRestore()
  }
})

for (const kind of ['welcome', 'conversation'] as const) {
  it(`同名同大小的两张图片都发送一次，避免按文件名合并 · ${kind}`, async () => {
    const { box, onSend } = mount(kind)
    const files = ['one', 'two'].map(data => new File([data], '图.png', { type: 'image/png' }))
    fireEvent.paste(box, { clipboardData: {
      files,
      items: files.map(file => ({ kind: 'file', type: file.type, getAsFile: () => file })),
      getData: () => '',
    } })
    fireEvent.submit(box.form!)
    await waitFor(() => expect(onSend).toHaveBeenCalledOnce())
    expect(onSend.mock.calls[0]![kind === 'welcome' ? 3 : 1]).toEqual(
      ['one', 'two'].map(data => expect.objectContaining({ data: btoa(data) })))
  })
}
