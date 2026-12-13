import type { Cell } from "../protocol/notebook-cells.js"

export function outputText(item: Cell["outputs"][number]) {
  const o = item.output
  if (o.kind === "stream") return o.stream === "stdout" ? o.text : undefined
  if (o.kind !== "error" && !o.tooLarge && o.mediaType === "text/plain") return o.data
}

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
function numeric(text: string) {
  const s = text.trim()
  if (!decimal.test(s)) return
  const n = Number(s)
  if (
    !Number.isFinite(n) ||
    Math.abs(n) > Number.MAX_SAFE_INTEGER ||
    (n === 0 && /[1-9]/.test(s.split(/[eE]/)[0]!))
  )
    return
  return n
}
export function withinTolerance(value: number, expected: string, absolute: string) {
  const target = numeric(expected),
    tolerance = numeric(absolute)
  if (target === undefined || tolerance === undefined || tolerance < 0 || !Number.isFinite(value)) return
  return Math.abs(value - target) <= tolerance
}

// No sampling, coercion of prose or guessing the last printed number.
export function checkText(text: string, language: Cell["language"]) {
  if (!text || text.length > 512000) return { kind: "unavailable" } as const
  const trimmed = text.trim()
  const value = numeric(language === "R" ? trimmed.replace(/^\[1\]\s+/, "") : trimmed)
  if (value !== undefined) return { kind: "number", value } as const
  if (/^[+-]?(inf(inity)?|nan)$/i.test(trimmed)) return { kind: "nonfinite" } as const
  if (text.includes('"') || text.includes("\0")) return { kind: "unknown" } as const
  const rows = text.replace(/\r?\n$/, "").split(/\r?\n/)
  if (rows.length > 10001) return { kind: "unavailable" } as const
  const header = rows.shift()!
  const delimiter = header.includes("\t") ? "\t" : ","
  const fields = header.split(delimiter).map((x) => x.trim())
  if (
    !rows.length ||
    fields.length < 2 ||
    fields.length > 256 ||
    fields.some((f) => !f) ||
    new Set(fields).size !== fields.length
  )
    return { kind: "unknown" } as const
  const seen = new Set<string>()
  let missing = 0,
    nonfinite = 0,
    duplicates = 0,
    malformed = 0
  for (const row of rows) {
    if (seen.has(row)) duplicates++
    seen.add(row)
    const values = row.split(delimiter)
    if (values.length !== fields.length) malformed++
    for (const raw of values) {
      const s = raw.trim()
      if (/^(na|n\/a|null|none)?$/i.test(s)) missing++
      else if (/^[+-]?(inf(inity)?|nan)$/i.test(s) || (decimal.test(s) && !Number.isFinite(Number(s))))
        nonfinite++
    }
  }
  return {
    kind: "table",
    fields,
    delimiter,
    rows: rows.length,
    missing,
    nonfinite,
    duplicates,
    malformed,
  } as const
}

// A formula-like field must not turn into a spreadsheet action on open.
export function outputExtension(text: string) {
  const table = checkText(text, undefined)
  if (
    table.kind !== "table" ||
    table.malformed ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text) ||
    /(?:^|[,;\t\r\n])\s*[=+@-]/.test(text)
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
