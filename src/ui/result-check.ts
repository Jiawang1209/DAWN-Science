import type { Cell } from "../protocol/notebook-cells.js"

export function outputText(item: Cell["outputs"][number]) {
  const o = item.output
  if (o.kind === "stream") return o.stream === "stdout" ? o.text : undefined
  if (o.kind !== "error" && !o.tooLarge && o.mediaType === "text/plain") return o.data
}

import { checkText, numeric } from "../protocol/research-output.js"
export { checkText, withinTolerance, rowDifference } from "../protocol/research-output.js"

export function incompleteOutput(item: Cell["outputs"][number]) {
  const o = item.output
  return "truncated" in o && !!o.truncated
}

// A formula-like field must not turn into a spreadsheet action on open.
export function outputExtension(text: string) {
  const table = checkText(text, undefined)
  if (
    table.kind !== "table" ||
    table.malformed ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text) ||
    text.split(/[,\t\r\n]/).some((field) => /(?:^|;)\s*[=+@-]/.test(field) && numeric(field) === undefined)
  )
    return "txt"
  return table.delimiter === "\t" ? "tsv" : "csv"
}

export function downloadResult(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = name
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
