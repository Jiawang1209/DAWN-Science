import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { test, expect, 在项目里开会话, type DawnFixture } from './fixtures.js'
import type { LiteratureTarget } from '../src/protocol/literature-window.js'

test.use({ dawnOptions: { reply: '```python\nprint(42)\n```' } })

async function choose(dawn: DawnFixture, path: string) {
  await dawn.app.evaluate(({ dialog }, file) => {
    const old = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = old
      return { filePaths: [file], canceled: false }
    }
  }, path)
}

test('local project columns, reviewed analysis code and evidence return stay scoped to one article and one session', async ({
  dawn,
}, info) => {
  const { page, app, workspace } = dawn
  const csv = join(workspace, 'plots.csv')
  const contents = 'Biomass (g/m2),Site,Block\n2.5,Meadow,hidden-row-A\nNA,Creek,hidden-row-B\n'
  writeFileSync(csv, contents)
  const outside = join(dawn.dir, 'outside.csv')
  writeFileSync(outside, 'private,headers\n1,2')
  await 在项目里开会话(page)
  const chat = page.locator('.conversation .composer textarea')
  await chat.fill('核对均值')
  await chat.press('Enter')
  await page.getByRole('button', { name: '在旁边编辑', exact: true }).click()
  const editor = page.getByRole('textbox', { name: '脚本代码编辑器', exact: true })
  await editor.fill('print(421)\n# private draft')
  await chat.fill('我的待发草稿')
  const opened = app.waitForEvent('window')
  await page.evaluate(() => window.literatureHost!.open())
  const study = await opened
  const pdf = await PDFDocument.create()
  pdf.addPage([490, 610]).drawText('Biomass (g/m2) by Site', { x: 30, y: 480, size: 16 })
  await study
    .getByTestId('study-import')
    .setInputFiles({ name: 'Local trial.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) })
  const reader = study.locator('.study-reader')
  const target = await study.evaluate(() => {
    let current: LiteratureTarget | null = null
    window.literature!.onTarget((t) => {
      current = t
    })()
    return current as LiteratureTarget | null
  })
  expect(target).toBeTruthy()
  await choose(dawn, outside)
  await expect(study.evaluate((dest) => window.literature!.columns(dest), target!)).rejects.toThrow(/当前项目/)
  await reader
    .locator('.pdf-text-layer span')
    .filter({ hasText: 'Biomass' })
    .first()
    .evaluate((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
      node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    })
  await reader.getByRole('button', { name: '在 IDE 旁看' }).first().click()
  const form = study.getByRole('dialog', { name: '在 IDE 旁看' })
  await form.getByRole('combobox').first().selectOption('method')
  await choose(dawn, csv)
  await form.getByRole('button', { name: '选择项目数据' }).click()
  await expect(form).toContainText('plots.csv')
  await expect(form).not.toContainText(/hidden-row|Meadow|Creek/)
  await expect(form.getByLabel('数据列 1', { exact: true })).toHaveValue('Biomass (g/m2)')
  await expect(form.getByLabel('数据列 2', { exact: true })).toHaveValue('Site')
  await expect(form).toContainText('缺失 1/2')
  await form.getByLabel('论文变量 1', { exact: true }).fill('Biomass (kg/m2)')
  await form.getByLabel('数据列 1', { exact: true }).selectOption('Biomass (g/m2)')
  await expect(form).toContainText('单位冲突')
  await expect(form.locator('.study-draft')).toHaveCount(0)
  await form.getByLabel('论文变量 1', { exact: true }).fill('Biomass (g/m2)')
  await form.getByLabel('分析草稿类型').selectOption('group')
  await expect(form.locator('.study-draft')).toContainText('groupby')
  await form.getByLabel('分析语言').selectOption('R')
  await expect(form.locator('.study-draft')).toContainText('aggregate')
  await form.getByRole('checkbox', { name: '附上代码草稿' }).check()
  await form.screenshot({ path: info.outputPath('mapping.png') })
  await form.getByRole('button', { name: '添加文献参考' }).click()
  const side = page.locator('.lit-sidecar')
  await expect(side).toContainText('aggregate')
  await expect(side).not.toContainText('hidden-row')
  await expect(chat).toHaveValue('我的待发草稿')
  await expect(editor).toContainText('private draft')
  await side.getByRole('button', { name: '关联分析证据' }).click()
  const review = page.getByRole('dialog', { name: '关联分析证据' })
  const preview = review.locator('textarea')
  await expect(preview).toHaveValue(/print\(421\)/)
  await preview.evaluate((box: HTMLTextAreaElement) => box.setSelectionRange(0, 10))
  await review.getByRole('button', { name: '只保留选段' }).click()
  await expect(preview).toHaveValue('print(421)')
  await review.getByRole('button', { name: '确认带入文献' }).click()
  const evidence = study.getByRole('dialog', { name: '确认关联分析证据' })
  await expect(evidence).toContainText('print(421)')
  await expect(evidence).not.toContainText('private draft')
  await evidence.getByRole('button', { name: '保存关联证据' }).click()
  await expect(evidence).toHaveCount(0)
  await side.getByRole('button', { name: '关联分析证据' }).click()
  const answer = review.getByRole('option', { name: /会话答复/ }).first()
  await expect(answer).toHaveCount(1)
  await review.getByLabel('选择代码或结果').selectOption((await answer.getAttribute('value')) ?? '')
  await expect(preview).toHaveValue(/print\(42\)/)
  await review.getByRole('button', { name: '确认带入文献' }).click()
  await expect(evidence).toContainText('会话答复（未经运行核验）')
  await evidence.getByRole('button', { name: '放弃' }).click()
  await expect(evidence).toHaveCount(0)
  await study.reload()
  await study.getByRole('button', { name: '研究探索' }).click()
  await study.getByRole('button', { name: '关联分析记录' }).click()
  const saved = study.getByRole('dialog', { name: '关联分析证据', exact: true })
  await expect(saved).toContainText('print(421)')
  await expect(saved.locator('article')).toHaveCount(1)
  await expect(saved).not.toContainText('print(42)')
  await saved.screenshot({ path: info.outputPath('analysis-link.png') })
  await saved.getByRole('button', { name: '回文献原页' }).click()
  await expect(reader.locator('canvas[data-rendered=true]').first()).toBeVisible()
  expect(readFileSync(csv, 'utf8')).toBe(contents)
  await expect(chat).toHaveValue('我的待发草稿')
  await expect(editor).toContainText('private draft')
  expect(dawn.requests).toHaveLength(1)
  await side.getByRole('button', { name: '在 IDE 新建草稿' }).click()
  await expect(editor).toContainText('aggregate')
  await expect(editor).toContainText('plots.csv')
  await expect(page.getByLabel('脚本保存路径', { exact: true })).toHaveValue(/\.R$/i)
  await expect(chat).toHaveValue('我的待发草稿')
  await page.screenshot({ path: info.outputPath('ide-draft.png') })
  await page.getByLabel('切换脚本', { exact: true }).click()
  await page.locator('.studio-tabs button').first().click()
  await expect(editor).toContainText('private draft')
  expect(dawn.requests).toHaveLength(1)
  expect(readFileSync(csv, 'utf8')).toBe(contents)
})

test('advanced methods bind explicit roles and reset prior code approval when a setting changes', async ({
  dawn,
}, info) => {
  const { page, app, workspace } = dawn
  await 在项目里开会话(page)
  const csv = join(workspace, 'effects.csv')
  const contents = 'yi,se,study,vi\n0.2,0.1,Private-A,0.01\n0.4,0.2,Private-B,0.04\n0.3,0.1,Private-C,0.01\n'
  writeFileSync(csv, contents)
  const opened = app.waitForEvent('window')
  await page.evaluate(() => window.literatureHost!.open())
  const study = await opened
  const pdf = await PDFDocument.create()
  pdf.addPage([490, 610]).drawText('Effect size yi and sampling variance vi by study', { x: 30, y: 470, size: 14 })
  await study
    .getByTestId('study-import')
    .setInputFiles({ name: 'Evidence.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) })
  const reader = study.locator('.study-reader')
  await reader
    .locator('.pdf-text-layer span')
    .filter({ hasText: 'sampling variance' })
    .first()
    .evaluate((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      const sel = window.getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)
      node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    })
  await reader.getByRole('button', { name: '在 IDE 旁看' }).first().click()
  const form = study.getByRole('dialog', { name: '在 IDE 旁看' })
  await form.getByRole('combobox').first().selectOption('method')
  await choose(dawn, csv)
  await form.getByRole('button', { name: '选择项目数据' }).click()
  const mode = form.getByLabel('分析草稿类型')
  const draft = form.locator('.study-draft')
  const variable = (n: number) => form.getByLabel('论文变量 ' + n, { exact: true })
  await mode.selectOption('meta')
  await expect(form).toContainText('独立研究编号')
  await expect(draft).toHaveCount(0)
  await variable(1).fill('yi')
  await variable(2).fill('se')
  await variable(3).fill('study')
  await expect(draft).toContainText('vi = matrix[:, 1] ** 2')
  const attach = form.getByRole('checkbox', { name: '附上代码草稿' })
  await attach.check()
  await form.getByLabel('第二列输入').selectOption('variance')
  await expect(variable(2)).toHaveValue('')
  await expect(draft).toHaveCount(0)
  await variable(2).fill('vi')
  await expect(draft).toContainText('DL pooled effect')
  await expect(draft).not.toContainText('vi = matrix[:, 1] ** 2')
  await expect(attach).not.toBeChecked()
  await expect(form).not.toContainText('Private-')
  await mode.scrollIntoViewIfNeeded()
  await mode.evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await study.screenshot({ path: info.outputPath('study-meta-analysis.png') })
  await mode.selectOption('mixed')
  await expect(draft).toHaveCount(0)
  await expect(form).toContainText('随机截距')
  await mode.selectOption('sem')
  await expect(form).toContainText('间接效应')
  await mode.selectOption('spatial')
  await form.getByLabel('近邻数 k').selectOption('7')
  await expect(form).toContainText('k = 7')
  await variable(2).fill('longitude')
  await expect(form).toContainText('不能直接使用经纬度')
  expect(readFileSync(csv, 'utf8')).toBe(contents)
  expect(dawn.requests).toHaveLength(0)
})
