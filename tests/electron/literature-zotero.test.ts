import { describe, expect, it, vi } from 'vitest'
import { ZoteroSession } from '../../src/electron/literature-zotero.js'

const secret = 'k'.repeat(24)
const row = {
  key: 'ABCDEF12',
  version: 41,
  data: {
    itemType: 'journalArticle',
    title: 'Shared plots',
    DOI: '10.1234/TRIAL',
    abstractNote: 'reported',
    publicationTitle: 'Methods',
    creators: [
      { creatorType: 'author', firstName: 'Li', lastName: 'Wang' },
      { creatorType: 'editor', name: 'Private editor' },
    ],
    date: '2022-03-01',
    extra: 'private',
    notes: ['private'],
    tags: ['private'],
  },
}
const read = { op: 'read', user: '123456' }
const patch = { op: 'write', key: row.key, doi: '10.1234/trial', changes: { journal: 'New methods' } }
const create = {
  op: 'write',
  key: '',
  doi: '10.1234/unlisted',
  changes: { authors: 'Li; Pérez', title: 'New study', year: '2021' },
}
const readResult = (items: (typeof row)[], total = items.length, version = 97) =>
  Response.json(items, { headers: { 'Last-Modified-Version': String(version), 'Total-Results': String(total) } })
const fixture = () => {
  const send = vi.fn<typeof fetch>().mockImplementationOnce(async () => readResult([row]))
  const pick = vi.fn(async () => secret)
  const confirm = vi.fn(async () => true)
  const access = vi.fn<(_: boolean) => boolean>(() => true)
  const db = new ZoteroSession({ send, pick, access, confirm })
  return { db, send, pick, confirm, access }
}
describe('Zotero personal Web API', () => {
  it('only returns journal metadata and sends a minimal, approved conditional PATCH once', async () => {
    const { db, send, confirm } = fixture()
    const { preview } = await db.run(read)
    expect(JSON.stringify(preview)).not.toMatch(/private|editor|kkkk/i)
    expect(preview?.rows[0]).toMatchObject({ authors: 'Wang, Li', year: '2022', doi: patch.doi })
    expect(send.mock.calls[0]![0]).toMatch(/^https:\/\/api.zotero.org\/users\/123456\/items\/top\?/)
    expect(send.mock.calls[0]![1]).toMatchObject({
      redirect: 'error',
      credentials: 'omit',
      headers: { 'Zotero-API-Key': secret },
    })
    const change = { ...patch, id: preview!.id }
    confirm.mockResolvedValueOnce(false)
    expect(await db.run(change)).toEqual({ ok: false })
    expect(send).toHaveBeenCalledTimes(1)
    send.mockResolvedValueOnce(new Response(null, { status: 204 }))
    expect(await db.run(change)).toEqual({ ok: true })
    expect(send.mock.calls[1]![0]).toBe('https://api.zotero.org/users/123456/items/ABCDEF12')
    expect(send.mock.calls[1]![1]).toMatchObject({
      method: 'PATCH',
      headers: { 'If-Unmodified-Since-Version': '41' },
      body: '{"publicationTitle":"New methods"}',
    })
    await expect(db.run(change)).rejects.toThrow('重新读取')
    expect(send).toHaveBeenCalledTimes(2)
  })
  it('requires a new snapshot on conflicts and rejects protected fields and unreviewed metadata', async () => {
    const { db, send, confirm } = fixture()
    const id = (await db.run(read)).preview!.id
    for (const changes of [
      { tags: ['x'] },
      { abstract: '' },
      { authors: 'X' },
      { year: '2020' },
      { title: 'New', notes: 'private' },
    ]) {
      await expect(db.run({ ...patch, id, changes })).rejects.toThrow()
    }
    await expect(db.run({ ...patch, id, key: '' })).rejects.toThrow()
    expect(confirm).not.toHaveBeenCalled()
    send.mockResolvedValueOnce(new Response(null, { status: 412 }))
    await expect(db.run({ ...patch, id })).rejects.toThrow('重新读取')
    await expect(db.run({ ...patch, id })).rejects.toThrow('重新读取')
    expect(send).toHaveBeenCalledTimes(2)
  })
  it('creates one journal article, checks the POST result and never deletes or exports notes', async () => {
    const { db, send } = fixture()
    const id = (await db.run(read)).preview!.id
    await expect(db.run({ ...create, id, changes: { title: 'Shared plots' } })).rejects.toThrow()
    send.mockResolvedValueOnce(Response.json({ successful: { 0: { key: 'NEWITEM1' } } }))
    expect(await db.run({ ...create, id })).toEqual({ ok: true })
    const req = send.mock.calls[1]![1]!
    expect(req).toMatchObject({ method: 'POST', headers: { 'If-Unmodified-Since-Version': '97' } })
    expect(JSON.parse(String(req.body))).toEqual([
      {
        itemType: 'journalArticle',
        DOI: create.doi,
        title: 'New study',
        date: '2021',
        creators: [
          { creatorType: 'author', name: 'Li' },
          { creatorType: 'author', name: 'Pérez' },
        ],
      },
    ])
    const again = fixture()
    const id2 = (await again.db.run(read)).preview!.id
    again.send.mockResolvedValueOnce(Response.json({ failed: { 0: { code: 400 } } }))
    await expect(again.db.run({ ...create, id: id2 })).rejects.toThrow('未确认')
  })
  it('honors permission checks before reading the file, before network I/O and after review', async () => {
    const { db, send, pick, confirm, access } = fixture()
    access.mockReturnValueOnce(false)
    await expect(db.run(read)).rejects.toThrow('权限')
    await expect(db.run({ ...read, user: '../other' })).rejects.toThrow()
    expect(pick).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    const id = (await db.run(read)).preview!.id
    confirm.mockImplementationOnce(async () => {
      access.mockReturnValue(false)
      return true
    })
    await expect(db.run({ ...patch, id })).rejects.toThrow('权限')
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('disconnect or expiry revokes the preview and the API capability', async () => {
    vi.useFakeTimers()
    try {
      const { db, send } = fixture()
      const id = (await db.run(read)).preview!.id
      vi.advanceTimersByTime(610000)
      await expect(db.run({ ...patch, id })).rejects.toThrow('重新读取')
      expect(send).toHaveBeenCalledTimes(1)
      const again = fixture()
      const id2 = (await again.db.run(read)).preview!.id
      await again.db.run({ op: 'disconnect' })
      await expect(again.db.run({ ...patch, id: id2 })).rejects.toThrow('重新读取')
    } finally {
      vi.useRealTimers()
    }
  })
  it('aborts on library changes between pages and refuses duplicate DOI writes', async () => {
    const { db, send } = fixture()
    send
      .mockReset()
      .mockResolvedValueOnce(readResult([row], 2))
      .mockResolvedValueOnce(readResult([{ ...row, key: 'NEWITEM1' }], 2, 98))
    await expect(db.run(read)).rejects.toThrow('重新读取')
    send.mockResolvedValueOnce(readResult([row, { ...row, key: 'NEWITEM1' }]))
    const id = (await db.run(read)).preview!.id
    await expect(db.run({ ...patch, id })).rejects.toThrow('唯一')
    db.disconnect()
  })
})

describe('Zotero desktop loopback API', () => {
  const desktop = { op: 'desktop' }
  function localPage(key: string, server: string, total: number) {
    const r = readResult([{ ...row, key }], total)
    r.headers.set('Zotero-API-Version', '3')
    r.headers.set('Zotero-Server-ID', server)
    return r
  }
  it('opens only after native confirmation, uses a fixed read endpoint without tokens and never promotes local versions to a write', async () => {
    const pick = vi.fn(async () => secret)
    const confirm = vi.fn(async () => true)
    const confirmDesktop = vi.fn(async () => true).mockResolvedValueOnce(false)
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(localPage(row.key, 'one', 1))
    const host = new ZoteroSession({ access: () => true, confirm, confirmDesktop, pick, send })
    expect(await host.run(desktop)).toEqual({ ok: false })
    await expect(host.run({ ...desktop, url: 'https://outside.test' })).rejects.toThrow()
    expect(send).not.toHaveBeenCalled()
    const preview = (await host.run(desktop)).preview!
    expect(preview.desktop).toBe(true)
    expect(preview.rows[0]?.authors).toBe('Wang, Li')
    expect(JSON.stringify(preview)).not.toContain('private')
    expect(pick).not.toHaveBeenCalled()
    const [url, init] = send.mock.calls[0]!
    expect(url).toBe(
      'http://127.0.0.1:23119/api/users/0/items/top?itemType=journalArticle&limit=100&format=json&start=0',
    )
    expect(init).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error' })
    expect(new Headers(init!.headers).has('Zotero-API-Key')).toBe(false)
    await expect(host.run({ ...patch, id: preview.id })).rejects.toThrow()
    expect(confirm).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('detects a change of server across pages and requires a new cloud read after switching to desktop', async () => {
    const pick = vi.fn(async () => secret)
    const confirm = vi.fn(async () => true)
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(readResult([row]))
      .mockResolvedValueOnce(localPage(row.key, 'one', 2))
      .mockResolvedValueOnce(localPage('Z123ABCD', 'two', 2))
    const host = new ZoteroSession({ access: () => true, confirm, confirmDesktop: async () => true, pick, send })
    const prev = (await host.run(read)).preview!
    await expect(host.run(desktop)).rejects.toThrow('重新读取')
    expect(new Headers(send.mock.calls[2]![1]!.headers).get('Zotero-Server-ID')).toBe('one')
    await expect(host.run({ ...patch, id: prev.id })).rejects.toThrow()
    expect(confirm).not.toHaveBeenCalled()
  })
})
