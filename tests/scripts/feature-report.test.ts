import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"

it("keeps retry history separate from skipped cases, escapes titles and omits logs", () => {
  const dir = mkdtempSync(join(tmpdir(), "dawn-report-"))
  try {
    const file = (path: string, data: unknown) => {
      const dest = join(dir, path)
      writeFileSync(dest, JSON.stringify(data))
      return dest
    }
    const desktop = (status: string) => ({ suites: [{ specs: [{
      file: "pdf-reading.spec.ts", title: "</script><img>",
      tests: [{ results: [{ status, duration: 15, stdout: ["PRIVATE_LOG"] }] }],
    }] }] })
    const unit = { testResults: [{ name: "/private/example/tests/ui/reader.test.ts", assertionResults: [
      { fullName: "read", status: "pending" }, { fullName: "read", status: "passed" },
    ] }] }
    const html = execFileSync(process.execPath, ["scripts/feature-report.mjs",
      file("unit.json", unit), file("first.json", desktop("failed")), file("retry.json", desktop("passed")), file("other-env.json", desktop("skipped"))],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    expect(html).not.toMatch(/PRIVATE_LOG|<\/script><img>|private\/example/)
    expect(html.match(/reader\.test\.ts/g)).toHaveLength(2)
    expect(html).toContain('"status":"未执行"')
    expect(html).toContain('"status":"复测通过"')
    expect(html).toContain('"status":"failed"')
    expect(html.match(/pdf-reading\.spec\.ts/g)).toHaveLength(1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
