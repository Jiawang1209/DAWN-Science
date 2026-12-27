import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { WorkbenchClient } from '../../src/ui/client.js'
import { PdfReader } from '../../src/ui/pdf-reader.js'
import { PdfGallery } from '../../src/ui/pdf-gallery.js'
import { createPdfDrafts, PdfDrafts } from '../../src/ui/pdf-editor-drafts.js'
import type { PdfRegion } from '../../src/ui/pdf-region-selector.js'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { PdfReadingProvider } from '../../src/ui/pdf-reading-context.js'
import { loadPdf } from '../../src/ui/pdf-engine.js'

vi.mock('../../src/ui/pdf-engine.js', () => ({ loadPdf: vi.fn() }))
vi.mock('../../src/ui/pdf-page.js', () => ({ PdfPage: () => null }))
vi.mock('../../src/ui/pdf-outline.js', () => ({ PdfOutline: () => <aside>Bookmarks</aside> }))

let originalScrollTo: typeof HTMLElement.prototype.scrollTo
beforeEach(() => {
  originalScrollTo = HTMLElement.prototype.scrollTo
  HTMLElement.prototype.scrollTo = vi.fn()
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
})
afterEach(() => { HTMLElement.prototype.scrollTo = originalScrollTo; vi.unstubAllGlobals() })

const button = (name: string) => screen.getByRole('button', { name })
async function openReader() {
  const getTextContent = vi.fn(async () => ({ items: [{ str: 'needle' }] }))
  const getPage = async () => ({ getViewport: () => ({ width: 450, height: 660 }), getTextContent, cleanup: vi.fn() })
  vi.mocked(loadPdf).mockReturnValue({
    task: { promise: Promise.resolve({ numPages: 3, getPage }) },
    fingerprint: Promise.resolve('a'.repeat(64)),
    destroy: async () => {},
  } as unknown as ReturnType<typeof loadPdf>)
  const editPaper = vi.fn(async () => ({}))
  const client = { get: async (operation: string) => {
    if (operation === 'editLiteraturePaper') return editPaper()
    if (operation === 'getPdfReading') return { revision: 0, zoom: 1, page: 2, annotations: [] }
    if (operation === 'getLiteratureLibrary') return { libraries: [{id:'lib',name:'L'}], papers: [
      {id:'p',libraryId:'lib',title:'Paper',authors:[],tags:[],notes:'',sources:[],origin:'test',updatedAt:1},
    ], total: 1, figures: [{ id:'f',paperId:'p',label:'Figure',page:1,caption:'',note:'',tags:[] }] }
    if (operation === 'listPdfLibrary') return { entries: [
      {id:'e',title:'Article',document:{path:'study.pdf'},tags:[],status:'unread',indexedPages:1,totalPages:1,updatedAt:1},
    ] }
    return {}
  } } as unknown as WorkbenchClient
  const outer = vi.fn()
  const reader = (sessionId: string) => <PdfReadingProvider client={client} scope="local:/project" root="/project" sessionId={sessionId}
    onSideAsk={async () => {}} onOpen={vi.fn()} onError={vi.fn()}>
    <div onKeyDown={outer}><PdfReader path="study.pdf" base64="pdf" expanded /></div>
  </PdfReadingProvider>
  const { rerender } = render(reader('s'))
  const page = screen.getByRole('spinbutton', { name: 'PDF 页码' }) as HTMLInputElement
  await waitFor(() => expect(page.value).toBe('2'))
  return { getTextContent, page, outer, editPaper, switchSession: () => rerender(reader('other')) }
}

it('restores an empty or cancelled page edit without losing the current reading position', async () => {
  const { page, outer } = await openReader()
  // Restoring the saved page schedules scrolling in a separate effect. Wait
  // for that scroll before measuring only the two cancelled edits below.
  await waitFor(() => expect(HTMLElement.prototype.scrollTo).toHaveBeenCalled())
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

it.each([
  ['文献库管理', 'Paper ·', '题录笔记'],
  ['项目阅读资料库', '', '阅读标签（逗号分隔）'],
  ['自动图库', '编辑图片资料', '图片笔记'],
])('preserves unsaved edits in %s while visiting chapters', async (panel, summary, field) => {
  await openReader()
  const edit = async () => {
    fireEvent.click(button('PDF 阅读选项'))
    fireEvent.click(screen.getByRole('menuitem', { name: panel }))
    if (summary) fireEvent.click(await screen.findByText(summary))
    return await screen.findByRole('textbox', { name: field }) as HTMLTextAreaElement
  }
  fireEvent.change(await edit(), { target: { value: '待核对样本分组' } })
  fireEvent.click(button('文献章节'))
  expect(screen.getByText('Bookmarks')).toBeTruthy()
  expect(screen.queryByRole('textbox', { name: field })).toBeNull()
  expect((await edit()).value).toBe('待核对样本分组')
})

it('retains a failed edit until a successful save and never restores it across sessions', async () => {
  const { editPaper, switchSession } = await openReader()
  const openPanel = () => {
    fireEvent.click(button('PDF 阅读选项'))
    fireEvent.click(screen.getByRole('menuitem', { name: '文献库管理' }))
  }
  const notes = async () => {
    fireEvent.click(await screen.findByText('Paper ·'))
    return await screen.findByRole('textbox', {name:'题录笔记'}) as HTMLTextAreaElement
  }
  openPanel()
  fireEvent.change(await notes(), {target:{value:'local'}})
  expect(editPaper).not.toHaveBeenCalled()
  editPaper.mockRejectedValueOnce(new Error('offline'))
  fireEvent.click(button('更新完整题录'))
  await screen.findByText('offline')
  fireEvent.click(button('文献章节'))
  openPanel()
  expect((await notes()).value).toBe('local')
  await act(async () => { fireEvent.click(button('更新完整题录')) })
  expect(editPaper).toHaveBeenCalledTimes(2)
  fireEvent.click(button('文献章节'))
  openPanel()
  // The fixture always returns the original server value, even for the same revision.
  const fresh = await notes()
  expect(fresh.value).toBe('')
  fireEvent.change(fresh, {target:{value:'private'}})
  switchSession()
  expect((await notes()).value).toBe('')
})

it('restores the pending crop with its own caption and clears the caption on a new crop', () => {
  const drafts = createPdfDrafts()
  const document = {scope:'local:/project',path:'study.pdf',fingerprint:'a'.repeat(64)}
  const first: PdfRegion = { page:1, rect:[0,0,1,1], image:'data:image/png;base64,AA==' }
  const show = (region?: PdfRegion) => <PdfDrafts.Provider value={drafts}>
    <PdfGallery doc={{} as PDFDocumentProxy} document={document} onClose={vi.fn()} isVisible={() => false} initialRegion={region}/>
  </PdfDrafts.Provider>
  const { rerender } = render(show(first))
  const caption = () => screen.getByRole('textbox', {name:'框选区域图注'}) as HTMLTextAreaElement
  fireEvent.change(caption(), {target:{value:'图 1'}})
  rerender(<div/>)
  rerender(show())
  expect(caption().value).toBe('图 1')
  rerender(show({...first,page:2}))
  expect(caption().value).toBe('')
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
