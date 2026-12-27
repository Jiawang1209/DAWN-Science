import { describe, it, expect, vi } from 'vitest'
import { projectPaperBytes, projectPaperBlock } from '../../src/protocol/literature-window.js'
import { projectPdf, projectPaperBundle, projectChatPath } from '../../src/ui/project-literature.js'
import { 扫引用 } from '../../src/files/mentions.js'
import { literatureOpen } from '../../src/electron/literature-safety.js'
import type { FileContent } from '../../src/ui/files.js'

describe('authorized project papers', () => {
  const number = (n: number) => Buffer.alloc(n, 79)
  const one: FileContent = { kind: 'pdf', mediaType: 'application/pdf', bytes: 4, base64: 'JVBERg==' }
  const run = (paths: string[], read = async () => one as FileContent, root = '/private/field') =>
    projectPaperBundle('local', root, paths, read, undefined, new AbortController().signal, () => {})
  it('keeps project keys distinct without disclosing paths and validates incoming names', async () => {
    const { projectPapers: a } = await run(['/private/field/one.pdf', '/private/field/Sub/two.PDF'])
    expect(a.files.map((f) => f.name)).toEqual(['one.pdf', 'two.PDF'])
    expect(JSON.stringify(a)).not.toContain('private')
    const { projectPapers: b } = await run(['/other/field/one.pdf'], undefined, '/other/field')
    expect(a.label).toBe(b.label)
    expect(a.key).not.toBe(b.key)
    expect(literatureOpen.safeParse({ projectPapers: a }).success).toBe(true)
    expect(literatureOpen.safeParse({ projectPapers: a, origin: crypto.randomUUID() }).success).toBe(true)
    expect(literatureOpen.safeParse({ projectPapers: a, origin: '/private/field' }).success).toBe(false)
    for (const name of ['../paper.pdf', 'dir\\paper.pdf', 'script.py', 'abc\nx.pdf']) {
      expect(literatureOpen.safeParse({ projectPapers: { ...a, files: [{ ...a.files[0], name }] } }).success).toBe(
        false,
      )
    }
    expect(literatureOpen.safeParse({ projectPapers: a, paperId: 'a' }).success).toBe(false)
    const payload = { ...a, files: [{ name: 'study.pdf', base64: one.base64 }] }
    expect(literatureOpen.safeParse({ projectPapers: payload }).success).toBe(false)
  })
  it('rejects out-of-project files, traversal, non-PDFs and excessive batches before reading', async () => {
    const read = vi.fn(async () => one)
    for (const path of ['/private/field2/a.pdf', '/private/field/../other/b.pdf', '/private/field/file.png']) {
      await expect(run([path], read)).rejects.toThrow()
    }
    await expect(run(Array(21).fill('/private/field/one.pdf'), read)).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
    expect(projectPdf('C:/Work', 'C:/Work/Papers/A.PDF')).toBe(true)
  })
  it('defers previews and retains only one PDF at a time, even for 20 papers', async () => {
    const paths = Array.from({ length: 20 }, (_, n) => '/private/field/' + n + '.pdf')
    const read = vi.fn(async () => one)
    const source = await run(paths, read)
    expect(source.projectPapers.files).toHaveLength(20)
    expect(read).not.toHaveBeenCalled()
    for (const [n, path] of paths.entries()) {
      expect(await source.pull()).toEqual({ data: one.base64, end: true })
      expect(read).toHaveBeenCalledTimes(n + 1)
      expect(read).toHaveBeenLastCalledWith(path)
    }
    await source.close()
    await expect(source.pull()).rejects.toThrow()
  })
  it('slices inline previews without joining or re-encoding', async () => {
    const buf = number(projectPaperBlock + 1)
    const source = await run(['/private/field/one.pdf'], async () => ({
      ...one, bytes: buf.length, base64: buf.toString('base64'),
    }))
    const first = await source.pull()
    const second = await source.pull()
    expect(first.end).toBe(false)
    expect(second.end).toBe(true)
    expect(first.data + second.data).toBe(buf.toString('base64'))
    await source.close()
  })
  it('uses aligned preview chunks and releases ranges, including abort, oversized and short responses', async () => {
    const token = 'range-token'
    const path = '/private/field/a.pdf'
    for (const mode of ['valid', 'cancel', 'short', 'oversize', 'abortBetweenChunks']) {
      const job = new AbortController()
      const length = mode === 'oversize' ? projectPaperBytes + 1 : 800001
      const read = async () => ({ ...one, range: { length, token }, base64: '', bytes: length }) as FileContent
      const get = vi.fn(async (op: string, v: { begin: number; end: number }) => {
        if (op !== 'readPdfRange') return {}
        if (mode === 'cancel') job.abort()
        return { data: mode === 'short' ? '' : number(v.end - v.begin).toString('base64') }
      })
      const bundle = await projectPaperBundle(
        'a',
        '/private/field',
        [path],
        read,
        { get } as unknown as Parameters<typeof projectPaperBundle>[4],
        job.signal,
        () => {},
      )
      expect(get).not.toHaveBeenCalled()
      if (mode === 'valid' || mode === 'abortBetweenChunks') {
        const first = await bundle.pull()
        expect(get).toHaveBeenCalledTimes(1)
        expect(first.end).toBe(false)
        if (mode === 'valid') {
          const last = await bundle.pull()
          expect(last.end).toBe(true)
          expect(first.data + last.data).toBe(number(length).toString('base64'))
        } else job.abort()
      } else await expect(bundle.pull()).rejects.toThrow()
      await bundle.close()
      if (mode === 'abortBetweenChunks') expect(get).toHaveBeenCalledTimes(2)
      expect(get).toHaveBeenLastCalledWith('closePdfRange', { token })
    }
  })
  it('revokes an in-flight range immediately, ignoring a response that arrives after cancellation', async () => {
    const job = new AbortController()
    let respond!: (packet: { data: string }) => void
    const pending = new Promise<{ data: string }>((resolve) => { respond = resolve })
    const get = vi.fn(async (op: string) => op === 'readPdfRange' ? pending : {})
    const source = await projectPaperBundle(
      'local', '/private/field', ['/private/field/test.pdf'],
      async () => ({ ...one, base64: '', range: { token: 'late', length: 4 } }) as FileContent,
      { get } as unknown as Parameters<typeof projectPaperBundle>[4], job.signal, () => {},
    )
    const result = source.pull()
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(1))
    job.abort()
    expect(get).toHaveBeenLastCalledWith('closePdfRange', { token: 'late' })
    respond({ data: one.base64 })
    await expect(result).rejects.toThrow()
    await source.close()
    expect(get).toHaveBeenCalledTimes(2)
  })
  it('does not create partial chat mentions from paper names containing spaces or @', () => {
    expect(projectChatPath('@papers/a.pdf')).toBe('@papers/a.pdf')
    for (const name of ['@papers/a b.pdf', '@papers/a@b.pdf', '@papers/a，b.pdf']) {
      expect(扫引用(projectChatPath(name))).toEqual([])
    }
  })
})
