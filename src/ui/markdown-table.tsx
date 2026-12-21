import { useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { extractTableDataFromElement, tableDataToCSV, tableDataToTSV } from "streamdown"
import { numeric } from "../protocol/research-output.js"
import { t } from "./i18n/index.js"
import { 下载图标, 关闭图标, 勾图标, 复制图标, 放大预览图标 } from "./icons.js"
import { Button } from "./primitives.js"
import { downloadResult } from "./result-check.js"

// Keep formula-like model output literal in spreadsheets, including header cells.
function spreadsheetCell(value: string) {
  return /^[=+@-]/.test(value) && numeric(value) === undefined ? "'" + value : value
}

function spreadsheetData(table: HTMLTableElement) {
  const { headers, rows } = extractTableDataFromElement(table)
  return { headers: headers.map(spreadsheetCell), rows: rows.map((row) => row.map(spreadsheetCell)) }
}

async function copyTable(table: HTMLTableElement) {
  const data = spreadsheetData(table)
  const text = tableDataToTSV(data)
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    await navigator.clipboard.writeText(text)
    return
  }
  // Give spreadsheets real cells, without links, images or controls from the rendered Markdown.
  const html = document.createElement("table")
  for (const values of [data.headers, ...data.rows]) {
    const row = html.insertRow()
    for (const value of values) row.insertCell().textContent = value
  }
  await navigator.clipboard.write([
    new ClipboardItem({
      "text/plain": new Blob([text], { type: "text/plain" }),
      "text/html": new Blob([html.outerHTML], { type: "text/html" }),
    }),
  ])
}

function TableView({
  children,
  fullscreen,
  toggle,
}: {
  children: ReactNode
  fullscreen: boolean
  toggle: () => void
}) {
  const table = useRef<HTMLTableElement>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState("")
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async () => {
    if (!table.current) return
    setError("")
    try {
      await copyTable(table.current)
      clearTimeout(timer.current)
      setCopied(true)
      timer.current = setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
      setError(t("复制失败，请下载 CSV"))
    }
  }
  const download = () => {
    if (!table.current) return
    setError("")
    try {
      const csv = tableDataToCSV(spreadsheetData(table.current), ",")
      downloadResult(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }), "table.csv")
    } catch {
      setError(t("无法下载表格"))
    }
  }
  const viewLabel = fullscreen ? t("退出全屏") : t("全屏查看表格")
  return (
    <div data-streamdown="table-wrapper">
      <div className="markdown-table-tools">
        {error && (
          <span className="hint" role="alert">
            {error}
          </span>
        )}
        <div className="markdown-table-group">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("复制表格")}
            data-tooltip={copied ? t("已复制") : t("复制表格")}
            onClick={copy}
          >
            {copied ? <勾图标 /> : <复制图标 />}
            {copied && (
              <span className="sr-only" role="status">
                {t("已复制")}
              </span>
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("导出 CSV")}
            data-tooltip={t("导出 CSV")}
            onClick={download}
          >
            <下载图标 />
          </Button>
          <span className="markdown-table-divider" aria-hidden="true" />
          <Button variant="ghost" size="icon" aria-label={viewLabel} data-tooltip={viewLabel} onClick={toggle}>
            {fullscreen ? <关闭图标 /> : <放大预览图标 />}
          </Button>
        </div>
      </div>
      <div>
        <table ref={table} data-streamdown="table">
          {children}
        </table>
      </div>
    </div>
  )
}

export function MarkdownTable({ children }: { children?: ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (expanded) dialog.current?.showModal()
  }, [expanded])
  return (
    <>
      <TableView fullscreen={false} toggle={() => setExpanded(true)}>
        {children}
      </TableView>
      {expanded &&
        createPortal(
          <dialog
            ref={dialog}
            data-streamdown="table-fullscreen"
            aria-label={t("全屏查看表格")}
            onClose={() => setExpanded(false)}
          >
            <TableView fullscreen toggle={() => dialog.current?.close()}>
              {children}
            </TableView>
          </dialog>,
          document.body,
        )}
    </>
  )
}
