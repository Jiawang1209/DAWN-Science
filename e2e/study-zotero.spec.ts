import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixtures.js'

test.use({ dawnOptions: { showHome: true } })
test('personal Zotero sync reviews metadata locally and confirms conditional writes, never using actual secrets or the network', async ({
  dawn,
}, info) => {
  const { page, app, dir } = dawn
  const opened = app.waitForEvent('window')
  await page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  const file = join(dir, 'zotero-demo.txt')
  writeFileSync(file, 'x'.repeat(24))
  // Both directions use an in-process fake in the disposable test app only.
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
    let confirmed = false
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith('https://api.zotero.org/users/987654/items')) throw Error('Unexpected endpoint')
      const headers = new Headers(options?.headers)
      if (headers.get('Zotero-API-Key') !== 'x'.repeat(24) || options?.redirect !== 'error')
        throw Error('Invalid request')
      if (options.method === 'GET')
        return Response.json(
          [
            {
              key: 'ABCD3456',
              version: 11,
              data: {
                itemType: 'journalArticle',
                DOI: '10.5678/meadow',
                title: 'Cloud survey',
                publicationTitle: 'Teaching',
                date: '2025-01-01',
                abstractNote: 'Cloud abstract',
              },
            },
          ],
          { headers: { 'Total-Results': '1', 'Last-Modified-Version': '17' } },
        )
      if (
        !confirmed ||
        options.method !== 'PATCH' ||
        headers.get('If-Unmodified-Since-Version') !== '11' ||
        options.body !== JSON.stringify({ title: 'Local survey' })
      )
        throw Error('Unreviewed update')
      return new Response(null, { status: 204 })
    }
    dialog.showMessageBox = async (options) => {
      confirmed = true
      return { response: 1, checkboxChecked: false }
    }
  }, file)
  await study
    .getByTestId('study-import')
    .setInputFiles({
      name: 'papers.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify([{ title: 'Local survey', DOI: '10.5678/meadow', issued: { 'date-parts': [[2024]] } }]),
      ),
    })
  await expect(study.locator('.study-row-paper')).toContainText('Local survey')
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  await study.getByRole('button', { name: '其他导入方式' }).click()
  await study.getByRole('menuitem', { name: /检索与馆藏/ }).click()
  await button('Zotero').click()
  await button('双向同步').click()
  await study.getByLabel('Zotero 用户编号').fill('987654')
  await button('选择密钥文件并读取').click()
  const item = study.locator('.study-zsync-list button').first()
  await expect(item).toContainText('两边均有')
  await item.click()
  const grid = study.locator('.study-zsync-grid')
  await grid.getByLabel('期刊').check()
  await button('确认保存到 DAWN · 1').click()
  await expect(study.locator('.study-zsync').getByRole('status')).toContainText('已存入 DAWN')
  await button('DAWN → Zotero').click()
  await grid.getByLabel('题名').check()
  await expect(grid.getByLabel('年份')).toBeDisabled()
  await study.screenshot({ path: info.outputPath('zotero-sync.png') })
  await button('预览写入 Zotero · 1').click()
  await expect(study.locator('.study-zsync').getByRole('status')).toContainText('Zotero 已写入')
  await study.reload()
  await expect(study.locator('.study-row-paper')).toContainText('Local survey')
  await expect(study.locator('.study-row-paper')).toContainText('Teaching')
  expect(dawn.requests).toHaveLength(0)
})
