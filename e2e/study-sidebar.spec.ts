import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type DawnFixture } from './fixtures.js'

test.use({ dawnOptions: { showHome: true, firstChunkDelayMs: 1800, reply: 'Selected sites [S1].' } })

async function openStudy({ app, page }: DawnFixture) {
  const opened = app.waitForEvent('window')
  await page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opened
  await study.setViewportSize({ width: 1420, height: 880 })
  const side = study.locator('.study-sidebar')
  const nav = (name: string) => side.getByRole('button', { name, exact: true })
  await expect(nav('文献库')).toBeVisible()
  return { study, side, nav }
}

const catalog = {
  name: 'three.json', mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify([
    { title: 'Meadow', abstract: 'Meadow quadrats were surveyed in August.' },
    { title: 'Coast', abstract: 'Coastal plots were sampled twice.' },
    { title: 'Forest', abstract: 'Unselected forest observation.' },
  ])),
}

test('文献侧栏保留文件导入，合并来源菜单和范围，紧凑布局可用键盘操作', async ({ dawn }) => {
  const { study, side, nav } = await openStudy(dawn)
  const more = nav('其他导入方式')
  const menu = study.getByRole('menu', { name: '其他导入方式' })
  const fileButton = nav('导入文献')
  const primary = await fileButton.boundingBox()
  const arrow = await more.boundingBox()
  expect(arrow!.x).toBeCloseTo(primary!.x + primary!.width)
  expect(arrow!.height).toEqual(primary!.height)
  await more.click()
  await expect(menu.getByRole('menuitem')).toHaveCount(3)
  await expect(menu.getByRole('menuitem', { name: '导入文件夹' })).toBeFocused()
  await study.keyboard.press('End')
  await expect(menu.getByRole('menuitem', { name: '手动录入题录' })).toBeFocused()
  await study.keyboard.press('Escape')
  await expect(more).toBeFocused()
  const [file] = await Promise.all([study.waitForEvent('filechooser'), fileButton.click()])
  expect(await file.element().evaluate((el: HTMLInputElement) => el.webkitdirectory)).toBe(false)
  await file.setFiles(catalog)
  await expect(study.locator('.study-row-paper')).toHaveCount(3)
  await expect(side.locator('.side-section-icon')).toHaveCount(0)
  await expect(side.locator('.side-section').getByRole('button', { name: '新建专题' })).toBeVisible()
  await study.getByRole('checkbox', { name: '选择 Meadow' }).check()
  await nav('新建专题').click()
  await study.getByLabel('专题名称').fill('Grass')
  await study.getByRole('button', { name: '创建专题' }).click()
  await expect(study.locator('.study-row-paper')).toHaveCount(1)
  await nav('综述').click()
  await nav('文献库').click()
  await expect(study.locator('.study-row-paper')).toHaveCount(1)
  await study.locator('.study-search input').fill('Meadow')
  await side.getByRole('button', { name: /全部文献/ }).click()
  await expect(study.locator('.study-search input')).toHaveValue('')
  await expect(study.locator('.study-row-paper')).toHaveCount(3)
  await expect(study.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await study.setViewportSize({ width: 800, height: 580 })
  await study.getByRole('button', { name: '展开侧边栏' }).click()
  await more.click()
  await expect(menu).toBeInViewport({ ratio: 1 })
  await study.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await more.click()
  await menu.getByRole('menuitem', { name: '手动录入题录' }).click()
  await expect(study.getByRole('dialog')).toBeVisible()
  await expect(side).toBeHidden()
  expect(dawn.requests).toHaveLength(0)
})

test('导入目录和记住的来源都可从同一个菜单进入，不自动发送查询', async ({ dawn }) => {
  const { study, nav } = await openStudy(dawn)
  const other = nav('其他导入方式')
  const folder = join(dawn.dir, 'references')
  mkdirSync(folder)
  writeFileSync(join(folder, catalog.name), catalog.buffer)
  await other.click()
  const [chooser] = await Promise.all([
    study.waitForEvent('filechooser'),
    study.getByRole('menuitem', { name: '导入文件夹' }).click(),
  ])
  expect(await chooser.element().evaluate((el: HTMLInputElement) => el.webkitdirectory)).toBe(true)
  await chooser.setFiles(folder)
  await expect(study.locator('.study-row-paper')).toHaveCount(3)
  const sources = study.getByRole('menuitem', { name: /检索与馆藏/ })
  await other.click()
  await sources.click()
  await study.getByRole('button', { name: 'Zotero', exact: true }).click()
  await study.keyboard.press('Escape')
  await other.click()
  await sources.click()
  await expect(study.getByRole('button', { name: '选择 zotero.sqlite' })).toBeVisible()
  expect(dawn.requests).toHaveLength(0)
})

test('对照提取、综述和研究探索保留会话，收起不打断回复，材料范围受控', async ({ dawn }) => {
  const { study, nav } = await openStudy(dawn)
  const chat = study.locator('.study-rail')
  const draft = chat.getByLabel('文献提问')
  const toggle = study.locator('.study-top').getByRole('button', { name: '切换文献问答' })
  await study.getByTestId('study-import').setInputFiles(catalog)
  for (const title of ['Coast', 'Meadow']) await study.getByRole('checkbox', { name: '选择 ' + title }).check()
  await chat.getByLabel('材料范围', { exact: true }).selectOption('multi')
  await draft.fill('未发送的草稿')
  for (const name of ['对照提取', '综述', '研究探索']) {
    await nav(name).click()
    await expect(draft).toHaveValue('未发送的草稿')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const right = study.locator('.study-content')
    const before = await right.evaluate(el => el.clientWidth)
    await expect(chat.getByRole('button', { name: '文献模型' })).toBeVisible()
    await toggle.click()
    await expect(chat).toBeHidden()
    await expect(study.locator('.study-top').getByRole('button', { name: '文献模型' })).toBeVisible()
    expect(await right.evaluate(el => el.clientWidth)).toBeGreaterThan(before + 250)
    await toggle.click()
    await expect(draft).toHaveValue('未发送的草稿')
    if (name !== '研究探索') {
      await expect(study.locator('.syn-title').getByText('本机保存')).toBeInViewport({ ratio: 1 })
    }
  }
  expect(dawn.requests).toHaveLength(0)
  await draft.fill('Which sites were surveyed?')
  await draft.press('Enter')
  await study.getByRole('button', { name: '同意并继续' }).click()
  await expect.poll(() => dawn.requests.length).toBe(1)
  await draft.fill('下一轮草稿')
  await toggle.click()
  await expect(study.locator('.study-top').getByRole('button', { name: '停止 AI' })).toBeVisible()
  await nav('综述').click()
  await expect(chat.locator('.study-messages')).toContainText('Selected sites')
  await expect(draft).toHaveValue('下一轮草稿')
  await chat.locator('.study-inline-citation').first().click()
  await expect(study.locator('.study-reader-fallback mark')).toHaveText(/Meadow quadrats|Coastal plots/)
  await expect(draft).toHaveValue('下一轮草稿')
  await study.getByRole('button', { name: '返回上一视图' }).click()
  await expect(study.locator('.syn-workspace')).toBeVisible()
  await expect(draft).toHaveValue('下一轮草稿')
  const sent = JSON.stringify(dawn.requests)
  expect(sent).toContain('Meadow quadrats')
  expect(sent).toContain('Coastal plots')
  expect(sent).not.toContain('Unselected forest')
  await nav('研究探索').click()
  await expect(chat).toBeHidden()
  await study.setViewportSize({ width: 800, height: 580 })
  await toggle.click()
  await expect(draft).toBeInViewport()
  await expect(study.locator('.study-explore')).toBeInViewport()
  await expect(study.locator('.study-middle')).toHaveCount(1)
  for (const node of ['.study-top', '.study-body', '.study-explore', '.study-composer']) {
    expect(await study.locator(node).evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
  expect(dawn.requests).toHaveLength(1)
})
