import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { Client } from "ssh2"
import { manageDockEntry, type DockDesktop } from "../../src/files/dock-operations.js"
import { RemoteExecutor } from "../../src/remote/ssh.js"
import { startLoopbackSsh } from "../helpers/loopback-ssh.js"

let base: string, root: string, directory: string, source: string
beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "dawn-dock-")))
  root = join(base, "project")
  directory = join(root, "分析结果")
  await mkdir(directory, { recursive: true })
  source = join(root, "sample.csv")
  await writeFile(source, "original")
})
afterEach(() => rm(base, { force: true, recursive: true }))

it("dropping files or folders back into their own directory does not duplicate them", async () => {
  for (const item of [source, directory]) {
    expect(await manageDockEntry(root, { action: "import", source: item, directory: root })).toEqual({ cancelled: true })
  }
  expect((await readdir(root)).sort()).toEqual(["sample.csv", "分析结果"])
})

it("imports, duplicates and moves without replacing a collision", async () => {
  const incoming = join(base, "sample.csv")
  await writeFile(incoming, "outside")
  await manageDockEntry(root, { action: "import", source: incoming, directory: root })
  expect(await readFile(incoming, "utf8")).toBe("outside")
  expect(await readFile(join(root, "sample (2).csv"), "utf8")).toBe("outside")
  await manageDockEntry(root, { action: "copy", source, directory: root })
  expect(await readFile(join(root, "sample (3).csv"), "utf8")).toBe("original")
  await manageDockEntry(root, { action: "copy", source, directory })
  await expect(manageDockEntry(root, { action: "move", source, directory })).rejects.toThrow("同名")
  await expect(manageDockEntry(root, { action: "rename", source, name: "sample (2).csv" })).rejects.toThrow("同名")
  expect(await readFile(source, "utf8")).toBe("original")
})

it("copies nested folders and rejects moves out of scope or into a descendant", async () => {
  const sub = join(directory, "plots")
  await mkdir(sub)
  await writeFile(join(sub, "plot.txt"), "data")
  await manageDockEntry(root, { action: "copy", source: directory, directory: root })
  expect(await readFile(join(root, "分析结果 (2)", "plots", "plot.txt"), "utf8")).toBe("data")
  await expect(manageDockEntry(root, { action: "move", source: directory, directory: sub })).rejects.toThrow(
    "子目录",
  )
  await expect(manageDockEntry(root, { action: "move", source, directory: base })).rejects.toThrow()
  await expect(manageDockEntry(root, { action: "rename", source, name: "../test" })).rejects.toThrow()
  await expect(manageDockEntry(root, { action: "rename", source: root, name: "test" })).rejects.toThrow()
  await manageDockEntry(root, { action: "move", source: sub, directory: root })
  expect(await readFile(join(root, "plots", "plot.txt"), "utf8")).toBe("data")
})

it.skipIf(process.platform === "win32")("refuses symlinks without leaving a partial directory", async () => {
  await writeFile(join(directory, "a.txt"), "a")
  await symlink(base, join(directory, "link"))
  await expect(manageDockEntry(root, { action: "copy", source: directory, directory: root })).rejects.toThrow()
  await expect(
    manageDockEntry(root, { action: "move", source, directory: join(directory, "link") }),
  ).rejects.toThrow()
  expect((await readdir(root)).sort()).toEqual(["sample.csv", "分析结果"])
})

it("preserves originals after a cancelled save, save collision or a native move", async () => {
  const destination = join(base, "copy.csv")
  const desktop: DockDesktop = {
    reveal: vi.fn(),
    openFolder: vi.fn(async () => ""),
    chooseSavePath: vi.fn(async () => undefined),
    dragCopy: async (_, prepare) => {
      await prepare(destination)
      expect(await readFile(destination, "utf8")).toBe("original")
      await rm(destination)
    },
  }
  expect(await manageDockEntry(root, { action: "saveAs", source }, desktop)).toEqual({ cancelled: true })
  await manageDockEntry(root, { action: "dragOut", source }, desktop)
  desktop.chooseSavePath = async () => destination
  await manageDockEntry(root, { action: "saveAs", source }, desktop)
  await expect(manageDockEntry(root, { action: "saveAs", source }, desktop)).rejects.toThrow("同名")
  expect(await readFile(source, "utf8")).toBe("original")
})

it("copies, moves, renames and saves a server file over loopback SFTP", async () => {
  const fixture = await startLoopbackSsh()
  const remote = new RemoteExecutor({ config: fixture, createClient: () => new Client() })
  try {
    await remote.connect()
    const root = fixture.workspace
    const directory = join(root, "folder")
    await mkdir(directory)
    const source = join(root, "remote.csv")
    const data = "中文数据".repeat(9000)
    await writeFile(source, data)
    await manageDockEntry(root, { action: "copy", source, directory }, undefined, remote)
    expect(await readFile(join(directory, "remote.csv"), "utf8")).toBe(data)
    await manageDockEntry(root, { action: "rename", source, name: "changed.csv" }, undefined, remote)
    await manageDockEntry(
      root,
      { action: "move", source: join(root, "changed.csv"), directory },
      undefined,
      remote,
    )
    const changed = join(directory, "changed.csv")
    expect(await readFile(changed, "utf8")).toBe(data)
    const saved = join(base, "download.csv")
    await manageDockEntry(
      root,
      { action: "saveAs", source: changed },
      {
        chooseSavePath: async () => saved,
        openFolder: vi.fn(),
        reveal: vi.fn(),
        dragCopy: vi.fn(),
      },
      remote,
    )
    expect(await readFile(saved, "utf8")).toBe(data)
    expect(fixture.connections).toBe(1)
  } finally {
    remote.close()
    await fixture.close()
  }
})

it("prevents two simultaneous moves from overwriting each other", async () => {
  const second = join(root, "other.csv")
  await writeFile(second, "second")
  const attempts = await Promise.allSettled(
    [source, second].map(path => manageDockEntry(root, { action: "rename", source: path, name: "target.csv" })),
  )
  expect(attempts.filter(result => result.status === "fulfilled")).toHaveLength(1)
  const files = (await readdir(root)).filter(name => name.endsWith(".csv"))
  const contents = await Promise.all(files.map(name => readFile(join(root, name), "utf8")))
  expect(contents.sort()).toEqual(["original", "second"])
})


it.skipIf(process.platform === "win32")("chat exports follow the workspace root alias but never links within it", async () => {
  const alias = join(base, "alias")
  await symlink(root, alias)
  await symlink(source, join(directory, "link.csv"))
  const reveal = vi.fn()
  const desktop: DockDesktop = {
    reveal, openFolder: vi.fn(), chooseSavePath: vi.fn(), dragCopy: vi.fn(),
  }
  await manageDockEntry(alias, { action: "reveal", source: join(alias, "sample.csv") }, desktop)
  expect(reveal).toHaveBeenCalledWith(source)
  await manageDockEntry(alias, { action: "copy", source: join(alias, "sample.csv"), directory })
  expect(await readFile(join(directory, "sample.csv"), "utf8")).toBe("original")
  await expect(manageDockEntry(alias, {
    action: "dragOut", source: join(alias, "分析结果", "link.csv"),
  }, desktop)).rejects.toThrow("包含链接")
  expect(desktop.dragCopy).not.toHaveBeenCalled()
})
