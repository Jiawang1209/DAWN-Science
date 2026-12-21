import { useEffect, useState, type ReactNode } from "react"
import type { DisplayedArtifact } from "./artifact-list.js"
import type { FigureMenuProps } from "./figure-menu.js"
import { 文件类按名字 } from "./file-kind.js"
import { absoluteFilePath, normalizeFilePath, parentFilePath } from "./file-navigation.js"
import { bytes, 类型图标 } from "./files.js"
import { 年月日时分 } from "./format.js"
import { t, tf } from "./i18n/index.js"
import { Button } from "./primitives.js"
import type { ResultFileActions } from "./result-file-menu.js"
import { resultRelative } from "./result-locations.js"
import { resultCategory } from "./result-model.js"
import { ResultThumbnail, type LoadThumb } from "./result-previews.js"
import type { BrowserDirectory } from "./state/file-navigation.js"

type Column = "name" | "format" | "size" | "modified"
type Layout = { format: string; sort: Column; descending: boolean }
export const defaultFileLayout: Layout = { format: "", sort: "name", descending: false }
type Metadata = Map<string, BrowserDirectory["entries"][number]>

// Read only the parent directories of known results. Directory listings must never
// add unrelated project files to the session or trigger reads of file contents.
export function useResultMetadata(
  files: DisplayedArtifact[],
  root: string | undefined,
  directory: ResultFileActions["directory"],
  refresh: number,
) {
  const [metadata, setMetadata] = useState<Metadata>()
  useEffect(() => {
    setMetadata(undefined)
    if (!directory || !root) return
    const groups = new Map<string, string[]>()
    for (const file of files) {
      if (file.exists === false || !resultRelative(root, file.path)) continue
      const parent = parentFilePath(absoluteFilePath(file.path, root))
      if (!parent) continue
      if (!groups.has(parent)) groups.set(parent, [])
      groups.get(parent)!.push(file.path)
    }
    let active = true
    const pending = groups.entries()
    const result: Metadata = new Map()
    const worker = async () => {
      for (const [parent, paths] of pending) {
        if (!active) return
        try {
          const listing = await directory(parent)
          if (!active) return
          const entries = new Map(listing.entries.map((entry) => [entry.name, entry]))
          for (const path of paths) {
            const entry = entries.get(basename(path, root))
            if (entry?.kind === "file") result.set(path, entry)
          }
        } catch {
          // A missing or offline directory leaves its size and timestamp unknown.
        }
      }
    }
    void Promise.all(Array.from({ length: Math.min(3, groups.size) }, worker)).then(() => {
      if (active) setMetadata(result)
    })
    return () => {
      active = false
    }
  }, [files, root, directory, refresh])
  return directory && root ? metadata : undefined
}

// A literal backslash can be part of a local macOS or remote POSIX file name.
function basename(path: string, root: string | undefined) {
  return (root ? absoluteFilePath(path, root) : normalizeFilePath(path)).split("/").at(-1)!
}
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })
function DocumentIcon({ file, format }: { file: DisplayedArtifact; format: string }) {
  return (
    <span aria-hidden="true" className="result-page-icon" data-kind={resultCategory(file)}>
      <svg viewBox="0 0 48 56" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
        <path d="M6 6Q6 2 10 2H30L42 14V50Q42 54 38 54H10Q6 54 6 50Z" fill="currentColor" fillOpacity=".06" />
        <path d="M30 2V12Q30 14 32 14H42M13 20H35M13 26H30" />
      </svg>
      <span data-long={format.length > 4}>{format}</span>
    </span>
  )
}

