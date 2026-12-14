import { it, expect } from "vitest"
import { checkText, withinTolerance } from "../../src/ui/result-check.js"
it("accepts exactly one finite scalar and handles the R index", () => {
  expect(checkText("[1] 3\n", "R")).toEqual({ kind: "number", value: 3 })
  for (const s of ["[1] 3", "3 5", "x = 3", "1e-900", "9007199254740993", "1e999", "0x20", "3\n5"])
    expect(checkText(s, "python").kind).not.toBe("number")
  expect(withinTolerance(3, "3.01", "0.02")).toBe(true)
  expect(withinTolerance(999, "3", "0")).toBe(false)
  for (const t of ["-1", "Infinity", "", "NaN"]) expect(withinTolerance(3, "3", t)).toBeUndefined()
})
it("counts markers and malformed rows without silently sampling", () => {
  expect(checkText("id,x\r\na,NA\r\na,NA\r\nb,Inf\r\nc\r\n", "R")).toMatchObject({
    rows: 4,
    missing: 2,
    nonfinite: 1,
    duplicates: 1,
    malformed: 1,
  })
  expect(checkText("a\tb\n1\t\n", "python")).toMatchObject({ missing: 1 })
  expect(checkText('a,b\n"x,y",1', "R").kind).toBe("unknown")
  expect(checkText("a,b\n" + "1,2\n".repeat(1000000), "R").kind).toBe("unavailable")
})

import { outputExtension } from "../../src/ui/result-check.js"
it("exports unambiguous tables and falls back to text for spreadsheet expressions", () => {
  expect(outputExtension("a,b\n1,2")).toBe("csv")
  expect(outputExtension("a\tb\n1\t2")).toBe("tsv")
  expect(outputExtension("a,b\n1, =1+1")).toBe("txt")
  expect(outputExtension("a,b\n1,2,3")).toBe("txt")
})

it("classifies indexed R exceptional scalars without accepting a vector", () => {
  for (const n of ["NaN", "Inf", "-Inf"]) expect(checkText("[1] " + n, "R").kind).toBe("nonfinite")
  expect(checkText("[1] NA", "R").kind).toBe("missing")
  expect(checkText("[1] Inf 2", "R").kind).toBe("unknown")
})
it("compares the exact displayed decimals inclusively at the tolerance boundary", () => {
  expect(withinTolerance(1.1, "1", "0.1")).toBe(true)
  expect(withinTolerance(-1.1, "-1", "1e-1")).toBe(true)
  expect(withinTolerance(1.1000000000000003, "1", "0.1")).toBe(false)
  expect(withinTolerance(1, "1.00000000000000001", "0")).toBe(false)
})
it("retains signed decimals but rejects expressions and ambiguous separators", () => {
  expect(outputExtension("id,temp\nA,-3.2\nB,+2e-3")).toBe("csv")
  expect(outputExtension("id\tx\nA\t-2")).toBe("tsv")
  for (const value of ["-2+4", "+cmd", "-1;=2", "-1;2", "=-2", " -@foo", "-3e999"])
    expect(outputExtension("id,temp\nA," + value)).toBe("txt")
})

import { rowDifference, incompleteOutput } from "../../src/ui/result-check.js"
it("reports quality per column and suppresses ranges on ambiguous rows", () => {
  const r = checkText("site,x,y\na,1,Inf\nb,-3,NA\nc,,0", "R")
  expect(r).toMatchObject({
    columns: [
      { name: "site", range: undefined },
      { name: "x", missing: 1, range: [-3, 1] },
      { name: "y", missing: 1, nonfinite: 1, range: [0, 0] },
    ],
  })
  expect(checkText("site,x\na,1\nb", "R")).toMatchObject({ columns: [], malformed: 1 })
  expect(rowDifference(3, "4")).toBe(-1)
  expect(rowDifference(3, "3")).toBe(0)
  for (const v of ["", "-1", "3.1", "1e2", "9007199254740992"]) expect(rowDifference(3, v)).toBeUndefined()
  expect(
    incompleteOutput({
      output: { kind: "stream", text: "x", truncated: { originalBytes: 50, keptBytes: 1 } },
    } as never),
  ).toBe(true)
})
