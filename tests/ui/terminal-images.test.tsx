import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TerminalImageShell } from '../../src/ui/terminal-images.js'
import { $lang } from '../../src/ui/i18n/index.js'
$lang.set('zh')
vi.mock('../../src/ui/terminal.js', () => ({ TerminalPane: ({ onInput, onSelection, selectionSource }: any) => <><textarea aria-label="Shell 输入" onKeyDown={e => { if (e.key === 'Enter') onInput('\r') }} /><button onClick={()=>onSelection?.({text:'输出片段',source:selectionSource,rect:{left:0,top:100,width:100,height:20}})}>选择终端片段</button></> }))
const id = '58b52380-f46a-4a64-8450-f66a696571c4'
const thumb = 'data:image/png;base64,iVBORw0KGgo='
const state = { mode: 'dawn' as const, sessionId: 'agent' }

function mount(mode = state) {
  let revision = 0, pending: any[] = []
  const get = vi.fn(async (op: string, p: any) => {
    if (op === 'getTerminalAgentQuotes') return {sessionId:'agent',revision:0,pending:[]}
    if (op === 'updateTerminalAgentAttachments') { revision++; pending = p.action === 'add' ? [{ id, name: '截图.png', thumbnail: thumb }] : []; }
    if (op === 'getTerminalAgentImage') return { id, name: '截图.png', dataUrl: thumb, thumbnail: thumb }
    return { sessionId: 'agent', revision, ...(p.afterRevision === revision ? {} : { pending }) }
  })
  const onInput = vi.fn()
  const view = render(<TerminalImageShell client={{ get: get as never }} terminalId="terminal" state={mode} chunks={[]} onInput={onInput} />)
  const box = screen.getByRole('textbox', { name: 'Shell 输入' })
  return { ...view, get, box, onInput }
}

it('stages pasted images for this Agent, previews and removes them without sending a message', async () => {
  const { get, box, onInput } = mount()
  const image = new File(['png'], '截图.png', { type: 'image/png' })
  fireEvent.paste(box, { clipboardData: { items: [], files: [image] } })
  const preview = await screen.findByRole('button', { name: '放大 截图.png' })
  expect(get).toHaveBeenCalledWith('updateTerminalAgentAttachments', expect.objectContaining({ terminalId: 'terminal', sessionId: 'agent', action: 'add' }))
  expect(onInput).not.toHaveBeenCalled()
  fireEvent.click(preview)
  await screen.findByRole('dialog', { name: '图片预览' })
  fireEvent.click(screen.getByRole('button', { name: '关闭图片预览' }))
  fireEvent.click(screen.getByRole('button', { name: '移除 截图.png' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: '放大 截图.png' })).toBeNull())
})

it('takes dropped images once and blocks Enter while the attachment is being accepted', async () => {
  const { box, get, onInput } = mount()
  fireEvent.drop(box, { dataTransfer: { files: [new File(['png'], '截图.png', { type: 'image/png' })] } })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(onInput).not.toHaveBeenCalled()
  await screen.findByRole('button', { name: '放大 截图.png' })
  expect(get.mock.calls.filter(x => x[0] === 'updateTerminalAgentAttachments')).toHaveLength(1)
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(onInput).toHaveBeenCalledWith('\r')
})

it('does not attach pictures in Normal mode or forward them to a hidden composer', async () => {
  const { box, get } = mount({ mode: 'normal' } as never)
  const hiddenComposer = vi.fn()
  document.addEventListener('paste', hiddenComposer)
  try {
    fireEvent.paste(box, { clipboardData: { items: [], files: [new File(['png'], 'a.png', { type: 'image/png' })] } })
    expect(get.mock.calls.filter(x => x[0] === 'updateTerminalAgentAttachments')).toHaveLength(0)
    expect(hiddenComposer).not.toHaveBeenCalled()
  } finally { document.removeEventListener('paste', hiddenComposer) }
})

it('does not open a late pending-image preview after exiting Agent mode', async () => {
  let finish!: (value: unknown) => void
  const get = vi.fn(async (op: string) => op === 'getTerminalAgentQuotes' ? {sessionId:'agent',revision:0,pending:[]} : op === 'getTerminalAgentImage'
    ? new Promise(resolve => { finish = resolve })
    : { sessionId: 'agent', revision: 1, pending: [{ id, name: '截图.png', thumbnail: thumb }] })
  const props = { client: { get: get as never }, terminalId: 't', chunks: [], onInput: vi.fn() }
  const view = render(<TerminalImageShell {...props} state={state} />)
  fireEvent.click(await screen.findByRole('button', { name: '放大 截图.png' }))
  await waitFor(() => expect(finish).toBeTypeOf('function'))
  view.rerender(<TerminalImageShell {...props} state={{ mode: 'normal' }} />)
  finish({ id, name: '截图.png', thumbnail: thumb, dataUrl: thumb })
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(screen.queryByRole('dialog', { name: '图片预览' })).toBeNull()
})

it('adds a Normal-mode selection to its linked conversation without sending Shell input', async()=>{
  const add=vi.fn(),onInput=vi.fn(),get=vi.fn(async()=>({sessionId:'agent',revision:0,pending:[]}))
  render(<TerminalImageShell client={{get:get as never}} terminalId="terminal" state={{mode:'normal',sessionId:'agent'}} chunks={[]} onInput={onInput} onSelectionConversation={add}/>)
  fireEvent.click(screen.getByRole('button',{name:'选择终端片段'}))
  fireEvent.click(screen.getByRole('button',{name:'添加到对话'}))
  await waitFor(()=>expect(add).toHaveBeenCalledWith(expect.objectContaining({text:'输出片段'}),'agent'))
  expect(onInput).not.toHaveBeenCalled()
})

it('drops separate images of the same name and size once each, excluding a returning export', async () => {
  const { box, get } = mount()
  const files = ['one', 'two', 'staged'].map(data => new File([data], '图.png', { type: 'image/png' }))
  window.dawn = { isDragExport: (file: File) => file === files[2] } as NonNullable<typeof window.dawn>
  try {
    fireEvent.drop(box, { dataTransfer: {
      files, items: files.map(file => ({ kind: 'file', type: file.type, getAsFile: () => file })),
    } })
    await screen.findByRole('button', { name: '放大 截图.png' })
    const add = get.mock.calls.find(([op]) => op === 'updateTerminalAgentAttachments')
    expect(add?.[1].images.map((image: { data: string }) => image.data)).toEqual(['one', 'two'].map(data => btoa(data)))
  } finally { delete window.dawn }
})
