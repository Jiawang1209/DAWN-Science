import { renderHook, act, render, screen, fireEvent } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { useResultLocations, resultRelative } from "../../src/ui/result-locations.js"
import { artifactEntries } from "../../src/ui/artifact-list.js"
import { ArtifactsPanel } from "../../src/ui/artifacts.js"
import type { ArtifactList } from "../../src/ui/state/catalog.js"

function result(execution: string): ArtifactList {
  return {
    artifacts: [],
    unknown: [],
    analysisSteps: [
      {
        execution,
        title: "分析",
        summary: "done",
        failed: false,
        attempts: 1,
        tool: "c",
        stale: false,
        script: "/project/src/a.py",
        outputs: ["out/a.png", "out/t.csv"],
        dependencies: [],
      },
    ],
  }
}
it("follows folder moves, deletion and new executions without changing recorded evidence", () => {
  const initial = result("run1")
  const hook = renderHook(({ data }) => useResultLocations("scoped", "/project", data), {
    initialProps: { data: initial },
  })
  act(() => hook.result.current.record("/project/out", "/project/figures"))
  act(() => hook.result.current.record("/project/figures/t.csv"))
  hook.rerender({ data: result("run1") })
  expect(artifactEntries(hook.result.current.catalog)).toMatchObject([
    { path: "figures/a.png" },
    { path: "figures/t.csv", exists: false },
    { path: "/project/src/a.py" },
  ])
  expect(initial.analysisSteps![0]!.outputs).toEqual(["out/a.png", "out/t.csv"])
  hook.rerender({ data: result("run2") })
  expect(hook.result.current.resolve("out/a.png")).toBe("out/a.png")
  expect(artifactEntries(hook.result.current.catalog)[1]?.exists).not.toBe(false)
})

it("restored original paths take precedence when the catalog is refreshed", () => {
  const original: ArtifactList = {
    unknown: [],
    artifacts: [
      { kind: "table", path: "a.csv", bornAt: new Date().toISOString(), bornRunId: "run", exists: true },
    ],
  }
  const hook = renderHook(({ data }) => useResultLocations("local", "/project", data), {
    initialProps: { data: original },
  })
  act(() => hook.result.current.record("/project/a.csv", "/project/b.csv"))
  expect(hook.result.current.resolve("a.csv")).toBe("b.csv")
  hook.rerender({ data: { ...original, artifacts: original.artifacts.map((a) => ({ ...a, exists: false })) } })
  expect(hook.result.current.resolve("a.csv")).toBe("b.csv")
  hook.rerender({ data: { ...original } })
  expect(hook.result.current.resolve("a.csv")).toBe("a.csv")
})

it("limits commands to project files and offers download instead of local OS actions for server outputs", () => {
  for (const path of ["../a", "./b", "/project-other/a", "/project/../b", "/project"])
    expect(resultRelative("/project", path)).toBeUndefined()
  const manage = vi.fn().mockResolvedValue({ cancelled: true })
  const onDownload = vi.fn()
  render(
    <ArtifactsPanel
      data={result("s1")}
      onOpenInFiles={vi.fn()}
      onDownload={onDownload}
      onOpenExternally={vi.fn()}
      readFile={vi.fn()}
      fileActions={{
        scope: "server",
        machine: "server",
        root: "/project",
        remote: true,
        insert: vi.fn(),
        notify: vi.fn(),
        manage,
      }}
    />,
  )
  fireEvent.contextMenu(screen.getByRole("button", { name: "out/t.csv" }))
  expect(screen.queryByRole("menuitem", { name: "打开所在文件夹" })).toBeNull()
  expect(screen.queryByRole("menuitem", { name: "剪切" })).toBeNull()
  expect(screen.getByRole("menuitem", { name: "下载" })).toBeTruthy()
  fireEvent.click(screen.getByRole("menuitem", { name: "另存为…" }))
  expect(manage).toHaveBeenCalledWith({ action: "saveAs", source: "/project/out/t.csv" })
})

it("keeps moved server results linked through disconnect and reconnect", () => {
  const data = result("remote-run")
  const hook = renderHook(({ list }) => useResultLocations("remote-reconnect", "/project", list), {
    initialProps: { list: data },
  })
  act(() => hook.result.current.record("/project/out/a.png", "/project/out/renamed.png"))
  hook.rerender({ list: { artifacts: [], unknown: [], offlineResults: ["out/a.png"] } })
  expect(hook.result.current.catalog?.offlineResults).toEqual(["out/renamed.png"])
  hook.rerender({ list: result("remote-run") })
  expect(hook.result.current.resolve("out/a.png")).toBe("out/renamed.png")
})
