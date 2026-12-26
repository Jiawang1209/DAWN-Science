import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { WorkbenchClient } from '../../src/ui/client.js'
import { PdfReader } from '../../src/ui/pdf-reader.js'
import { PdfReadingProvider } from '../../src/ui/pdf-reading-context.js'
import { loadPdf } from '../../src/ui/pdf-engine.js'

vi.mock('../../src/ui/pdf-engine.js', () => ({ loadPdf: vi.fn() }))
vi.mock('../../src/ui/pdf-page.js', () => ({ PdfPage: () => null }))
vi.mock('../../src/ui/pdf-outline.js', () => ({ PdfOutline: () => <aside>Bookmarks</aside> }))

let originalScrollTo: typeof HTMLElement.prototype.scrollTo
beforeEach(() => {
  originalScrollTo = HTMLElement.prototype.scrollTo
  HTMLElement.prototype.scrollTo = vi.fn()
})
afterEach(() => { HTMLElement.prototype.scrollTo = originalScrollTo })

const button = (name: string) => screen.getByRole('button', { name })
async function openReader() {
  const getTextContent = vi.fn(async () => ({ items: [{ str: 'needle' }] }))
  const getPage = async () => ({ getViewport: () => ({ width: 450, height: 660 }), getTextContent, cleanup: vi.fn() })
  vi.mocked(loadPdf).mockReturnValue({
    task: { promise: Promise.resolve({ numPages: 3, getPage }) },
    fingerprint: Promise.resolve('a'.repeat(64)),
    destroy: async () => {},
  } as unknown as ReturnType<typeof loadPdf>)
  const client = { get: async (operation: string) => {
    if (operation === 'getPdfReading') return { revision: 0, zoom: 1, page: 2, annotations: [] }
    if (operation === 'getLiteratureLibrary') return { libraries: [{id:'lib',name:'L'}], papers: [
      {id:'p',libraryId:'lib',title:'Paper',authors:[],tags:[],notes:'',sources:[],origin:'test',updatedAt:1},
    ], total: 1, figures: [] }
    if (operation === 'listPdfLibrary') return { entries: [] }
    return {}
  } } as unknown as WorkbenchClient
  const outer = vi.fn()
  render(<PdfReadingProvider client={client} scope="local:/project" root="/project" sessionId="s"
    onSideAsk={async () => {}} onOpen={vi.fn()} onError={vi.fn()}>
    <div onKeyDown={outer}><PdfReader path="study.pdf" base64="pdf" expanded /></div>
  </PdfReadingProvider>)
  const page = screen.getByRole('spinbutton', { name: 'PDF 页码' }) as HTMLInputElement
  await waitFor(() => expect(page.value).toBe('2'))
  return { getTextContent, page, outer }
}

it('restores an empty or cancelled page edit without losing the current reading position', async () => {
  const { page, outer } = await openReader()
  vi.mocked(HTMLElement.prototype.scrollTo).mockClear()
  fireEvent.change(page, { target: { value: '' } })
  fireEvent.blur(page)
  expect(page.value).toBe('2')
  fireEvent.change(page, { target: { value: '3' } })
  fireEvent.keyDown(page, { key: 'Escape' })
  expect(page.value).toBe('2')
  expect(outer).not.toHaveBeenCalled()
  expect(HTMLElement.prototype.scrollTo).not.toHaveBeenCalled()
})

it('keeps only one reader panel, closes it on Escape and restores trigger focus', async () => {
  const { outer } = await openReader()
  const options = button('PDF 阅读选项')
  for (const item of ['文献库管理', '项目阅读资料库']) {
    fireEvent.click(options)
    fireEvent.click(screen.getByRole('menuitem', { name: item }))
    expect(screen.getAllByRole('complementary')).toHaveLength(1)
  }
  expect(document.activeElement).toBe(button('关闭阅读资料库'))
  const chapters = button('文献章节')
  fireEvent.click(chapters)
  expect(screen.queryByRole('complementary', { name: '项目阅读资料库' })).toBeNull()
  const close = button('关闭阅读导航')
  expect(document.activeElement).toBe(close)
  fireEvent.keyDown(close, { key: 'Escape' })
  expect(screen.queryByText('Bookmarks')).toBeNull()
  expect(document.activeElement).toBe(chapters)
  expect(outer).not.toHaveBeenCalled()
})

it('Escape in the editor preserves a draft and closes full text search before its underlying panel', async () => {
  const { outer } = await openReader()
  fireEvent.click(button('PDF 阅读选项'))
  fireEvent.click(screen.getByRole('menuitem', { name: '文献库管理' }))
  fireEvent.click(await screen.findByText('Paper ·'))
  const draft = await screen.findByRole('textbox', { name:'题录笔记' })
  fireEvent.change(draft, {target:{value:'draft'}})
  fireEvent.keyDown(draft, {key:'Escape'})
  expect(screen.getByDisplayValue('draft')).toBe(draft)
  fireEvent.click(button('查找原文'))
  fireEvent.keyDown(screen.getByRole('textbox', {name:'PDF 全文查找'}), {key:'Escape'})
  expect(screen.queryByRole('textbox', {name:'PDF 全文查找'})).toBeNull()
  expect(screen.getByDisplayValue('draft')).toBe(draft)
  expect(outer).not.toHaveBeenCalled()
})

it('closing full text search cancels a pending jump and leaves the expanded reader in place', async () => {
  const { getTextContent, page, outer } = await openReader()
  const pending = Promise.withResolvers<{ items: { str: string }[] }>()
  getTextContent.mockReturnValueOnce(pending.promise)
  const trigger = button('查找原文')
  fireEvent.click(trigger)
  const input = screen.getByRole('textbox', { name: 'PDF 全文查找' })
  expect(document.activeElement).toBe(input)
  fireEvent.change(input, { target: { value: 'needle' } })
  fireEvent.click(button('检索正文'))
  await waitFor(() => expect(getTextContent).toHaveBeenCalledOnce())
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.queryByRole('textbox', { name: 'PDF 全文查找' })).toBeNull()
  expect(document.activeElement).toBe(trigger)
  expect(outer).not.toHaveBeenCalled()
  await act(async () => { pending.resolve({ items: [{ str: 'needle' }] }) })
  expect(getTextContent).toHaveBeenCalledOnce()
  expect(page.value).toBe('2')
})
