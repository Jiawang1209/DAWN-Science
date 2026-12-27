import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { LiteratureHost, ProjectChunk } from '../../src/protocol/literature-window.js'
import type { WorkbenchClient } from '../../src/ui/client.js'
import { PdfReadingProvider } from '../../src/ui/pdf-reading-context.js'
import { ProjectPaperActions, ProjectPaperMenu, useProjectLiterature } from '../../src/ui/project-literature.js'
import { $activeSessionId } from '../../src/ui/state/view.js'
import { $rightDockOpen, $rightDockTenant } from '../../src/ui/state/right-dock.js'

afterEach(() => { delete window.literatureHost })

function projectFiles(openDockProject: LiteratureHost['openDockProject']) {
  $rightDockTenant.set('files')
  $rightDockOpen.set(true)
  const client = {} as WorkbenchClient
  const read = vi.fn(async () => ({ kind: 'pdf' as const, mediaType: 'application/pdf' as const, base64: 'JVBERg==', bytes: 4 }))
  const note = vi.fn(), openProject = vi.fn(), cancelProject = vi.fn()
  window.literatureHost = { openProject, cancelProject, openDockProject } as unknown as LiteratureHost
  function Files({ path }: { path: string }) {
    const data = useProjectLiterature({
      identity: 'local', root: '/work', read, note, insert: undefined,
      paths: (name) => ({ 相对: name, 绝对: name }),
    })!
    return <>
      <ProjectPaperMenu path={path} data={data} close={() => {}} />
      <ProjectPaperActions data={data} />
    </>
  }
  const ui = (sessionId: string | undefined, path = '/work/a.pdf') => (
    <PdfReadingProvider client={client} origin="project" scope="local:/work" root="/work" sessionId={sessionId}
      onOpen={() => {}} onError={() => {}} onSideAsk={async () => {}}>
      <Files path={path} />
    </PdfReadingProvider>
  )
  return { read, openProject, cancelProject, note, ui }
}

it('keeps the window entry and reads selected PDFs on demand into the active session only', async () => {
  const chunks: ProjectChunk[] = []
  const openDock = vi.fn<LiteratureHost['openDockProject']>(async ({ projectPapers }, pull) => {
    for (const _ of projectPapers.files) chunks.push(await pull())
    return projectPapers.files.map(file => file.name)
  })
  const { read, openProject, cancelProject, note, ui } = projectFiles(openDock)
  const { rerender } = render(ui(undefined))
  const action = { name: '在文献坞精读' }
  expect(screen.queryByRole('menuitem', action)).toBeNull()
  expect(screen.getByRole('menuitem', { name: '作为项目文献打开' })).toBeTruthy()
  $activeSessionId.set('one')
  rerender(ui('one'))
  fireEvent.click(screen.getByRole('menuitem', { name: '加入文献多选' }))
  rerender(ui('one', '/work/b.pdf'))
  fireEvent.click(screen.getByRole('menuitem', { name: '加入文献多选' }))
  expect(screen.getByRole('button', { name: '打开所选文献' })).toBeTruthy()
  expect(read).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', action))
  await waitFor(() => expect($rightDockTenant.get()).toBe('literature'))
  expect($rightDockOpen.get()).toBe(true)
  expect(openDock).toHaveBeenCalledOnce()
  expect(openDock.mock.calls[0]![0]).toMatchObject({ origin: 'project', projectPapers: { files: [{ name: 'a.pdf' }, { name: 'b.pdf' }] } })
  expect(read.mock.calls).toEqual([['/work/a.pdf'], ['/work/b.pdf']])
  expect(chunks).toEqual(Array(2).fill({ data: 'JVBERg==', end: true }))
  expect(screen.queryByRole('button', action)).toBeNull()
  expect(openProject).not.toHaveBeenCalled()
  expect(cancelProject).not.toHaveBeenCalled()
  expect(note).not.toHaveBeenCalled()
})

it('cancels the single-paper dock transfer on session change and ignores a late response', async () => {
  let finish!: (ids: string[]) => void
  const { ui, openProject, cancelProject, note } = projectFiles(
    () => new Promise(resolve => { finish = resolve }),
  )
  $activeSessionId.set('start')
  const { rerender } = render(ui('start'))
  fireEvent.click(screen.getByRole('menuitem', { name: '在文献坞精读' }))
  await waitFor(() => expect(finish).toBeDefined())
  $rightDockOpen.set(false)
  $activeSessionId.set('changed')
  rerender(ui('changed'))
  expect(cancelProject).toHaveBeenCalledOnce()
  await act(async () => finish(['from-first-session']))
  expect($rightDockOpen.get()).toBe(false)
  expect($rightDockTenant.get()).toBe('files')
  expect(openProject).not.toHaveBeenCalled()
  expect(note).not.toHaveBeenCalled()
})

it('retains the same pull across dock changes but revokes it on session change even with Files unmounted', async () => {
  const client = {} as WorkbenchClient
  const read = vi.fn(async () => ({ kind: 'pdf' as const, mediaType: 'application/pdf' as const, base64: 'JVBERg==', bytes: 4 }))
  const note = vi.fn()
  let pull!: () => Promise<ProjectChunk>
  let cancel!: () => void
  const cancelProject = vi.fn(() => cancel())
  const openProject: LiteratureHost['openProject'] = (_, next) => {
    pull = next
    return new Promise((_, reject) => { cancel = () => reject(Error('cancelled')) })
  }
  window.literatureHost = { openProject, cancelProject } as unknown as LiteratureHost
  function Files() {
    const papers = useProjectLiterature({
      identity: 'local', root: '/work', read, note, insert: undefined,
      paths: (path) => ({ 相对: path, 绝对: path }),
    })!
    return <button onClick={() => void papers.open(['/work/a.pdf', '/work/b.pdf'])}>{papers.progress || 'Open'}</button>
  }
  const ui = (sessionId: string, files: boolean) => (
    <PdfReadingProvider
      client={client} origin="same-project" scope="local:/work" root="/work" sessionId={sessionId}
      onOpen={() => {}} onError={() => {}} onSideAsk={async () => {}}
    >
      {files ? <Files /> : <div>Editor</div>}
    </PdfReadingProvider>
  )
  const view = render(ui('one', true))
  fireEvent.click(screen.getByText('Open'))
  await waitFor(() => expect(pull).toBeDefined())
  view.rerender(ui('one', false))
  expect(await pull()).toEqual({ data: 'JVBERg==', end: true })
  view.rerender(ui('one', true))
  expect(screen.getByRole('button').textContent).toContain('a.pdf')
  view.rerender(ui('one', false))
  expect(cancelProject).not.toHaveBeenCalled()
  await act(async () => view.rerender(ui('two', false)))
  expect(cancelProject).toHaveBeenCalledTimes(1)
  await expect(pull()).rejects.toThrow()
  expect(read).toHaveBeenCalledTimes(1)
  expect(note).not.toHaveBeenCalled()
})
