import { expect, it } from "vitest"
import { mkdtempSync, rmSync, writeFileSync, utimesSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { freezeResearchFiles } from "../../src/evaluation/frozen-files.js"
import { researchFingerprint } from "../../src/evaluation/research-tasks.js"

it("retains manifest hashes and detects same-size changes despite identical timestamps", () => {
  const dir = mkdtempSync(join(tmpdir(), "dawn-frozen-"))
  try {
    const src = join(dir, "source.ts"), child = join(dir, "child.js")
    writeFileSync(src, "甲\n")
    writeFileSync(child, "abc")
    const frozen = freezeResearchFiles([src], child)
    expect(frozen.sourceFingerprint).toBe(researchFingerprint([[src, "甲\n"]]))
    expect(frozen.childBuildFingerprint).toBe(researchFingerprint("abc"))
    expect(frozen.sourceUnchanged()).toBe(true)
    const { atime, mtime } = statSync(src)
    writeFileSync(src, "乙\n")
    utimesSync(src, atime, mtime)
    expect(frozen.sourceUnchanged()).toBe(false)
    expect(frozen.childUnchanged()).toBe(true)
    rmSync(child)
    expect(frozen.childUnchanged()).toBe(false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
