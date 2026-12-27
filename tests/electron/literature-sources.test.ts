import { afterEach, beforeEach, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LiteratureSources } from '../../src/electron/literature-sources.js'
import { importBibliography, importCatalog } from '../../src/files/literature-import.js'
import { LiteratureLibraryStore } from '../../src/files/literature-library-store.js'

let root: string
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'dawn-study-sources-')) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

const signal = new AbortController().signal
const bytes = Buffer.from('%PDF-1.7\nfixture')
const fingerprint = createHash('sha256').update(bytes).digest('hex')

async function library() {
  const path = join(root, 'pdf-research.sqlite')
  const vault = join(root, 'pdf-library-files')
  const file = join(vault, fingerprint + '.pdf')
  await mkdir(vault)
  await writeFile(file, bytes)
  const db = new Database(path)
  try {
    const store = new LiteratureLibraryStore(db)
    const lib = store.create('private-project', 'Wetlands')
    store.add(lib.id, {
      title: 'Plant survey', authors: ['Wang'], tags: ['grass'], notes: 'private-note', year: 2022,
    }, [{ fingerprint, originPath: '/private-source', name: 'private-file.pdf', pages: 1, indexedPages: 1 }], 'private-origin')
  } finally {
    db.close()
  }
  return { path, vault, file, sources: new LiteratureSources(root, async () => undefined) }
}

it('an empty catalog does not create a database and the caller cannot select arbitrary files', async () => {
  const sources = new LiteratureSources(root, async () => undefined)
  expect(await sources.catalog('library', signal)).toEqual([])
  expect(await sources.catalog('zotero', signal)).toEqual([])
  await expect(sources.catalog('../elsewhere.sqlite', signal)).rejects.toThrow('来源')
  await expect(sources.attachment('../other.pdf', signal)).rejects.toThrow('授权')
  expect(await readdir(root)).toEqual([])
})

it('issues revocable, window-local handles and never reveals the database id, hash, notes or file path', async () => {
  const { sources, path, file } = await library()
  const before = await readFile(path)
  const entries = await sources.catalog('library', signal)
  expect(entries).toEqual([{
    title: 'Plant survey', authors: ['Wang'], tags: ['grass'], year: 2022,
    library: 'Wetlands', pdf: true, id: expect.stringMatching(/^[a-f0-9-]{36}$/),
  }])
  const id = entries[0]!.id
  await expect(sources.attachment(file, signal)).rejects.toThrow('授权')
  await expect(sources.attachment(fingerprint, signal)).rejects.toThrow('授权')
  await expect(new LiteratureSources(root, async () => undefined).attachment(id, signal)).rejects.toThrow('授权')
  expect(Buffer.from(await sources.attachment(id, signal))).toEqual(bytes)
  await sources.catalog('library', signal)
  await expect(sources.attachment(id, signal)).rejects.toThrow('授权')
  expect(await readFile(path)).toEqual(before)
})

it('refuses changed PDFs, symlinks to a valid original, and redirected vaults', async () => {
  const { sources, file, vault } = await library()
  const id = (await sources.catalog('library', signal))[0]!.id
  await writeFile(file, '%PDF-1.7\nmodified')
  await expect(sources.attachment(id, signal)).rejects.toThrow('馆藏版本')
  const outside = join(root, 'outside.pdf')
  await writeFile(outside, bytes)
  await rm(file)
  await symlink(outside, file)
  await expect(sources.attachment(id, signal)).rejects.toThrow('馆藏版本')
  await rm(file)
  await writeFile(file, bytes)
  await rename(vault, vault + '-other')
  await symlink(vault + '-other', vault, 'dir')
  await expect(sources.attachment(id, signal)).rejects.toThrow('馆藏版本')
})

it('a chosen Zotero database only returns metadata and never queries attachment or note tables', async () => {
  const path = join(root, 'zotero.sqlite')
  const db = new Database(path)
  db.exec(`
    CREATE TABLE items(itemID INTEGER,key TEXT,itemTypeID INTEGER);
    CREATE TABLE itemTypes(itemTypeID INTEGER,typeName TEXT);
    CREATE TABLE fieldsCombined(fieldID INTEGER,fieldName TEXT);
    CREATE TABLE itemData(itemID INTEGER,fieldID INTEGER,valueID INTEGER);
    CREATE TABLE itemDataValues(valueID INTEGER,value TEXT);
    CREATE VIEW itemAttachments AS SELECT * FROM invalid_attachment_table;
    CREATE VIEW itemNotes AS SELECT * FROM invalid_notes_table;
    INSERT INTO items VALUES (1,'hidden-key',1);
    INSERT INTO itemTypes VALUES (1,'journalArticle');
    INSERT INTO fieldsCombined VALUES (1,'title');
    INSERT INTO itemData VALUES (1,1,1);
    INSERT INTO itemDataValues VALUES (1,'Plant survey');
  `)
  db.close()
  const before = await readFile(path)
  const sources = new LiteratureSources(root, async () => path)
  const entries = await sources.catalog('zotero', signal)
  expect(entries).toEqual([{id: expect.any(String), title: 'Plant survey', authors: [], tags: [], library: 'Zotero', pdf: false}])
  await expect(sources.attachment(entries[0]!.id, signal)).rejects.toThrow('授权')
  expect(await readFile(path)).toEqual(before)
})

it('reading a study catalog never occupies the workbench bibliography import slot', async () => {
  const { path } = await library()
  const json = join(root, 'workbench.json')
  await writeFile(json, JSON.stringify([{ title: 'Workspace article' }]))
  const study = importCatalog(path, 'library', signal)
  const workbench = importBibliography(json, false, signal)
  await expect(importCatalog(path, 'library', signal)).rejects.toThrow('已有题录解析')
  await expect(importBibliography(json, false, signal)).rejects.toThrow('已有题录解析')
  const [catalog, papers] = await Promise.all([study, workbench])
  expect(catalog[0]?.title).toBe('Plant survey')
  expect(papers[0]?.title).toBe('Workspace article')
})