export function ResultFiles({
  files,
  root,
  view,
  layout,
  change,
  metadata,
  loadThumb,
  refresh,
  open,
  menuProps,
  more,
}: {
  files: DisplayedArtifact[]
  root: string | undefined
  view: "icons" | "details"
  layout: Layout
  change: (layout: Layout) => void
  metadata: Metadata | undefined
  loadThumb: LoadThumb | undefined
  refresh: number
  open: (path: string) => void
  menuProps: (file: DisplayedArtifact) => FigureMenuProps
  more: (file: DisplayedArtifact) => ReactNode
}) {
  const icons = view === "icons"
  const columns = { name: t("名称"), format: t("格式"), size: t("大小"), modified: t("修改时间") }
  const names = new Set<string>()
  const duplicates = new Set<string>()
  const rows = files.map((file) => {
    const name = basename(file.path, root)
    if (names.has(name)) duplicates.add(name)
    names.add(name)
    const format = (name.match(/.+\.([^.]+)$/)?.[1] ?? file.kind).toUpperCase()
    const stat = metadata?.get(file.path)
    return { file, name, format, size: stat?.size, modified: stat?.modifiedAt }
  })
  const formats = [...new Set(rows.map((row) => row.format))].sort(collator.compare)
  const filter = formats.includes(layout.format) ? layout.format : ""
  const sort = icons ? "name" : layout.sort
  const direction = !icons && layout.descending ? -1 : 1
  const visible = rows
    .filter((row) => !filter || row.format === filter)
    .sort((a, b) => {
      const x = a[sort],
        y = b[sort]
      if (x === undefined && y !== undefined) return 1
      if (y === undefined && x !== undefined) return -1
      const order =
        sort === "modified" && x && y
          ? Date.parse(String(x)) - Date.parse(String(y))
          : typeof x === "number" && typeof y === "number"
            ? x - y
            : collator.compare(String(x), String(y))
      return direction * order || collator.compare(a.name, b.name) || collator.compare(a.file.path, b.file.path)
    })
  return (
    <div className="result-files" data-view={view}>
      <div className="result-files-tools">
        <span>{filter ? tf("{0}/{1} 个文件", visible.length, files.length) : tf("{0} 个文件", files.length)}</span>
        {formats.length > 1 && (
          <select
            className="control"
            aria-label={t("格式")}
            value={filter}
            onChange={(event) => change({ ...layout, format: event.target.value })}
          >
            <option value="">{t("所有格式")}</option>
            {formats.map((format) => (
              <option key={format}>{format}</option>
            ))}
          </select>
        )}
      </div>
      {!icons && (
        <div className="result-files-columns">
          {(Object.keys(columns) as Column[]).map((column) => (
            <Button
              key={column}
              size="inline"
              variant="ghost"
              aria-pressed={sort === column}
              onClick={() =>
                change({
                  ...layout,
                  sort: column,
                  descending: sort === column ? !layout.descending : column === "modified" || column === "size",
                })
              }
            >
              {columns[column]}
              {sort === column && <span>{layout.descending ? "↓" : "↑"}</span>}
            </Button>
          ))}
        </div>
      )}
      <ul>
        {visible.map(({ file, name, format, size, modified }) => {
          const folder = file.path.slice(0, -name.length)
          const source = "routeId" in file ? t("路线登记") : "target" in file ? t("任务验收") : undefined
          return (
            <li key={file.path}>
              <Button
                variant="ghost"
                size="inline"
                className="result-files-open"
                {...menuProps(file)}
                aria-label={file.path}
                data-tooltip={file.path}
                disabled={file.exists === false}
                onClick={() => open(file.path)}
              >
                {icons &&
                  (file.kind === "image" && loadThumb && file.exists !== false ? (
                    <ResultThumbnail path={file.path} load={loadThumb} refresh={refresh} />
                  ) : (
                    <DocumentIcon file={file} format={format} />
                  ))}
                <span className="result-files-label">
                  {!icons && (
                    <span className="result-file-icon">
                      <类型图标 类={文件类按名字(name, "file")} />
                    </span>
                  )}
                  <span>
                    <span className="result-files-name">{name}</span>
                    {folder && (!icons || duplicates.has(name)) && <span className="result-folder">{folder}</span>}
                    {source && <span className="artifact-source">{source}</span>}
                    {file.exists === false && <span className="caveat">{t("已不存在")}</span>}
                  </span>
                </span>
                {!icons && (
                  <>
                    <span data-tooltip={format}>{format}</span>
                    <span>{size === undefined ? "—" : bytes(size)}</span>
                    <span>{modified ? 年月日时分(modified) : "—"}</span>
                  </>
                )}
              </Button>
              {more(file)}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
