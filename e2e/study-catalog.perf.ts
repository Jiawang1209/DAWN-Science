import { test, expect } from './fixtures.js'

test.use({ dawnOptions: { showHome: true } })
test('10,000 synthetic bibliographic records with abstracts, reopening and exact hits', async ({ dawn }) => {
  const { app, page } = dawn
  const open = async () => {
    const event = app.waitForEvent('window')
    await page.getByRole('button', { name: '文献模式', exact: true }).click()
    const study = await event
    await expect(study.locator('.study-library')).toBeVisible()
    return study
  }
  const study = await open()
  const total = 10000
  const batch = 5000
  const header = study.locator('.study-head h2 small')
  const observations = []
  for (let offset = 0; offset < total; offset += batch) {
    const data = Array.from({ length: batch }, (_, i) => {
      const n = i + offset
      return {
        title: 'Long term grassland observation, site ' + n,
        year: 2000 + (n % 25),
        doi: '10.2000/example.' + n,
        author: [{ literal: 'Field group ' + (n % 9) }],
        abstract:
          'Sampling and model covariates were compared between treatments. '.repeat(10) +
          'Independent plot record #' +
          n +
          '-EXACT.',
      }
    })
    const buffer = Buffer.from(JSON.stringify(data))
    const before = Date.now()
    await study
      .getByTestId('study-import')
      .setInputFiles({ name: 'batch' + offset + '.json', mimeType: 'application/json', buffer })
    await expect(header).toHaveText(String(offset + batch), { timeout: 65000 })
    observations.push({ rows: offset + batch, bytes: buffer.length, importMs: Date.now() - before })
  }
  expect(await study.locator('.study-row-paper').count()).toBeLessThanOrEqual(80)
  await study.locator('.study-list').evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect(study.locator('.study-row-paper[aria-rowindex="10001"]')).toBeInViewport()
  expect(await study.locator('.study-row-paper').count()).toBeLessThanOrEqual(80)
  const before = Date.now()
  await study.getByRole('searchbox').fill('#9634-EXACT')
  await expect(header).toHaveText('1')
  await expect(study.locator('.study-row-paper')).toContainText('site 9634')
  const searchMs = Date.now() - before
  await study.close()
  const start = Date.now()
  const reopened = await open()
  await expect(reopened.locator('.study-head h2 small')).toHaveText(String(total))
  const reopenMs = Date.now() - start
  await reopened.getByRole('button', { name: '研究探索' }).click()
  const box = reopened.getByLabel('检索正文')
  await expect(box).toBeVisible()
  const tick = Date.now()
  await box.fill('#9961-EXACT')
  await expect(reopened.locator('.ex-entry').filter({ hasText: 'site 9961' })).toHaveCount(1)
  const passageMs = Date.now() - tick
  console.log(JSON.stringify({ observations, searchMs, reopenMs, passageMs }))
  expect(dawn.requests).toHaveLength(0)
})
