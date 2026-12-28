import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { LiteratureLibraryStore } from '../src/files/literature-library-store.js'
import { test, expect, type DawnFixture } from './fixtures.js'

test.use({ dawnOptions: { showHome: true, fakeOpenAlex: true, fakeCrossref: true } })

async function openStudy({ page, app }: DawnFixture) {
  const opening = app.waitForEvent('window')
  await page.getByRole('button', { name: '文献模式', exact: true }).click()
  const study = await opening
  await expect(study.locator('.study-library')).toBeVisible()
  return study
}

test('existing DAWN papers import as independent copies without disclosing project details', async ({ dawn }) => {
  const document = await PDFDocument.create()
  document.addPage().drawText('A local, isolated study fixture.')
  const pdf = await document.save()
  const fingerprint = createHash('sha256').update(pdf).digest('hex')
  const vault = join(dawn.dir, 'pdf-library-files')
  mkdirSync(vault, { recursive: true })
  const file = join(vault, fingerprint + '.pdf')
  writeFileSync(file, pdf)
  const { default: Database } = await import('better-sqlite3')
  const db = new Database(join(dawn.dir, 'pdf-research.sqlite'))
  try {
    const store = new LiteratureLibraryStore(db)
    const { id } = store.create('private-workspace', 'Grassland studies')
    store.add(id, {
      title: 'Local meadow survey', authors: ['Xu'], year: 2024, notes: 'private-notes', tags: ['meadow'],
    }, [{ fingerprint, originPath: '/private-source.pdf', name: 'private-source.pdf', pages: 1, indexedPages: 1 }], 'private-origin')
  } finally { db.close() }
  const study = await openStudy(dawn)
  const catalog = await study.evaluate(() => window.literature!.catalog('library'))
  expect(JSON.stringify(catalog)).not.toContain('private-')
  expect(JSON.stringify(catalog)).not.toContain(fingerprint)
  expect(catalog).toEqual([expect.objectContaining({ title: 'Local meadow survey', pdf: true })])
  await expect(study.evaluate(path => window.literature!.attachment(path), file)).rejects.toThrow('授权')
  await study.reload()
  await expect(study.locator('.study-library')).toBeVisible()
  await expect(study.evaluate(id => window.literature!.attachment(id), catalog[0]!.id)).rejects.toThrow('授权')
  await study.getByRole('button', { name: '其他导入方式' }).click()
  await study.getByRole('menuitem', { name: /检索与馆藏/ }).click()
  await study.getByRole('button', { name: 'DAWN 馆藏' }).click()
  const list = study.locator('.study-catalog')
  await list.getByRole('checkbox', { name: 'Local meadow survey' }).check()
  await study.getByRole('button', { name: /导入所选/ }).click()
  await expect(study.locator('.study-row-paper')).toContainText('Local meadow survey')
  expect(readFileSync(file)).toEqual(Buffer.from(pdf))
  await study.close()
  // Removing the isolated fixture from view should not affect the saved copy.
  renameSync(file, file + '.offline')
  const reopened = await openStudy(dawn)
  await expect(reopened.evaluate(id => window.literature!.attachment(id), catalog[0]!.id)).rejects.toThrow('授权')
  await reopened.locator('.study-row-paper').getByRole('button', { name: '精读' }).click()
  await expect(reopened.locator('.study-reader canvas[data-rendered=true]').first()).toBeVisible()
  expect(dawn.openalex!.requests).toHaveLength(0)
  expect(dawn.crossref!.requests).toHaveLength(0)
  expect(dawn.requests).toHaveLength(0)
})

