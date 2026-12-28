import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import type { LiteratureTarget } from '../src/protocol/literature-window.js'
import { expect, test, 进坞, 在项目里开会话 } from './fixtures.js'

test('project PDFs open in one library group, reuse existing copies and append paths only when requested', async ({
  dawn,
}, info) => {
  const { workspace, page, app } = dawn
  async function pdf(name: string, title: string) {
    const document = await PDFDocument.create()
    document.setTitle(title)
    document.addPage([550, 720]).drawText('Methods and results for grassland biomass', { x: 32, y: 490, size: 13 })
    const bytes = Buffer.from(await document.save())
    writeFileSync(join(workspace, name), bytes)
    return bytes
  }
  const first = await pdf('meadow.pdf', 'Meadow survey')
  await pdf('coast.PDF', 'Coastal vegetation')
  writeFileSync(join(workspace, 'copy.pdf'), first)
  writeFileSync(join(workspace, 'notes.txt'), 'leave intact')
  await 在项目里开会话(page)
  const chat = page.locator('.conversation .composer textarea')
  await chat.fill('Keep this analysis')
  await 进坞(page, '文件')
  await page.getByRole('button', { name: '刷新当前文件夹和文件内容', exact: true }).click()
  const row = (name: string) => page.locator('.tree-row[data-file-kind=pdf]').filter({ hasText: name })
  const menu = (name: string) => page.getByRole('menuitem', { name, exact: true })
  await page.locator('.tree-row').filter({ hasText: 'notes.txt' }).click({ button: 'right' })
  await expect(menu('作为项目文献打开')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await row('meadow.pdf').click({ modifiers: ['Meta'] })
  await row('coast.PDF').click({ button: 'right' })
  await menu('加入文献多选').click()
  await row('copy.pdf').click({ modifiers: ['ControlOrMeta'] })
  await expect(page.getByText('已选 3 篇', { exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('project-select.png') })
  const opened = app.waitForEvent('window')
  await page.getByRole('button', { name: '打开所选文献', exact: true }).click()
  const study = await opened
  await expect(study.locator('.study-tab')).toHaveCount(2)
  await expect(study.locator('.study-tab[data-current=true]')).toContainText('Meadow')
  const tabs = study.getByRole('tablist', { name: '已打开的文献' })
  const current = tabs.getByRole('tab', { selected: true })
  await current.press('ArrowRight')
  await expect(current).toContainText('Coastal')
  await study.setViewportSize({ width: 800, height: 580 })
  await expect(current).toBeInViewport({ ratio: 0.98 })
  await expect(tabs.getByRole('button', { name: /^关闭文献 Coastal/ })).toBeInViewport({ ratio: 0.98 })
  await current.press('ArrowLeft')
  await expect(current).toContainText('Meadow')
  await study.setViewportSize({ width: 1440, height: 900 })
  await expect(chat).toHaveValue('Keep this analysis')
  await study.getByRole('button', { name: '文献库', exact: true }).click()
  await expect(study.locator('.study-row-paper input:checked')).toHaveCount(2)
  const nav = await study.evaluate(() => JSON.parse(localStorage.getItem('study.navigation')!))
  expect(nav.topic).toBe('项目 · workspace')
  expect(nav.topic).not.toContain(workspace)
  await study.screenshot({ path: info.outputPath('project-library.png') })
  await study.close()
  const reopened = app.waitForEvent('window')
  await row('coast.PDF').click({ button: 'right' })
  await menu('作为项目文献打开').click()
  const again = await reopened
  await expect(again.locator('.study-tab[data-current=true]')).toContainText('Coastal')
  await again.getByRole('button', { name: '文献库', exact: true }).click()
  await expect(again.locator('.study-row-paper')).toHaveCount(2)
  await expect(again.locator('.study-row-paper input:checked')).toHaveCount(1)
  await again.close()
  await row('meadow.pdf').click({ modifiers: ['Meta'] })
  await row('coast.PDF').click({ modifiers: ['Meta'] })
  await page.getByRole('button', { name: '引用路径到会话', exact: true }).click()
  await expect(chat).toHaveValue('Keep this analysis @meadow.pdf @coast.PDF ')
  expect(readFileSync(join(workspace, 'meadow.pdf'))).toEqual(first)
  expect(dawn.requests).toHaveLength(0)
})

test('cross-project transfers require review even if the workbench changed before clicking Pin', async ({ dawn }) => {
  const { app, page, workspace } = dawn
  const doc = await PDFDocument.create()
  doc.addPage([460, 650]).drawText('Grassland biomass survey', { x: 20, y: 360, size: 13 })
  writeFileSync(join(workspace, 'study.pdf'), Buffer.from(await doc.save()))
  await 在项目里开会话(page)
  await 进坞(page, '文件')
  await page.getByRole('button', { name: '刷新当前文件夹和文件内容', exact: true }).click()
  await page.locator('.tree-row[data-file-kind=pdf]').filter({ hasText: 'study.pdf' }).click({ button: 'right' })
  const opened = app.waitForEvent('window')
  await page.getByRole('menuitem', { name: '作为项目文献打开', exact: true }).click()
  const study = await opened
  const reader = study.locator('.study-reader')
  const pin = async () => {
    await reader
      .locator('.pdf-text-layer span')
      .filter({ hasText: 'Grassland' })
      .first()
      .evaluate((node) => {
        const range = document.createRange()
        range.selectNodeContents(node)
        const selection = window.getSelection()!
        selection.removeAllRanges()
        selection.addRange(range)
        node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      })
    await reader.getByRole('button', { name: '更多选区操作' }).click()
    await reader.getByRole('button', { name: '在 IDE 旁看' }).first().click()
  }
  const dialog = study.getByRole('dialog', { name: '在 IDE 旁看' })
  const send = dialog.getByRole('button', { name: '添加文献参考' })
  const review = dialog.getByRole('button', { name: '确认已变更的目标' })
  const close = dialog.getByRole('button', { name: '关闭' })
  await pin()
  await expect(send).toBeEnabled()
  await close.click()
  const target = async () =>
    study.evaluate(() => {
      let dest: LiteratureTarget | null = null
      window.literature!.onTarget((t) => {
        dest = t
      })()
      return dest as LiteratureTarget | null
    })
  const first = (await target())!
  expect(first.origin).toBeTruthy()
  const change = async (switchProject: boolean) => {
    const next = await page.evaluate(
      async ({ first, switchProject }) => {
        const dest = {
          ...first,
          id: crypto.randomUUID(),
          ...(switchProject ? { origin: crypto.randomUUID(), project: 'Another project' } : {}),
        }
        await window.literatureHost!.setTarget(dest)
        return dest
      },
      { first, switchProject },
    )
    await expect.poll(target).toEqual(next)
  }
  // A new script changes the destination token, but stays in the same workbench.
  await change(false)
  await pin()
  await expect(send).toBeEnabled()
  await close.click()
  await change(true)
  await pin()
  await expect(dialog).toContainText('Another project')
  await expect(send).toHaveCount(0)
  await expect(review).toBeVisible()
  await dialog.getByRole('combobox').first().selectOption('method')
  await expect(dialog.getByRole('button', { name: '选择项目数据' })).toBeDisabled()
  await review.click()
  await expect(send).toBeEnabled()
  await close.click()
  await expect(page.locator('.selection-quote-card')).toHaveCount(0)
  expect(dawn.requests).toHaveLength(0)
})

test('consecutive same-name projects have independent topics and keep all library records', async ({ dawn }) => {
  const { page, app } = dawn
  const pdf = async (title: string) => {
    const doc = await PDFDocument.create()
    doc.setTitle(title)
    doc.addPage([440, 720]).drawText(title)
    return Buffer.from(await doc.save()).toString('base64')
  }
  await 在项目里开会话(page)
  const opened = app.waitForEvent('window')
  const batch = async (title: string, digit: string) => ({
    label: 'Grassland',
    key: digit.repeat(16),
    files: [{ name: 'study.pdf', base64: await pdf(title) }],
  })
  await page.evaluate(
    async (batches) => {
      for (const { files, ...metadata } of batches) {
        const { name, base64 } = files[0]!
        await window.literatureHost!.openProject(
          { projectPapers: { ...metadata, id: crypto.randomUUID(), files: [{ name }] } },
          async () => ({ data: base64, end: true }),
        )
      }
    },
    [await batch('Biomass measurements', 'a'), await batch('Canopy measurements', 'b')],
  )
  const study = await opened
  await expect(study.locator('.study-tab')).toHaveCount(2)
  await study.getByRole('button', { name: '文献库', exact: true }).click()
  await expect(study.locator('.study-row-paper')).toHaveCount(1)
  await expect(study.locator('.study-row-paper')).toContainText('Canopy')
  const nav = await study.evaluate(() => JSON.parse(localStorage.getItem('study.navigation')!))
  expect(nav.topics).toEqual(['项目 · Grassland', '项目 · Grassland (2)'])
  await study
    .getByRole('button', { name: /全部文献/ })
    .first()
    .click()
  await expect(study.locator('.study-row-paper')).toHaveCount(2)
  // An ungrouped preview must not inherit the last project or its selection.
  await study
    .getByRole('button', { name: /项目 · Grassland \(2\)/ })
    .first()
    .click()
  await expect(study.locator('.study-row-paper')).toHaveCount(1)
  await page.evaluate(
    (base64) => window.literatureHost!.open({ base64, path: 'preview.pdf', page: 1 }),
    await pdf('Independent preview'),
  )
  await expect(study.locator('.study-tab[data-current=true]')).toContainText('Independent')
  await study.getByRole('button', { name: '文献库', exact: true }).click()
  await expect(study.locator('.study-row-paper')).toHaveCount(3)
  const checked = study.locator('.study-row-paper').filter({ has: study.locator('input:checked') })
  await expect(checked).toHaveCount(1)
  await expect(checked).toContainText('Independent')
  await study
    .getByRole('button', { name: /项目 · Grassland \(2\)/ })
    .first()
    .click()
  await expect(study.locator('.study-row-paper')).toHaveCount(1)
  await expect(study.locator('.study-row-paper')).toContainText('Canopy')
  expect(dawn.requests).toHaveLength(0)
})

test('a study reload revokes an outstanding pull and exposes no project path or old port', async ({ dawn }) => {
  const { app, page } = dawn
  await 在项目里开会话(page)
  const opened = app.waitForEvent('window')
  const id = await page.evaluate(() => {
    const id = crypto.randomUUID()
    const projectPapers = { id, key: 'b'.repeat(16), label: 'Meadow', files: [{ name: 'trial.pdf' }] }
    const trace = document.documentElement.dataset
    void window.literatureHost!.openProject({ projectPapers }, () => {
      trace.pulled = 'yes'
      return new Promise(() => {})
    }).then(() => { trace.closed = 'completed' }, () => { trace.closed = 'cancelled' })
    return id
  })
  const study = await opened
  await expect(page.locator('html')).toHaveAttribute('data-pulled', 'yes')
  await study.reload()
  await expect(page.locator('html')).toHaveAttribute('data-closed', 'cancelled', { timeout: 5000 })
  await expect(study.evaluate(id => window.literature!.readProject(id), id)).rejects.toThrow(/已停止/)
  await expect(study.locator('.study-tab')).toHaveCount(0)
  expect(dawn.requests).toHaveLength(0)
})

test('analysis activity and project data preview use the active local destination only', async ({ dawn }) => {
  const { app, page, workspace } = dawn
  await 在项目里开会话(page)
  await expect(page.evaluate(() => window.literatureHost!.columns(crypto.randomUUID()))).rejects.toThrow(/文献窗口/)
  const opened = app.waitForEvent('window')
  await page.evaluate(() => window.literatureHost!.open())
  const study = await opened
  const targetId = async () => study.evaluate(() => {
    let token = ''
    window.literature!.onTarget(target => { token = target?.id ?? '' })()
    return token
  })
  await expect.poll(targetId).not.toBe('')
  const id = await targetId()
  await expect(page.evaluate(() => window.literatureHost!.columns(crypto.randomUUID()))).rejects.toThrow(/本地项目/)
  const csv = join(workspace, 'meadow.csv')
  writeFileSync(csv, 'Site,Richness\nprivate-site,8\n')
  await app.evaluate(({ dialog, BrowserWindow }, file) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async (parent) => {
      dialog.showOpenDialog = original
      if (!(parent instanceof BrowserWindow) || parent.webContents.getURL().includes('study.html'))
        throw Error('Expected the workbench as dialog parent')
      return { filePaths: [file], canceled: false }
    }
  }, csv)
  const result = await page.evaluate(id => window.literatureHost!.columns(id), id)
  expect(result?.columns.map(c => c.name)).toEqual(['Site', 'Richness'])
  expect(JSON.stringify(result)).not.toMatch(/private-site|workspace\//)
  await page.evaluate(() => window.literatureHost!.setAnalysisBusy(true))
  const busy = () => study.evaluate(() => {
    let current: boolean | null = null
    window.literature!.onAnalysisBusy(value => { current = value })()
    return current
  })
  await expect.poll(busy).toBe(true)
  await page.evaluate(() => window.literatureHost!.setAnalysisBusy(false))
  await expect.poll(busy).toBe(false)
  await study.close()
  await expect(page.evaluate(id => window.literatureHost!.columns(id), id)).rejects.toThrow(/文献窗口/)
  expect(dawn.requests).toHaveLength(0)
})
