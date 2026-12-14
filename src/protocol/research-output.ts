const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
export function numeric(text: string) {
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
  if (
    target === undefined ||
    tolerance === undefined ||
    tolerance < 0 ||
    values.some((v) => v.length > 128) ||
    numeric(String(value)) === undefined
  )
    return
  const [a, b, t] = values.map(decimalParts)
  if (!a || !b || !t) return
  const scale = Math.max(a.scale, b.scale, t.scale)
  const align = (part: NonNullable<typeof a>) => part.coefficient * 10n ** BigInt(scale - part.scale)
  const difference = align(a) - align(b)
  return (difference < 0n ? -difference : difference) <= align(t)
}

// No sampling, coercion of prose or guessing the last printed number.
export function checkText(text: string, language: "R" | "python" | undefined) {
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
  const columns = fields.map((name) => ({
    name,
    missing: 0,
    nonfinite: 0,
    numbers: 0,
    other: 0,
    min: Infinity,
    max: -Infinity,
  }))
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
    for (const [index, raw] of values.entries()) {
      const column = values.length === fields.length ? columns[index] : undefined
      const s = raw.trim()
      if (/^(na|n\/a|null|none)?$/i.test(s)) {
        missing++
        if (column) column.missing++
      } else if (/^[+-]?(inf(inity)?|nan)$/i.test(s) || (decimal.test(s) && !Number.isFinite(Number(s)))) {
        nonfinite++
        if (column) column.nonfinite++
      } else if (column) {
        const n = numeric(s)
        if (n === undefined) column.other++
        else {
          column.numbers++
          column.min = Math.min(column.min, n)
          column.max = Math.max(column.max, n)
        }
      }
    }
  }
  return {
    kind: "table",
    fields,
    columns: malformed
      ? []
      : columns.map(({ name, missing, nonfinite, numbers, other, min, max }) => ({
          name,
          missing,
          nonfinite,
          range: numbers && !other ? [min, max] : undefined,
        })),
    delimiter,
    rows: rows.length,
    missing,
    nonfinite,
    duplicates,
    malformed,
  } as const
}

export function rowDifference(rows: number, expected: string) {
  if (!/^\d+$/.test(expected) || !Number.isSafeInteger(Number(expected))) return
  return rows - Number(expected)
}
