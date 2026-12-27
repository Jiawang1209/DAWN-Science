import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { LiteratureHost, ProjectChunk } from '../../src/protocol/literature-window.js'
import type { WorkbenchClient } from '../../src/ui/client.js'
import { PdfReadingProvider } from '../../src/ui/pdf-reading-context.js'
import { useProjectLiterature } from '../../src/ui/project-literature.js'

afterEach(() => { delete window.literatureHost })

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
