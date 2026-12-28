import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { test, expect } from './fixtures.js'

test.use({ dawnOptions: { showHome: true, reply: '[S1] 生物量增加了999%。[S999] 生物量增加。' } })
async function paper(name: string, observation: string) {
  const doc = await PDFDocument.create()
  doc.setTitle(name)
  doc.addPage().drawText('Methods\n\nWe measured biomass on 35 plots.', { x: 24, y: 700, size: 11 })
  doc.addPage().drawText('Results\n\n' + observation, { x: 24, y: 700, size: 11 })
  return { name: name + '.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
}
test('archive deduplicates and reopens PDF copies, a selected hit joins the active library at the right page', async ({
  dawn,
}) => {
  const { app, page } = dawn
  const open = async () => {
    const event = app.waitForEvent('window')
    await page.getByRole('button', { name: '文献模式', exact: true }).click()
    const study = await event
    await study.getByRole('button', { name: '批量全文索引' }).click()
    return study
  }
  const study = await open()
  const a = await paper('Orchard', 'Biomass declined in the northern orchard.')
  const b = await paper('Prairie', 'Biomass increased in the southern prairie.')
  await study.locator('.study-corpus').evaluate(
    (el, data) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([new Uint8Array(data)], 'original.pdf', { type: 'application/pdf' }))
      el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
    },
    [...a.buffer],
  )
  await expect(study.getByTestId('corpus-total')).toHaveText('1 篇')
  await study.getByTestId('corpus-import').setInputFiles([{ ...a, name: 'copy.pdf' }, b])
  await expect(study.getByTestId('corpus-total')).toHaveText('2 篇')
  await expect(study.locator('.study-corpus')).toContainText('重复 1')
  await expect(study.locator('.study-row-paper')).toHaveCount(0)
  await study.close()
  const again = await open()
  await again.getByLabel('检索批量全文库').fill('northern orchard')
  await expect(again.getByTestId('corpus-count')).toHaveText('找到 1')
  await expect(again.locator('.corpus-list')).toContainText('第 2 页')
  await again.getByRole('button', { name: '加入并精读' }).click()
  await expect(again.getByRole('spinbutton', { name: 'PDF 页码' })).toHaveValue('2')
  await again.getByRole('button', { name: '文献库', exact: true }).click()
  await expect(again.locator('.study-row-paper')).toHaveCount(1)
  expect(dawn.requests).toHaveLength(0)
})

test('distillation keeps cited excerpts separate from generated lines, prompts for review and rejects unapproved text on export', async ({
  dawn,
}, info) => {
  const { app, page, dir } = dawn
  const event = app.waitForEvent('window')
  await page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await event
  const btn = (name: string) => study.getByRole('button', { name, exact: true })
  const statement = 'Grazing decreased biomass by 11% in wet plots.'
  await study
    .getByTestId('study-import')
    .setInputFiles([
      await paper('Orchard', statement),
      await paper('Prairie', 'Biomass increased in the southern prairie.'),
    ])
  await expect(study.locator('.study-row-paper')).toHaveCount(2)
  await btn('研究探索').click()
  await btn('证据凝练').click()
  await study.getByLabel('全部词组').check()
  await study.getByLabel('关注指标').fill('放牧,生物量')
  await btn('提炼原句').click()
  await expect(study.locator('.digest-hit')).toHaveCount(1)
  await btn('每篇取首句').click()
  await expect(study.locator('.digest-hit[data-chosen=true]')).toContainText(statement)
  expect(dawn.requests).toHaveLength(0)
  await btn('AI 凝练').click()
  await btn('同意并继续').click()
  await expect(study.getByText(/数字或符号待核/)).toBeVisible()
  await expect(study.getByText('缺失或未知来源')).toBeVisible()
  await expect(study.getByLabel('已核对，附入导出').first()).toBeDisabled()
  await expect(study.getByLabel('已核对，附入导出').last()).toBeDisabled()
  const save = async (n: string) => {
    const path = join(dir, n)
    await app.evaluate(({ BrowserWindow }, target) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('study.html'))!
      win.webContents.session.once('will-download', (_event, item) => item.setSavePath(target))
    }, path)
    await btn('Markdown').click()
    await expect.poll(() => existsSync(path) && readFileSync(path).length > 0).toBe(true)
    return readFileSync(path, 'utf8')
  }
  const before = await save('initial.md')
  expect(before).toContain(statement)
  expect(before).not.toContain('999')
  await btn('修订').first().click()
  await study.getByLabel('修订表述和引文编号').fill('[S1] 湿润样地中生物量下降11%。')
  await btn('完成修订').click()
  await study.getByLabel('已核对，附入导出').first().check()
  await btn('回原文').first().click()
  await expect(study.getByRole('spinbutton', { name: 'PDF 页码' })).toHaveValue('2')
  await btn('研究探索').click()
  await expect(study.getByLabel('已核对，附入导出').first()).toBeChecked()
  await expect(study.locator('.digest-hit[data-chosen=true]')).toContainText(statement)
  const after = await save('amended.md')
  expect(after).toContain('湿润样地中生物量下降11%')
  expect(after).not.toContain('999')
  await study.screenshot({ path: info.outputPath('distill-review.png') })
  await btn('用原句建立问题').click()
  await expect(study.locator('.ex-entry').first()).toContainText(statement)
  expect(dawn.requests).toHaveLength(1)
})

