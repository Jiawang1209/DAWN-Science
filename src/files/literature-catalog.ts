import Database from 'better-sqlite3'
import { z } from 'zod'
import { BibliographySchema } from '../protocol/literature-library.js'
import { readZotero } from '../literature/zotero-import.js'

const metadata = BibliographySchema.pick({
  title: true, authors: true, tags: true, abstract: true, year: true, journal: true, doi: true,
}).strip()
const rowSchema = metadata.extend({
  library: z.string().min(1).max(100),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
})
export type CatalogRow = z.infer<typeof rowSchema>

/** Worker only. No migrations, notes, file paths, editor state or full text.
 * The first source is also the default in the existing DAWN library reader. */
export function readCatalog(path: string, source: 'library' | 'zotero'): CatalogRow[] {
  if (source === 'zotero') return readZotero(path, true).map(paper => ({
    ...metadata.parse(paper), library: paper.collections[0] || 'Zotero',
  }))
  const db = new Database(path, { readonly: true, fileMustExist: true, timeout: 1000 })
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='literature_papers'").get()) return []
    const rows = db.prepare(`
      SELECT l.name AS library, json_extract(p.data, '$.title') AS title,
        json_extract(p.data, '$.authors') AS authors, json_extract(p.data, '$.tags') AS tags,
        json_extract(p.data, '$.year') AS year, json_extract(p.data, '$.doi') AS doi,
        json_extract(p.data, '$.journal') AS journal, json_extract(p.data, '$.abstract') AS abstract,
        json_extract(p.data, '$.sources[0].fingerprint') AS fingerprint
      FROM literature_papers p JOIN literature_libraries l ON l.id = p.library
      ORDER BY p.rowid DESC LIMIT 5001
    `).iterate() as Iterable<Record<string, string | number | null>>
    const entries: CatalogRow[] = []
    let size = 0
    for (const row of rows) {
      size += Buffer.byteLength(JSON.stringify(row))
      if (size > 8_000_000 || entries.length >= 5000) throw Error('题录超过 5000 条或 8 MB，请分批导入')
      const fields = Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null))
      entries.push(rowSchema.parse({
        ...fields, authors: JSON.parse(String(row.authors)), tags: JSON.parse(String(row.tags)),
      }))
    }
    return entries
  } finally {
    db.close()
  }
}
