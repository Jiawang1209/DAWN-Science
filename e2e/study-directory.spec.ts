import { expect, test } from './fixtures.js'

test.use({ dawnOptions: { showHome: true } })

test('a v1 library becomes a resumable directory without replacing PDF text or decoding marks at reopen', async ({
  dawn,
}) => {
  const event = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await event
  await expect(study.locator('.study-library')).toBeVisible()
  await study.evaluate(async () => {
    // This test owns an isolated Electron profile. Recreate the exact old schema.
    await new Promise<void>((resolve, reject) => {
      const cleanup = indexedDB.deleteDatabase('dawn-study-library')
      cleanup.onerror = () => reject(cleanup.error)
      cleanup.onsuccess = () => resolve()
    })
    await new Promise<void>((resolve, reject) => {
      const create = indexedDB.open('dawn-study-library', 1)
      create.onupgradeneeded = () => {
        for (const name of ['papers', 'marks', 'files', 'discussions']) create.result.createObjectStore(name)
      }
      create.onerror = () => reject(create.error)
      create.onsuccess = () => {
        const db = create.result
        const tx = db.transaction(['papers', 'marks', 'files', 'discussions'], 'readwrite')
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onabort = () => reject(tx.error)
        for (let i = 0; i < 35; i++) {
          const id = 'paper-' + i
          const text = 'Biomass estimate ' + i + ' kg'
          tx.objectStore('papers').put(
            {
              id,
              title: 'Grassland ' + i,
              authors: '',
              doi: '',
              year: '',
              abstract: '',
              tags: [],
              hasPdf: true,
              createdAt: i,
              modified: i,
              pages: [{ page: 1, text, origin: 'edited', native: 'earlier' }],
              priorLayout: [{ page: 1, text: 'previous', origin: 'native' }],
              edits: [{ page: 1, before: 'earlier', after: text, at: 123 }],
              transfers: [{ project: 'P', session: 'S', page: 1, at: 124, kind: 'pin' }],
            },
            id,
          )
        }
        tx.objectStore('marks').put(
          { id: 'clip', paperId: 'paper-34', createdAt: 30, page: 1, text: 'Biomass estimate 34 kg', kind: 'note' },
          'clip',
        )
        tx.objectStore('files').put(new Blob(['unchanged pdf']), 'paper-34')
        tx.objectStore('discussions').put({ id: 'paper-34', turns: [{ question: 'valid?' }] }, 'paper-34')
      }
    })
  })
  await study.reload()
  const count = study.locator('.study-head h2 small')
  await expect(count).toHaveText('35')
  await study.getByRole('button', { name: '切换收藏' }).click()
  await expect(study.getByRole('button', { name: '切换收藏' })).toHaveAttribute('aria-pressed', 'true')
  const snapshot = await study.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('dawn-study-library')
      r.onerror = () => reject(r.error)
      r.onsuccess = () => resolve(r.result)
    })
    const read = (table: string) =>
      new Promise<any>((resolve, reject) => {
        const query = db.transaction(table).objectStore(table).get('paper-34')
        query.onsuccess = () => resolve(query.result)
        query.onerror = () => reject(query.error)
      })
    try {
      return {
        paper: await read('papers'),
        catalog: await read('catalog'),
        file: await (await read('files')).text(),
        chat: await read('discussions'),
      }
    } finally {
      db.close()
    }
  })
  expect(snapshot.paper).toMatchObject({
    starred: true,
    pages: [{ text: 'Biomass estimate 34 kg', native: 'earlier' }],
    priorLayout: [{ text: 'previous' }],
    edits: [{ at: 123 }],
    transfers: [{ session: 'S' }],
  })
  expect(snapshot.paper).not.toHaveProperty('deferred')
  expect(snapshot.catalog).toMatchObject({
    starred: true,
    pages: [],
    deferred: { pages: 1, searchable: 1, revisions: 1 },
  })
  expect(snapshot.file).toBe('unchanged pdf')
  expect(snapshot.chat.turns[0].question).toBe('valid?')
  await study.addInitScript(() => {
    const gets: string[] = []
    Object.assign(window, { directoryReads: gets })
    for (const method of ['get', 'getAll', 'openCursor'] as const) {
      const proto = IDBObjectStore.prototype
      const original = proto[method]
      Object.defineProperty(proto, method, {
        value: function (this: IDBObjectStore, ...args: unknown[]) {
          if (this.name === 'papers' || this.name === 'marks') gets.push(this.name + '.' + method)
          return Reflect.apply(original, this, args)
        },
      })
    }
  })
  const reads = () => study.evaluate(() => (window as Window & { directoryReads?: string[] }).directoryReads)
  await study.reload()
  await expect(count).toHaveText('35')
  expect(await reads()).toEqual([])
  await study.getByRole('searchbox').fill('estimate 2 kg')
  await expect(study.locator('.study-hit').filter({ hasText: 'estimate 2 kg' })).toHaveCount(1)
  await expect(count).toHaveText('1')
  await study.getByText('摘录与笔记', { exact: true }).click()
  await expect(study.locator('.study-book')).toContainText('Biomass estimate 34 kg')
  expect((await reads())?.filter((read) => read.startsWith('marks'))).toEqual(['marks.get'])
  expect(dawn.requests).toHaveLength(0)
})
