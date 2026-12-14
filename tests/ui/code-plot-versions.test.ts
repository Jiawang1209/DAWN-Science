import { it, expect } from "vitest"
import type { Cell } from "../../src/protocol/notebook-cells.js"
import { plotAncestors, referenceCheck } from "../../src/ui/plot-versions.js"
function plot(n: number): Cell {
  return {
    n,
    id: String(n),
    predecessorId: String(n - 1),
    who: "you",
    languageKnown: true,
    language: "R",
    status: "ok",
    code: 'plot(x,col="red")',
    outputs: [{ output: { kind: "display", mediaType: "image/png", data: "abcd" } } as never],
  }
}
it("walks successful single-image guarded executions only inside the active conversation", () => {
  const a = plot(1),
    b = plot(2),
    c = plot(3)
  const index = new Map([a, b, c].map((v) => [v.id, v]))
  expect(plotAncestors(c, index)).toEqual([b, a])
  expect(plotAncestors({ ...c }, index)).toEqual([])
  expect(plotAncestors(c, new Map([[c.id, c]]))).toEqual([])
  for (const bad of [
    { status: "error" as const },
    { language: "python" as const },
    { interrupted: true as const },
    { languageKnown: false },
    { n: 3 },
    { outputs: b.outputs.concat(b.outputs) },
  ]) {
    index.set(b.id, { ...b, ...bad })
    expect(plotAncestors(c, index)).toEqual([])
  }
})
it("distinguishes reference consistency from actual data equality", () => {
  const a = plot(1)
  expect(referenceCheck(a, { ...a, code: 'plot(x,col="blue")' })).toContain("未核验")
  expect(referenceCheck(a, { ...a, code: "plot(y)" })).toContain("不同")
  expect(referenceCheck(a, { ...a, code: "plot(log(x))" })).toContain("无法核验")
})
