import { expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { RightDock } from "../../src/ui/views.js"

it("图标栏保留可访问名称，四宫格始终包含所有面板，切换不收起坞", () => {
  const onPick = vi.fn(), onClose = vi.fn()
  render(<RightDock tenant="files" width={480} onWidth={vi.fn()} onPick={onPick} onClose={onClose}><div>内容</div></RightDock>)
  for (const tab of screen.getAllByRole("tab")) {
    expect(tab.querySelector("svg")).toBeTruthy()
    expect(tab.textContent).toBe("")
    expect(tab.getAttribute("aria-label")).toBeTruthy()
    expect(tab.getAttribute("data-tooltip")).toBeTruthy()
  }
  const trigger = screen.getByRole("button", { name: "全部面板" })
  fireEvent.click(trigger)
  expect(screen.getAllByRole("menuitem")).toHaveLength(11)
  expect(screen.getAllByRole("group")).toHaveLength(3)
  expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "文件" }))
  fireEvent.click(screen.getByRole("menuitem", { name: "文件变更" }))
  expect(onPick).toHaveBeenCalledWith("review")
  expect(onClose).not.toHaveBeenCalled()
  expect(screen.queryByRole("menu")).toBeNull()
  expect(document.activeElement).toBe(trigger)
})

it("浮动坞中方向键只移动焦点，Esc 先退回四宫格，再关闭坞", () => {
  const onPick = vi.fn(), onClose = vi.fn()
  render(<RightDock floating tenant="review" width={380} onWidth={vi.fn()} onPick={onPick} onClose={onClose}><div>审阅内容</div></RightDock>)
  const selected = screen.getByRole("tab", { name: "审阅", selected: true })
  expect(selected.getAttribute("data-tooltip")).toBe("文件变更")
  expect(document.activeElement).toBe(selected)
  fireEvent.keyDown(selected, { key: "ArrowRight" })
  expect(document.activeElement).toBe(screen.getByRole("tab", { name: "网页" }))
  const trigger = screen.getByRole("button", { name: "全部面板" })
  fireEvent.keyDown(trigger, { key: "ArrowDown" })
  const entry = screen.getByRole("menuitem", { name: "文件变更" })
  expect(entry.getAttribute("aria-current")).toBe("true")
  expect(document.activeElement).toBe(entry)
  fireEvent.keyDown(entry, { key: "ArrowDown" })
  const notebook = screen.getByRole("menuitem", { name: "笔记本" })
  expect(document.activeElement).toBe(notebook)
  fireEvent.keyDown(notebook, { key: "Escape" })
  expect(document.activeElement).toBe(trigger)
  expect(onPick).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.keyDown(trigger, { key: "Escape" })
  expect(onClose).toHaveBeenCalledOnce()
})

it("代码编辑器使用独立标题栏", () => {
  render(<RightDock tenant="code" width={480} onWidth={vi.fn()} onPick={vi.fn()} onClose={vi.fn()}><div>代码内容</div></RightDock>)
  expect(screen.queryByRole("tablist")).toBeNull()
  expect(screen.queryByRole("button", { name: "全部面板" })).toBeNull()
  expect(screen.getByText("代码内容")).toBeTruthy()
})
