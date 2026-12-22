import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"

it("发行版与锁文件记录的版本一致", () => {
  const { version } = JSON.parse(readFileSync("package.json", "utf8"))
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"))
  expect([lock.version, lock.packages[""].version]).toEqual([version, version])
})

it("在独立仓库中验证版本提交和标签包含两个清单，保留依赖版本", () => {
  const cwd = mkdtempSync(join(tmpdir(), "dawn-release-test-"))
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: cwd, GIT_CONFIG_GLOBAL: join(cwd, "empty.gitconfig"), GIT_CONFIG_NOSYSTEM: "1" }
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim()
  try {
    mkdirSync(join(cwd, "scripts"))
    copyFileSync("scripts/release-tag.mjs", join(cwd, "scripts/release-tag.mjs"))
    const manifest = { name: "fixture", version: "0.0.1" }
    const lock = { ...manifest, lockfileVersion: 3, packages: { "": manifest, "node_modules/example": { version: "0.0.1" } } }
    writeFileSync(join(cwd, "package.json"), JSON.stringify(manifest, null, 2) + "\n")
    writeFileSync(join(cwd, "package-lock.json"), JSON.stringify(lock, null, 2) + "\n")
    git("init", "-q")
    git("config", "user.name", "Test")
    git("config", "user.email", "test@example.invalid")
    git("add", ".")
    git("commit", "-qm", "fixture")
    const version = "0.0.2"
    execFileSync(process.execPath, ["scripts/release-tag.mjs", version], { cwd, env })
    expect(JSON.parse(git("show", "v0.0.2:package.json"))).toEqual({ ...manifest, version })
    expect(JSON.parse(git("show", "v0.0.2:package-lock.json"))).toEqual({
      ...lock, version, packages: { ...lock.packages, "": { ...manifest, version } },
    })
    expect(git("status", "--porcelain")).toBe("")
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
