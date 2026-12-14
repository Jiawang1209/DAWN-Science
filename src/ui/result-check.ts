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
// Align base-10 coefficients instead of subtracting binary floats. Bound pasted
// input and exponents before constructing any BigInts, including zero times 10^N.
function decimalParts(raw: string) {
  const [mantissa, exp = "0"] = raw.trim().toLowerCase().split("e")
  const scale = (mantissa!.split(".")[1]?.length ?? 0) - Number(exp)
  if (Math.abs(scale) > 512) return
  return { scale, coefficient: BigInt(mantissa!.replace(".", "")) }
}
export function withinTolerance(value: number | string, expected: string, absolute: string) {
  const target = numeric(expected),
    tolerance = numeric(absolute)
  const values = [String(value), expected, absolute]
  if (target === undefined || tolerance === undefined || tolerance < 0 ||
      values.some(v => v.length > 128) || numeric(String(value)) === undefined) return
  const [a, b, t] = values.map(decimalParts)
  if (!a || !b || !t) return
  const scale = Math.max(a.scale, b.scale, t.scale)
  const align = (part: NonNullable<typeof a>) => part.coefficient * 10n ** BigInt(scale - part.scale)
  const difference = align(a) - align(b)
  return (difference < 0n ? -difference : difference) <= align(t)
}

// No sampling, coercion of prose or guessing the last printed number.
export function checkText(text: string, language: Cell["language"]) {
  if (!text || text.length > 512000) return { kind: "unavailable" } as const
  const trimmed = text.trim()
  const scalar = language === "R" ? trimmed.replace(/^\[1\]\s+/, "") : trimmed
  if (language === "R" && scalar === "NA") return { kind: "missing" } as const
  const value = numeric(scalar)
  if (value !== undefined) return { kind: "number", value } as const
  if (/^[+-]?(inf(inity)?|nan)$/i.test(scalar)) return { kind: "nonfinite" } as const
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
    text.split(/[,\t\r\n]/).some(field =>
      /(?:^|;)\s*[=+@-]/.test(field) && numeric(field) === undefined)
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
