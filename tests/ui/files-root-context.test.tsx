import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { FilesView, type Listing } from "../../src/ui/files.js"

const props = () => ({
  selected: undefined,
  content: undefined,
  loadDir: vi.fn(async (path: string): Promise<Listing> => ({ path, entries: [], ignored: 0, omitted: 0 })),
  onSelect: vi.fn(),
  onOpenExternally: vi.fn(),
})

it("项目栏默认收起长路径，可展开与收起；跳转仍使用相对路径", async () => {
  const p = props(), init = vi.fn()
  render(<FilesView {...p} onInitLayout={init} 路径={path => ({ 相对: path, 绝对: `/Users/test/草地项目/${path}` })} />)
  const context = screen.getByRole("group", { name: "文件根目录" })
  expect(within(context).getByText("草地项目")).toBeTruthy()
  expect(within(context).getByText("项目文件夹")).toBeTruthy()
  const path = within(context).getByText("/Users/test/草地项目/")
  expect(path.hidden).toBe(true)
  const toggle = within(context).getByRole("button", { name: "完整路径" })
  expect(toggle.getAttribute("aria-expanded")).toBe("false")
  expect(toggle.getAttribute("aria-controls")).toBe(path.id)
  fireEvent.click(toggle)
  expect(path.hidden).toBe(false)
  expect(within(context).getByRole("button", { name: "收起路径" }).getAttribute("aria-expanded")).toBe("true")
  expect(screen.getByRole("button", { name: "草地项目" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "更多文件操作" }))
  const folders = screen.getByRole("menuitem", { name: "初始化分析目录" })
  expect(folders.getAttribute("aria-haspopup")).toBe("dialog")
  fireEvent.click(folders)
  expect(init).toHaveBeenCalledOnce()
  await waitFor(() => expect(p.loadDir).toHaveBeenCalledWith(""))
  fireEvent.change(screen.getByRole("textbox", { name: "跳到路径" }), { target: { value: "data" } })
  fireEvent.keyDown(screen.getByRole("textbox", { name: "跳到路径" }), { key: "Enter" })
  await waitFor(() => expect(p.loadDir).toHaveBeenCalledWith("data"))
  expect(within(context).getByText("/Users/test/草地项目/")).toBeTruthy()
  expect(path.hidden).toBe(false)
  fireEvent.click(within(context).getByRole("button", { name: "收起路径" }))
  expect(path.hidden).toBe(true)
})

it("远端根路径不拼接本机路径；项目栏切换路径后收起且不残留旧位置", () => {
  const p = props()
  const view = render(<FilesView {...p} 初始根="/srv/research" 机器="研究服务器" 路径={path => ({ 相对: path, 绝对: path })} />)
  expect(within(screen.getByRole("group", { name: "文件根目录" })).getByText("/srv/research")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "完整路径" }))
  view.rerender(<FilesView {...p} 路径={path => ({ 相对: path, 绝对: `D:\\研究项目\\${path}` })} />)
  const context = screen.getByRole("group", { name: "文件根目录" })
  expect(within(context).getByText("研究项目")).toBeTruthy()
  expect(within(context).getByText("D:\\研究项目\\").hidden).toBe(true)
  expect(within(context).getByRole("button", { name: "完整路径" }).getAttribute("aria-expanded")).toBe("false")
  expect(within(context).queryByText("/srv/research")).toBeNull()
})

it("没有真实根路径时不编造项目位置", () => {
  render(<FilesView {...props()} />)
  expect(screen.queryByRole("button", { name: "复制本机项目文件夹路径" })).toBeNull()
  expect(screen.queryByRole("group", { name: "文件根目录" })).toBeNull()
  expect(screen.getByRole("button", { name: "／" })).toBeTruthy()
})

it("目录位置尚不可用时仍可使用已有初始化入口", () => {
  const init = vi.fn()
  const { container } = render(<FilesView {...props()} onInitLayout={init} />)
  fireEvent.click(screen.getByRole("button", { name: "更多文件操作" }))
  const folders = screen.getByRole("menuitem", { name: "初始化分析目录" })
  expect(folders.getAttribute("aria-haspopup")).toBe("dialog")
  fireEvent.click(folders)
  expect(init).toHaveBeenCalledOnce()
  expect(container.querySelector(".files-root-path")).toBeNull()
})

it("树根提供文件夹下载但不引入删除根目录入口", async () => {
  render(<FilesView {...props()} 初始根="/srv/research" 路径={path => ({ 相对: path, 绝对: path })} onDownloadDirectory={vi.fn()} onDeleteDir={vi.fn()} />)
  fireEvent.click(screen.getByRole("button", { name: "目录操作：/srv/research" }))
  expect(screen.getByRole("menuitem", { name: "下载文件夹" })).toBeTruthy()
  expect(screen.queryByRole("menuitem", { name: "删除" })).toBeNull()
})


