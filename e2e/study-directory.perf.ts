import { expect, test } from './fixtures.js'
test.use({ dawnOptions: { showHome: true } })
// A synthetic text index, not 10,000 PDF attachments. Measure the first row,
// directory completion, and canonical reads independently of app launch.
test('10,000 five-page papers are indexed once, then reopened without loading bodies', async ({ dawn }) => {
  const ready = dawn.app.waitForEvent('window')
  await dawn.page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await ready
  await expect(study.locator('.study-library')).toBeVisible()
  await study.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('dawn-study-library')
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    for (let from = 0; from < 10000; from += 100) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('papers', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error)
        for (let j = from; j < from + 100; j++) {
          const id = String(j).padStart(5, '0')
          tx.objectStore('papers').put(
            {
              id,
              title: 'Grassland ' + id,
              authors: '',
              doi: '',
              year: '',
              abstract: '',
              tags: [],
              hasPdf: true,
              createdAt: j,
              modified: j,
              pages: Array.from({ length: 5 }, (_, n) => ({
                page: n + 1,
                text: 'SAMPLE-' + id + '-PAGE-' + n + ' ' + 'Replicate dry biomass in grassland plots. '.repeat(45),
                origin: 'native',
              })),
            },
            id,
          )
        }
      })
    }
    db.close()
  })
  await study.addInitScript(() => {
    const observed = Object.assign(window, { reads: 0 })
    const fn = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (id) {
      if (this.name === 'papers') observed.reads++
      return fn.call(this, id)
    }
  })
  const times = []
  for (let n = 0; n < 2; n++) {
    const t = Date.now()
    await study.reload()
    await expect(study.locator('.study-row-paper').first()).toBeVisible({ timeout: 60000 })
    const first = Date.now() - t
    await expect(study.locator('.study-head h2 small')).toHaveText('10000', { timeout: 60000 })
    times.push({
      first,
      complete: Date.now() - t,
      documents: await study.evaluate(() => (window as Window & { reads?: number }).reads),
    })
  }
  console.log('Heavy directory load', JSON.stringify(times))
  expect(times[0]!.documents).toBe(10000)
  expect(times[1]!.documents).toBe(0)
  const t = Date.now()
  await study.getByRole('searchbox').fill('SAMPLE-09999-PAGE-4')
  await expect(study.locator('.study-row-paper')).toHaveCount(1, { timeout: 90000 })
  await expect(study.locator('.study-row-paper')).toContainText('Grassland 09999')
  console.log('Full scan (ms)', Date.now() - t)
})
