import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { FilePreview, FilesView, type Listing, type SearchResult } from "../../src/ui/files.js"

const listing = (name: string): Listing => ({
  path: "", entries: [{ name, kind: "file", modifiedAt: "2026-12-20" }], ignored: 0, omitted: 0,
})
const view = { selected: undefined, content: undefined, onSelect: vi.fn() }
const refresh = () => screen.getByRole("button", { name: "刷新当前文件夹和文件内容" })

it("keeps the newest directory listing when a previous read resolves late", async () => {
  let finish!: (value: Listing) => void
  const loadDir = vi.fn<() => Promise<Listing>>()
    .mockImplementationOnce(() => new Promise<Listing>(resolve => { finish = resolve }))
    .mockResolvedValueOnce(listing("current.csv"))
  const panel = render(<FilesView {...view} loadDir={loadDir} 刷新令牌={1} />)
  panel.rerender(<FilesView {...view} loadDir={loadDir} 刷新令牌={2} />)
  await screen.findByText("current.csv")
  expect(refresh().getAttribute("aria-busy")).toBe("false")
  await act(async () => finish(listing("old.csv")))
  expect(screen.queryByText("old.csv")).toBeNull()
  expect(screen.getByText("current.csv")).toBeTruthy()
  expect(loadDir).toHaveBeenCalledTimes(2)
})

it("cancelling a pending file search releases Refresh and restores keyboard focus", async () => {
  const search = vi.fn(() => new Promise<SearchResult>(() => {}))
  render(<FilesView {...view} search={search} loadDir={async () => listing("tree.csv")} />)
  await screen.findByText("tree.csv")
  fireEvent.click(screen.getByRole("button", { name: "搜文件名" }))
  const field = screen.getByRole("textbox", { name: "搜文件名" })
  fireEvent.change(field, { target: { value: "tree" } })
  await waitFor(() => expect(search).toHaveBeenCalledOnce())
  expect(refresh().getAttribute("aria-busy")).toBe("true")
  fireEvent.keyDown(field, { key: "Escape" })
  await screen.findByText("tree.csv")
  expect(refresh().getAttribute("aria-busy")).toBe("false")
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "搜文件名" }))
})

it("navigates directories, opens the contextual actions from a file, and returns to the same row", async () => {
  const loadDir = async (path: string): Promise<Listing> => path ? listing("field.csv") : {
    ...listing(""), entries: [{ kind: "dir", name: "data", modifiedAt: "2026-12-20" }],
  }
  render(<FilesView {...view} loadDir={loadDir} 路径={path => ({ 相对: path, 绝对: "/" + path })} />)
  const directory = await screen.findByRole("button", { name: "data" })
  directory.focus()
  fireEvent.keyDown(directory, { key: "ArrowRight" })
  expect(directory.getAttribute("aria-expanded")).toBe("true")
  const file = await screen.findByRole("button", { name: /^field.csv/ })
  fireEvent.keyDown(directory, { key: "ArrowDown" })
  expect(document.activeElement).toBe(file)
  fireEvent.keyDown(file, { key: "F10", shiftKey: true })
  const menu = screen.getByRole("menu", { name: "文件操作：field.csv" })
  const items = within(menu).getAllByRole("menuitem")
  expect(document.activeElement).toBe(items[0])
  fireEvent.keyDown(items[0]!, { key: "ArrowUp" })
  expect(document.activeElement).toBe(items.at(-1))
  fireEvent.keyDown(items.at(-1)!, { key: "Escape" })
  expect(screen.queryByRole("menu")).toBeNull()
  expect(document.activeElement).toBe(file)
  fireEvent.keyDown(file, { key: "ArrowLeft" })
  expect(document.activeElement).toBe(directory)
  fireEvent.keyDown(directory, { key: "ArrowLeft" })
  expect(directory.getAttribute("aria-expanded")).toBe("false")
})

it("exposes the table scroll region and complete cell values without changing source values", () => {
  const value = "station_".repeat(16)
  render(<FilePreview path="field.csv" content={{
    kind: "table", mediaType: "text/csv", bytes: 180,
    table: {
      delimiter: ",", rowsRead: 2, totalRows: 2,
      columns: [{ name: "station", inferred: "文本", missing: 1 }], rows: [[value], [""]],
    },
  }} />)
  const region = screen.getByRole("region", { name: "field.csv" })
  expect(region.tabIndex).toBe(0)
  expect(within(region).getByRole("columnheader").getAttribute("scope")).toBe("col")
  const cells = within(region).getAllByRole("cell")
  expect(cells.map(cell => cell.textContent)).toEqual([value, ""])
  expect(cells[0]?.title).toBe(value)
})