test('search is explicit, metadata-only, respects plugin read settings and never invokes an agent', async ({ dawn }) => {
  const study = await openStudy(dawn)
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  await study.getByRole('button', { name: '其他导入方式' }).click()
  await study.getByRole('menuitem', { name: /检索与馆藏/ }).click()
  const query = study.getByPlaceholder('关键词或 DOI')
  await query.fill('soil diversity')
  expect(dawn.openalex!.requests).toHaveLength(0)
  expect(dawn.crossref!.requests).toHaveLength(0)
  await button('检索').click()
  const list = study.locator('.study-catalog')
  await expect(list).toContainText('Soil community observations')
  expect(dawn.openalex!.requests).toEqual([{ path: '/works', query: expect.objectContaining({ search: 'soil diversity', per_page: '20' }) }])
  await button('Crossref').click()
  await query.fill('https://doi.org/10.1234/example')
  expect(dawn.crossref!.requests).toHaveLength(0)
  await button('检索').click()
  await expect(list).toContainText('Warming and soil diversity')
  expect(dawn.crossref!.requests).toEqual([{ path: '/works/10.1234/example', query: {} }])
  await list.getByRole('checkbox', { name: 'Warming and soil diversity' }).check()
  await study.getByRole('button', { name: /导入所选/ }).click()
  await expect(study.locator('.study-row-paper')).toContainText('Warming and soil diversity')
  await expect(study.locator('.study-row-paper').getByRole('button', { name: '查看' })).toBeVisible()
  expect((await dawn.page.evaluate(() => window.dawn!.invoke('setPluginFlag', { pluginId: 'literature', family: 'read', on: false }))).ok).toBe(true)
  await expect(study.evaluate(() => window.literature!.search('OpenAlex', 'forbidden', false))).rejects.toThrow('禁用')
  await expect(study.evaluate(() => window.literature!.search('https://invalid.test' as 'Crossref', 'forbidden', false))).rejects.toThrow('请选择')
  expect(dawn.openalex!.requests).toHaveLength(1)
  expect(dawn.crossref!.requests).toHaveLength(1)
  expect(dawn.requests).toHaveLength(0)
})

test('Zotero import uses the chosen database without following linked PDFs or changing the source', async ({ dawn }) => {
  const path = join(dawn.dir, 'zotero.sqlite')
  const { default: Database } = await import('better-sqlite3')
  const db = new Database(path)
  try {
    db.exec(`
      CREATE TABLE items(itemID INTEGER,key TEXT,itemTypeID INTEGER);
      CREATE TABLE itemTypes(itemTypeID INTEGER,typeName TEXT);
      CREATE TABLE fieldsCombined(fieldID INTEGER,fieldName TEXT);
      CREATE TABLE itemData(itemID INTEGER,fieldID INTEGER,valueID INTEGER);
      CREATE TABLE itemDataValues(valueID INTEGER,value TEXT);
      CREATE TABLE itemAttachments(parentItemID INTEGER,itemID INTEGER,path TEXT,contentType TEXT);
      INSERT INTO items VALUES (1,'SECRETKEY',1),(2,'FILEKEY',2);
      INSERT INTO itemTypes VALUES (1,'journalArticle'),(2,'attachment');
      INSERT INTO fieldsCombined VALUES (1,'title');
      INSERT INTO itemData VALUES (1,1,1);
      INSERT INTO itemDataValues VALUES (1,'Zotero field observations');
      INSERT INTO itemAttachments VALUES (1,2,'file:///private/unrelated.pdf','application/pdf');
    `)
  } finally { db.close() }
  const original = readFileSync(path)
  const study = await openStudy(dawn)
  // Stub only the OS file picker, once, inside the isolated Electron test process.
  await dawn.app.evaluate(({ dialog }, chosen) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [chosen] }
    }
  }, path)
  const button = (name: string) => study.getByRole('button', { name, exact: true })
  await study.getByRole('button', { name: '其他导入方式' }).click()
  await study.getByRole('menuitem', { name: /检索与馆藏/ }).click()
  await button('Zotero').click()
  await button('选择 zotero.sqlite').click()
  const list = study.locator('.study-catalog')
  await list.getByRole('checkbox', { name: 'Zotero field observations' }).check()
  await expect(list).not.toContainText('PDF')
  await study.getByRole('button', { name: /导入所选/ }).click()
  await expect(study.locator('.study-row-paper')).toContainText('Zotero field observations')
  await expect(study.locator('.study-row-paper').getByRole('button', { name: '查看' })).toBeVisible()
  expect(readFileSync(path)).toEqual(original)
  expect(dawn.openalex!.requests).toHaveLength(0)
  expect(dawn.crossref!.requests).toHaveLength(0)
  expect(dawn.requests).toHaveLength(0)
})
