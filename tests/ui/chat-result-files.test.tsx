import { expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { ChatResultFiles } from "../../src/ui/chat-result-files.js"
import { GeneratedStrip } from "../../src/ui/generated-strip.js"
import { ResultPreviews } from "../../src/ui/result-previews.js"

const actions = () => ({
  root: "/project", scope: "test", machine: "server", remote: true,
  manage: vi.fn(async () => ({})), confirmDownload: vi.fn(), notify: vi.fn(), insert: vi.fn(), locate: vi.fn(),
})
const menu = (name: string) => screen.getByRole("menuitem", { name })

it("图片在当前位置执行操作，普通点击仍按原始路径打开预览", () => {
  const api = actions(), open = vi.fn()
  render(<ChatResultFiles actions={api}>
    <ResultPreviews.Provider value={{ open: false, load: async () => undefined,
      display: file => ({ ...file, path: "new/图.png", recordedPath: file.path }) }}>
      <GeneratedStrip 产物={{ kind: "some", artifacts: [{ path: "old.png", kind: "image" }], unknownCount: 0 }} onOpen={open} />
    </ResultPreviews.Provider>
  </ChatResultFiles>)
  const thumb = screen.getByRole("button", { name: "预览图片 new/图.png" })
  fireEvent.contextMenu(thumb)
  expect(screen.queryByRole("menuitem", { name: /重命名|剪切|删除|访达|文件资源管理器/ })).toBeNull()
  fireEvent.click(menu("另存为…"))
  expect(api.manage).toHaveBeenCalledWith({ action: "saveAs", source: "/project/new/图.png" })
  fireEvent.keyDown(thumb, { key: "F10", shiftKey: true })
  fireEvent.click(menu("下载"))
  expect(api.confirmDownload).toHaveBeenCalledWith("/project/new/图.png")
  fireEvent.click(screen.getByRole("button", { name: "文件操作：new/图.png" }))
  fireEvent.click(menu("添加到对话"))
  expect(api.insert).toHaveBeenCalledWith("/project/new/图.png")
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(thumb)
  expect(open).toHaveBeenCalledWith("old.png", { paths: ["old.png"], unknownCount: 0 })
})

it("缺失文件和工作区外路径没有操作入口", () => {
  render(<ChatResultFiles actions={actions()}>
    <GeneratedStrip 产物={{ kind: "some", unknownCount: 0, artifacts: [
      { path: "absent.pdf", kind: "pdf", exists: false },
      { path: "/other/a.docx", kind: "other" },
      { path: "../outside.csv", kind: "table" },
    ] }} onOpen={vi.fn()} />
  </ChatResultFiles>)
  expect(screen.queryByRole("button", { name: /文件操作/ })).toBeNull()
  fireEvent.contextMenu(screen.getByRole("button", { name: "打开产物 ../outside.csv" }))
  expect(screen.queryByRole("menu")).toBeNull()
})

it("远程结果拖出会话只在松手后确认下载，拖回或 Escape 均取消", () => {
  const api = actions()
  const { container } = render(<div className="conversation">
    <ChatResultFiles actions={api}>
      <GeneratedStrip 产物={{ kind: "some", unknownCount: 0, artifacts: [
        { path: "out/data.xlsx", kind: "table" },
      ] }} onOpen={vi.fn()} />
    </ChatResultFiles>
  </div>)
  const row = screen.getByRole("button", { name: "打开产物 out/data.xlsx" })
  Object.assign(row, { setPointerCapture: vi.fn(), hasPointerCapture: () => false })
  container.firstElementChild!.getBoundingClientRect = () => new DOMRect(100, 100, 500, 500)
  const point = Object.getOwnPropertyDescriptor(document, "elementFromPoint")
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => row })
  const inside = { clientX: 200, clientY: 200, button: 0, pointerId: 1, isPrimary: true, pointerType: "mouse" }
  const outside = { ...inside, clientX: 50 }
  const start = () => {
    fireEvent.pointerDown(row, inside)
    fireEvent.pointerMove(window, outside)
    expect(screen.getByText("松开后确认下载到本机")).toBeTruthy()
    expect(api.confirmDownload).not.toHaveBeenCalled()
  }
  try {
    start()
    fireEvent.pointerMove(window, inside)
    fireEvent.pointerUp(window, inside)
    start()
    fireEvent.keyDown(window, { key: "Escape" })
    fireEvent.pointerUp(window, outside)
    start()
    fireEvent.pointerUp(window, outside)
    expect(api.confirmDownload).toHaveBeenCalledExactlyOnceWith("/project/out/data.xlsx")
    expect(api.manage).not.toHaveBeenCalled()
  } finally {
    if (point) Object.defineProperty(document, "elementFromPoint", point)
    else Reflect.deleteProperty(document, "elementFromPoint")
  }
})