it("shows an icon-only refresh with a tooltip, keeps expanded folders and preview, and reports refresh failures", async () => {
  let reject!: (error: Error) => void
  let refreshing = false
  const p = props()
  const loadDir = vi.fn(async (path: string): Promise<Listing> => {
    if (refreshing && path === "folder") return new Promise((_, fail) => { reject = fail })
    return { path, entries: path ? [{ name: "a.txt", kind: "file", modifiedAt: "2026" }] : [{ name: "folder", kind: "dir", modifiedAt: "2026" }], ignored: 0, omitted: 0 }
  })
  render(<FilesView {...p} loadDir={loadDir} selected="folder/a.txt" content={{ kind: "text", text: "preview survives", bytes: 16, mediaType: "text/plain" }} previewOpen />)
  fireEvent.click(await screen.findByRole("button", { name: "folder" }))
  await screen.findByRole("button", { name: /a\.txt/ })
  const refresh = screen.getByRole("button", { name: "刷新当前文件夹和文件内容" })
  expect(refresh.textContent).toBe("")
  expect(refresh.getAttribute("data-tooltip")).toBe("刷新")
  refreshing = true
  fireEvent.click(refresh)
  await waitFor(() => expect(refresh.hasAttribute("disabled")).toBe(true))
  expect(screen.getByText("preview survives")).toBeTruthy()
  reject(new Error("folder denied"))
  expect((await screen.findByRole("alert")).textContent).toContain("folder denied")
  await waitFor(() => expect(refresh.hasAttribute("disabled")).toBe(false))
  refreshing = false
  fireEvent.click(refresh)
  await screen.findByRole("button", { name: /a\.txt/ })
  expect(screen.getByText("preview survives")).toBeTruthy()
})


it("刷新等到预览也读完，关闭预览后只刷新目录", async () => {
  const p = props()
  let finish!: () => void
  const read = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
  const view = render(<FilesView {...p} selected="/project/demo.R" onRefreshPreview={read} />)
  const refresh = screen.getByRole("button", {name:"刷新当前文件夹和文件内容"})
  await waitFor(() => expect(refresh.hasAttribute("disabled")).toBe(false))
  fireEvent.click(refresh)
  expect(read).toHaveBeenCalledWith("/project/demo.R")
  await waitFor(() => expect(p.loadDir).toHaveBeenCalledTimes(2))
  expect(refresh.getAttribute("aria-busy")).toBe("true")
  finish()
  await waitFor(() => expect(refresh.hasAttribute("disabled")).toBe(false))
  view.rerender(<FilesView {...p} selected="/project/demo.R" onRefreshPreview={read} previewOpen={false} />)
  fireEvent.click(refresh)
  await waitFor(() => expect(p.loadDir).toHaveBeenCalledTimes(3))
  expect(read).toHaveBeenCalledOnce()
  expect(p.onSelect).not.toHaveBeenCalled()
})

it("keeps expanded descendants mounted when the current root refresh fails", async () => {
  let failRoot = false
  const p = props()
  const loadDir = vi.fn(async (path: string): Promise<Listing> => {
    if (failRoot && !path) throw new Error("root unavailable")
    return { path, entries: path ? [{ name: "a.txt", kind: "file", modifiedAt: "2026" }] : [{ name: "folder", kind: "dir", modifiedAt: "2026" }], ignored: 0, omitted: 0 }
  })
  render(<FilesView {...p} loadDir={loadDir} />)
  fireEvent.click(await screen.findByRole("button", { name: "folder" }))
  const leaf = await screen.findByRole("button", { name: /a\.txt/ })
  failRoot = true
  fireEvent.click(screen.getByRole("button", { name: "刷新当前文件夹和文件内容" }))
  expect((await screen.findByRole("alert")).textContent).toContain("root unavailable")
  expect(screen.getByRole("button", { name: /a\.txt/ })).toBe(leaf)
  failRoot = false
  fireEvent.click(screen.getByRole("button", { name: "刷新当前文件夹和文件内容" }))
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
  expect(screen.getByRole("button", { name: /a\.txt/ })).toBe(leaf)
})

it("服务器图标仅显示复制的地址，切换或缺失连接时不沿用旧地址", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } })
  try {
    const base = { ...props(), 机器: "研究服务器", onUpload: vi.fn() }
    const view = render(<FilesView {...base} serverAddress="research@192.0.2.8" />)
    const icon = () => screen.getByRole("button", { name: "复制服务器地址（研究服务器）" })
    expect(icon().getAttribute("data-tooltip")).toBe("research@192.0.2.8")
    fireEvent.click(icon())
    await screen.findByText("已复制")
    expect(writeText).toHaveBeenCalledWith("research@192.0.2.8")
    expect(icon().getAttribute("data-tooltip")).toBe("research@192.0.2.8")
    view.rerender(<FilesView {...base} serverAddress="guest@192.0.2.8" />)
    expect(icon().getAttribute("data-tooltip")).toBe("guest@192.0.2.8")
    expect(screen.queryByText("已复制")).toBeNull()
    view.rerender(<FilesView {...base} serverAddress="research@2001:db8::7" />)
    expect(icon().getAttribute("data-tooltip")).toBe("research@2001:db8::7")
    writeText.mockRejectedValueOnce(new Error("denied"))
    fireEvent.click(icon())
    expect(await screen.findByText(/复制不了.*denied/)).toBeTruthy()
    expect(writeText).toHaveBeenLastCalledWith("research@2001:db8::7")
    view.rerender(<FilesView {...base} 初始根="/srv/research" />)
    expect(screen.queryByRole("button", { name: /复制服务器地址/ })).toBeNull()
    expect(screen.queryByRole("button", { name: "复制本机项目文件夹路径" })).toBeNull()
    expect(screen.getByRole("img", { name: /研究服务器.*地址不可用/ })).toBeTruthy()
  } finally {
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard)
    else Reflect.deleteProperty(navigator, "clipboard")
  }
})
