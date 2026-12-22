import { useState } from "react"
import type { DirEntry } from "./files.js"
import { FileToolMenu } from "./file-tool-menu.js"
import { t } from "./i18n/index.js"
import { 勾图标 } from "./icons.js"
import { Button } from "./primitives.js"

const fields = ["name", "modified", "size", "type"] as const
type Field = (typeof fields)[number]
export type FileSort = { field: Field; descending: boolean }
const preference = "dawn.global.file-tree-sort"
const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

function extension(name: string) {
  const dot = name.lastIndexOf(".")
  return dot > 0 ? name.slice(dot + 1) : ""
}

export function sortedEntries(entries: readonly DirEntry[], { field, descending }: FileSort) {
  const direction = descending ? -1 : 1
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1
    const byName = names.compare(a.name, b.name)
    if (field === "name") return direction * byName
    if (field === "type") {
      if (a.kind === "dir") return byName
      return direction * names.compare(extension(a.name), extension(b.name)) || byName
    }
    const left = field === "size" ? a.size : Date.parse(a.modifiedAt)
    const right = field === "size" ? b.size : Date.parse(b.modifiedAt)
    // Directories have no byte size. Remote files may lack metadata too.
    if (left == null || !Number.isFinite(left)) return Number.isFinite(right) ? 1 : byName
    if (right == null || !Number.isFinite(right)) return -1
    return direction * (left - right) || byName
  })
}

export function useFileSort() {
  const [sort, setSort] = useState<FileSort>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(preference) ?? "null")
      if (fields.includes(saved?.field) && typeof saved.descending === "boolean") return saved
    } catch { /* Use the default if storage is unavailable. */ }
    return { field: "name", descending: false }
  })
  const update = (next: FileSort) => {
    setSort(next)
    try {
      localStorage.setItem(preference, JSON.stringify(next))
    } catch { /* Session only. */ }
  }
  return [sort, update] as const
}

export function FileSortMenu({ sort, onChange }: { sort: FileSort; onChange: (sort: FileSort) => void }) {
  const labels = { name: t("文件名"), modified: t("修改时间"), size: t("大小"), type: t("文件类型") }
  const icon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 4v16m-4-4 4 4 4-4M11 5h11M11 10h8M13 15h3" />
    </svg>
  )
  return (
    <FileToolMenu label={t("文件排序")} menuLabel={t("文件排序")} icon={icon}>
      {(close) => {
        const option = (label: string, checked: boolean, next: FileSort) => (
          <Button
            key={label}
            variant="ghost"
            size="menu-row"
            role="menuitemradio"
            aria-checked={checked}
            onClick={() => {
              if (!checked) onChange(next)
              close()
            }}
          >
            {label}
            {checked && <勾图标 />}
          </Button>
        )
        return (
          <>
            <div role="group">
              {fields.map((field) =>
                option(labels[field], sort.field === field, {
                  field,
                  descending: field === "modified" || field === "size",
                }),
              )}
            </div>
            <div role="separator" />
            <div role="group">
              {option(t("升序"), !sort.descending, { ...sort, descending: false })}
              {option(t("降序"), sort.descending, { ...sort, descending: true })}
            </div>
          </>
        )
      }}
    </FileToolMenu>
  )
}
