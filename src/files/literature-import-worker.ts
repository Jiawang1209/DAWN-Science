import { workerData, parentPort } from 'node:worker_threads'
import { readFileSync } from 'node:fs'
import { readZotero } from '../literature/zotero-import.js'
import { parseBibliography } from '../literature/bibliography.js'
import { profileStudyDataset } from './study-dataset.js'
import { readCatalog } from './literature-catalog.js'

try {
  const { path, sqlite, catalog, studyRoot } = workerData
  const entries = studyRoot ? [await profileStudyDataset(studyRoot, path)] : catalog ? readCatalog(path, catalog)
    : sqlite ? readZotero(path) : parseBibliography(readFileSync(path, 'utf8'), path)
  if (Buffer.byteLength(JSON.stringify(entries)) > 8_000_000) throw Error('题录解析结果超过 8 MB，请分批导入')
  parentPort!.postMessage({ entries })
} catch (error) {
  parentPort!.postMessage({ error: String(error instanceof Error ? error.message : error) })
}
