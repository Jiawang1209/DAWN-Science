import { fireEvent, render, screen } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { FilesView, type DirEntry } from "../../src/ui/files.js"
import { sortedEntries } from "../../src/ui/file-sort.js"

const entries: DirEntry[] = [
  { name: "step10.csv", kind: "file", modifiedAt: "2026-12-22T09:00:00Z", size: 10 },
  { name: "step2.md", kind: "file", modifiedAt: "2026-12-22T15:00:00+08:00", size: 200 },
  { name: "results", kind: "dir", modifiedAt: "2026-12-20" },
  { name: "other.report.CSV", kind: "file", modifiedAt: "", size: 0 },
  { name: "README", kind: "file", modifiedAt: "" },
]

it("sorts each listing naturally with folders first and missing metadata last, without mutating it", () => {
  const names = (field: Parameters<typeof sortedEntries>[1]["field"], descending = false) =>
    sortedEntries(entries, { field, descending }).map(entry => entry.name)
  expect(names("name")).toEqual(["results", "other.report.CSV", "README", "step2.md", "step10.csv"])
  expect(names("name", true)).toEqual(["results", "step10.csv", "step2.md", "README", "other.report.CSV"])
  expect(names("type")).toEqual(["results", "README", "other.report.CSV", "step10.csv", "step2.md"])
  expect(names("size")).toEqual(["results", "other.report.CSV", "step10.csv", "step2.md", "README"])
  expect(names("size", true)).toEqual(["results", "step2.md", "step10.csv", "other.report.CSV", "README"])
  expect(names("modified", true)).toEqual(["results", "step10.csv", "step2.md", "other.report.CSV", "README"])
  expect(entries[0]?.name).toBe("step10.csv")
})

it("sorts the loaded tree without reading it again and remembers the selection on remount", async () => {
  const load = vi.fn(async (path: string) => ({ path, entries, ignored: 0, omitted: 0 }))
  const tree = <FilesView loadDir={load} selected={undefined} content={undefined} onSelect={vi.fn()} />
  const names = () => [...document.querySelectorAll(".tree-row[data-dock-kind=file] .name")].map(el => el.textContent)
  const menu = () => fireEvent.click(screen.getByRole("button", { name: "文件排序" }))
  const item = (name: string) => screen.getByRole("menuitemradio", { name })
  const view = render(tree)
  await screen.findByText("step2.md")
  menu()
  fireEvent.click(item("修改时间"))
  expect(names()[0]).toBe("step10.csv")
  menu()
  expect(item("降序").getAttribute("aria-checked")).toBe("true")
  fireEvent.click(item("升序"))
  expect(names()[0]).toBe("step2.md")
  expect(load).toHaveBeenCalledTimes(1)
  view.unmount()
  render(tree)
  await screen.findByText("step2.md")
  menu()
  expect(item("修改时间").getAttribute("aria-checked")).toBe("true")
  expect(item("升序").getAttribute("aria-checked")).toBe("true")
  fireEvent.click(item("文件名"))
})
