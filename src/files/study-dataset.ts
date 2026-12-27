import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { extname, isAbsolute, relative, sep } from 'node:path'
import type { StudyDataset } from '../protocol/literature-window.js'
import { pdfFileIdentity as fileIdentity } from './pdf-file-source.js'
import { 切一行, 接回引号里的换行, 推断列类型, 认分隔符 } from './table.js'

const maxRows = 2000
const maxColumns = 256
const missing = new Set(['', 'NA', 'N/A', 'NaN', 'null', 'NULL', 'None'])
const invalid = () => {
  throw Error('请选择当前项目内的普通 CSV、TSV 或 XLSX 文件')
}
const unsupported = () => {
  throw Error('请确认首行为唯一列名、数据行对齐，且不超过 256 列')
}

/** Runs in a bounded worker. Only this function sees raw cells. File paths are
 * chosen in a native dialog, with the root looked up from the host session. */
export async function profileStudyDataset(root: string, path: string): Promise<StudyDataset> {
  const dir = await realpath(root)
  const canonical = await realpath(path)
  const rel = relative(dir, canonical)
  const parts = rel.split(sep)
  const ext = extname(path).toLowerCase()
  if (
    !rel ||
    isAbsolute(rel) ||
    parts.some((p) => p.startsWith('.')) ||
    !['.csv', '.tsv', '.xlsx'].includes(ext) ||
    ext !== extname(canonical).toLowerCase()
  )
    invalid()
  const before = await lstat(path)
  if (!before.isFile() || before.nlink !== 1 || !before.size) invalid()
  if (before.size > (ext === '.xlsx' ? 1 : 8) * 1024 * 1024)
    throw Error('数据概览支持 8 MiB 以内的 CSV、TSV 或 1 MiB 以内的 XLSX')
  const file = await open(canonical, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  const bytes = Buffer.alloc(before.size)
  try {
    const identity = fileIdentity(before)
    if (identity !== fileIdentity(await file.stat()) || (await realpath(canonical)) !== canonical) invalid()
    for (let at = 0; at < bytes.length;) {
      const { bytesRead } = await file.read(bytes, at, bytes.length - at, at)
      if (!bytesRead) invalid()
      at += bytesRead
    }
    if (identity !== fileIdentity(await file.stat()) || (await realpath(path)) !== canonical) invalid()
  } finally {
    await file.close()
  }

  let names: string[], rows: string[][], totalRows: number, sheet: string | undefined
  let delimiter: StudyDataset['delimiter']
  if (ext === '.xlsx') {
    const { default: Excel } = await import('exceljs')
    const book = new Excel.Workbook()
    await book.xlsx.load(Uint8Array.from(bytes).buffer)
    const ws = book.worksheets[0]
    if (!ws || ws.state !== 'visible' || ws.rowCount < 2 || ws.columnCount > maxColumns) return unsupported()
    const width = ws.columnCount
    const record = (n: number) =>
      Array.from({ length: width }, (_, i) => {
        const cell = ws.getRow(n).getCell(i + 1)
        if (cell.formula && (n === 1 || cell.result == null)) unsupported()
        return cell.value instanceof Date ? cell.value.toISOString().slice(0, 10) : cell.text
      })
    sheet = ws.name
    delimiter = 'xlsx'
    names = record(1)
    totalRows = ws.rowCount - 1
    rows = Array.from({ length: Math.min(totalRows, maxRows) }, (_, i) => record(i + 2))
  } else {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    if (text.includes('\0') || text.split(/\r\n?|\n/, 200002).length > 200001) unsupported()
    const lines = 接回引号里的换行(text.split(/\r\n?|\n/))
    while (lines.length && !lines.at(-1)) lines.pop()
    const preview = lines.slice(0, maxRows + 1)
    if (preview.some((line) => line.length > 65_536 || (line.match(/"/g)?.length ?? 0) % 2)) unsupported()
    delimiter = 认分隔符(preview)
    names = 切一行(preview[0] ?? '', delimiter)
    if (names.length > maxColumns) unsupported()
    rows = preview.slice(1).map((line) => {
      const row = 切一行(line, delimiter)
      if (row.length !== names.length) unsupported()
      return row
    })
    totalRows = lines.length - 1
  }
  if (
    !rows.length ||
    !names.length ||
    names.some((n) => !n.trim() || n.length > 160 || /[\x00-\x1f\x7f]/.test(n)) ||
    new Set(names.map((n) => n.trim())).size !== names.length
  )
    unsupported()
  const columns = names.map((name, i) => {
    const values = rows.map((row) => row[i] ?? '')
    return { name, inferred: 推断列类型(values), missing: values.filter((v) => missing.has(v.trim())).length }
  })
  return {
    // The confirmed script needs the project-relative name only, including subfolders.
    name: parts.join('/'),
    fingerprint: createHash('sha256').update(bytes).digest('hex'),
    delimiter,
    ...(sheet ? { sheet } : {}),
    columns,
    rowsRead: rows.length,
    totalRows,
  }
}
