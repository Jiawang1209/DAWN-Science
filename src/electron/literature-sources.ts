import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { importCatalog } from '../files/literature-import.js'
import { pdfFileIdentity } from '../files/pdf-file-source.js'
import type { LiteratureCatalogEntry } from '../protocol/literature-window.js'

const maxPdf = 100 * 1024 * 1024

/** A capability table belongs to one study window and one recent catalog.
 * Only the host may choose a database. No renderer-supplied filesystem path. */
export class LiteratureSources {
  private grants = new Map<string, string>()
  private expires = 0
  private busy = false

  constructor(
    private root: string,
    private chooseZotero: () => Promise<string | undefined>,
  ) {}

  async catalog(source: unknown, signal: AbortSignal): Promise<LiteratureCatalogEntry[]> {
    if (source !== 'library' && source !== 'zotero') throw Error('未知题录来源')
    if (this.busy) throw Error('正在读取文献，请稍后再试')
    this.busy = true
    try {
      signal.throwIfAborted()
      this.grants.clear()
      const path = source === 'library' ? join(this.root, 'pdf-research.sqlite') : await this.chooseZotero()
      if (!path) return []
      const info = await lstat(path).catch(() => undefined)
      if (source === 'library' && !info) return []
      if (!info?.isFile() || extname(path).toLowerCase() !== '.sqlite') throw Error('请选择 SQLite 数据库文件')
      if (source === 'zotero' && info.size > 1024 ** 3) throw Error('Zotero 数据库超过 1 GiB，请导出较小的集合')
      const rows = await importCatalog(path, source, signal).catch((error) => {
        // SQLite and schema errors can include the underlying private path.
        if (/5000 条|8 MB|30 秒|已有题录解析/.test(error.message)) throw error
        throw Error(source === 'library' ? '无法读取高级文献库' : '无法读取 Zotero 题录，请检查数据库文件')
      })
      signal.throwIfAborted()
      this.expires = Date.now() + 30 * 60_000
      return rows.map(({ fingerprint, ...metadata }) => {
        const id = randomUUID()
        if (source === 'library' && fingerprint && /^[a-f0-9]{64}$/.test(fingerprint)) this.grants.set(id, fingerprint)
        return { ...metadata, id, pdf: this.grants.has(id) }
      })
    } finally {
      this.busy = false
    }
  }

  async attachment(id: unknown, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    const fingerprint = typeof id === 'string' && this.grants.get(id)
    if (!fingerprint || Date.now() >= this.expires) throw Error('附件授权不可用，请重新读取 DAWN 馆藏')
    if (this.busy) throw Error('正在读取文献，请稍后再试')
    this.busy = true
    try {
      signal.throwIfAborted()
      const vault = join(await realpath(this.root), 'pdf-library-files')
      const path = join(vault, fingerprint + '.pdf')
      const info = await lstat(path)
      if (
        !info.isFile() ||
        info.nlink !== 1 ||
        info.size > maxPdf ||
        info.size < 5 ||
        (await realpath(path)) !== path ||
        !(await lstat(vault)).isDirectory()
      )
        throw Error()
      const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
      try {
        const identity = pdfFileIdentity(info)
        if (identity !== pdfFileIdentity(await file.stat())) throw Error()
        const bytes = new Uint8Array(info.size)
        const hash = createHash('sha256')
        for (let at = 0; at < info.size; ) {
          signal.throwIfAborted()
          const { bytesRead } = await file.read(bytes, at, Math.min(256 * 1024, info.size - at), at)
          if (!bytesRead) throw Error()
          hash.update(bytes.subarray(at, at + bytesRead))
          at += bytesRead
        }
        if (
          hash.digest('hex') !== fingerprint ||
          Buffer.from(bytes.buffer, 0, 5).toString('ascii') !== '%PDF-' ||
          identity !== pdfFileIdentity(await file.stat()) ||
          (await realpath(path)) !== path
        )
          throw Error()
        signal.throwIfAborted()
        return bytes
      } finally {
        await file.close()
      }
    } catch {
      throw Error('附件不可用、超过 100 MiB 或与馆藏版本不符，请重新检查 PDF')
    } finally {
      this.busy = false
    }
  }
}
