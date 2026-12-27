import { Worker } from 'node:worker_threads'
import type { ImportedPaper } from '../literature/bibliography.js'
import type { StudyDataset } from '../protocol/literature-window.js'
import type { CatalogRow } from './literature-catalog.js'

// An existing workbench import keeps its own slot even if the user is
// browsing a large catalog in the study window. Each slot is bounded.
const running = new Set<'study' | 'workbench'>()
/** Parsing runs off the host event loop with a 30 s, 8 MB result limit. */
async function runImport<T>(workerData: {path: string, sqlite: boolean, catalog?: 'library' | 'zotero', studyRoot?: string}, signal: AbortSignal): Promise<T[]> {
  signal.throwIfAborted()
  const slot = workerData.catalog || workerData.studyRoot ? 'study' : 'workbench'
  if (running.has(slot)) throw Error('已有题录解析任务，请稍后重试')
  running.add(slot)
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const worker = new Worker(new URL('../../dist/native/literature-import-worker.mjs', import.meta.url), {
        workerData, resourceLimits: { maxOldGenerationSizeMb: 128 },
      })
      let settled = false
      const finish = (error?: Error, entries?: T[]) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
        void worker.terminate().finally(() => error ? reject(error) : resolve(entries!))
      }
      const cancel = () => finish(Error('题录解析已结束'))
      const timer = setTimeout(() => finish(Error('题录解析超过 30 秒，请分批导入')), 30_000)
      signal.addEventListener('abort', cancel, { once: true })
      worker.once('message', message => finish(message.error ? Error(message.error) : undefined, message.entries))
      worker.once('error', finish)
      worker.once('exit', () => { if (!settled) finish(Error('题录解析进程意外退出')) })
    })
  } finally {
    running.delete(slot)
  }
}

export function importBibliography(path: string, sqlite: boolean, signal: AbortSignal) {
  return runImport<ImportedPaper>({ path, sqlite }, signal)
}

export function importCatalog(path: string, catalog: 'library' | 'zotero', signal: AbortSignal) {
  return runImport<CatalogRow>({ path, sqlite: true, catalog }, signal)
}

export async function inspectStudyDataset(studyRoot: string, path: string, signal: AbortSignal): Promise<StudyDataset> {
  if (!studyRoot) throw Error('请先选择本地项目会话')
  const [sample] = await runImport<StudyDataset>({path, sqlite: false, studyRoot}, signal)
  if (!sample) throw Error('未能识别数据列')
  return sample
}