test.describe('cross-paper evidence', () => {
  test.use({
    dawnOptions: {
      showHome: true,
      reply: '[S1][S2] 差异与边界 — 两处样地的方向不同，不能直接合并。\n[S1] 共同发现 — 两篇均有改善。',
    },
  })
  test('reviewed synthesis persists with exact sources, never the rejected comparison', async ({ dawn }, info) => {
    const { page, app } = dawn
    const open = async () => {
      const event = app.waitForEvent('window')
      await page.getByRole('button', { name: '文献模式', exact: true }).click()
      return await event
    }
    const study = await open()
    const btn = (name: string) => study.getByRole('button', { name, exact: true })
    await study
      .getByTestId('study-import')
      .setInputFiles([
        await paper('First experiment', 'Biomass declined in grazed valley plots.'),
        await paper('Second experiment', 'Biomass increased in mountain plots.'),
      ])
    await expect(study.locator('.study-row-paper')).toHaveCount(2)
    await btn('研究探索').click()
    await btn('证据凝练').click()
    await expect(btn('跨篇归纳')).toBeDisabled()
    await btn('每篇取首句').click()
    await study.getByLabel('凝练问题').fill('不同生境的生物量是否可比？')
    await btn('跨篇归纳').click()
    await btn('同意并继续').click()
    const decisions = study.getByLabel('已核对，附入导出')
    await expect(decisions).toHaveCount(2)
    await expect(decisions.last()).toBeDisabled()
    await decisions.first().check()
    await study.screenshot({ path: info.outputPath('cross.png') })
    await study.getByRole('button', { name: /保存已核结论与依据/ }).click()
    await expect(study.getByLabel('研究笔记')).toHaveValue(/两处样地/)
    await expect(study.locator('.ex-meta').getByText('本机保存').first()).toBeVisible()
    await study.close()
    const reopened = await open()
    await reopened.getByRole('button', { name: '研究探索', exact: true }).click()
    await reopened.getByRole('button', { name: '研究问题', exact: true }).click()
    await expect(reopened.getByLabel('研究笔记')).toHaveValue(/\[S1\]\[S2\]/)
    await expect(reopened.getByLabel('研究笔记')).not.toHaveValue(/均有改善/)
    await expect(reopened.locator('.ex-entry blockquote')).toHaveCount(2)
    await expect(reopened.locator('.ex-entry').filter({ hasText: 'valley' })).toHaveCount(1)
    expect(dawn.requests).toHaveLength(1)
  })
})
