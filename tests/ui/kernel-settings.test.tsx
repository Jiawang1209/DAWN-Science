import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { KernelsPanel } from "../../src/ui/Settings.js"

const base = { kernels: [], problems: [], shadowed: [], interpreters: {}, onRefresh: () => {} }

describe("内核设置统一路径入口", () => {
  it("远端标明服务器，手动检测后选择候选仍需保存，清空可取消配置", async () => {
    const save = vi.fn()
    const probe = vi.fn(async () => ({
      python: [], r: [{ path: "/server/R", source: "PATH" as const, kernelPackage: "present" as const }],
    }))
    render(<KernelsPanel remoteLabel="集群一" interpreters={{ r: "/old/R" }} onSetInterpreter={save} onProbe={probe} />)
    expect(screen.getByText(/集群一/)).toBeTruthy()
    expect(screen.queryByText(/本机/)).toBeNull()
    expect(probe).not.toHaveBeenCalled()
    const r = within(screen.getByRole("group", { name: "R 解释器" }))
    fireEvent.click(r.getByRole("button", { name: "检测 R 解释器" }))
    fireEvent.click(await r.findByRole("radio"))
    expect(screen.getByText(/集群一 上没找到 Python/)).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
    fireEvent.click(r.getByRole("button", { name: "保存" }))
    expect(save).toHaveBeenCalledExactlyOnceWith("R", "/server/R")
    fireEvent.change(r.getByRole("textbox"), { target: { value: "" } })
    fireEvent.click(r.getByRole("button", { name: "保存" }))
    expect(save).toHaveBeenLastCalledWith("R", "")
  })

  it("候选只填入唯一的语言路径框，保存后才修改配置", async () => {
    const save = vi.fn()
    render(<KernelsPanel {...base} onSetInterpreter={save} onProbe={async () => ({ python: [{ path: "/env/bin/python", source: "PATH", version: "3.12", kernelPackage: "present" }], r: [] })} />)
    expect(screen.getAllByRole("textbox")).toHaveLength(2)
    expect(screen.queryAllByRole("button", { name: "手动填写路径" })).toHaveLength(0)
    fireEvent.click(screen.getByRole("button", { name: "检测 Python 解释器" }))
    fireEvent.click(await screen.findByRole("radio"))
    expect((screen.getByRole("textbox", { name: "Python 解释器" }) as HTMLInputElement).value).toBe("/env/bin/python")
    expect(save).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole("group", { name: "Python 解释器" })).getByRole("button", { name: "保存" }))
    expect(save).toHaveBeenCalledExactlyOnceWith("python", "/env/bin/python")
  })

  it("无检测能力时仍能手填，保存回写后禁用未修改的保存键", () => {
    const save = vi.fn()
    const { rerender } = render(<KernelsPanel {...base} onSetInterpreter={save} />)
    const r = within(screen.getByRole("group", { name: "R 解释器" }))
    expect((r.getByRole("button", { name: "保存" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(r.getByRole("textbox"), { target: { value: " /custom/bin/R " } })
    fireEvent.click(r.getByRole("button", { name: "保存" }))
    expect(save).toHaveBeenCalledExactlyOnceWith("R", "/custom/bin/R")
    rerender(<KernelsPanel {...base} interpreters={{ r: "/custom/bin/R" }} onSetInterpreter={save} />)
    expect((r.getByRole("textbox") as HTMLInputElement).value).toBe("/custom/bin/R")
    expect((r.getByRole("button", { name: "保存" }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("检测失败保留原路径，并显示完整错误", async () => {
    render(<KernelsPanel {...base} interpreters={{ python: "/kept/python" }} onSetInterpreter={vi.fn()} onProbe={async () => { throw new Error("probe denied") }} />)
    fireEvent.click(screen.getByRole("button", { name: "检测 Python 解释器" }))
    expect((await screen.findByRole("alert")).textContent).toContain("probe denied")
    expect((screen.getByRole("textbox", { name: "Python 解释器" }) as HTMLInputElement).value).toBe("/kept/python")
  })
})

it("R 在 Python 前面，自动检测不会改变已配置解释器", async () => {
  const save = vi.fn()
  const probe = vi.fn(async () => ({ python: [], r: [] }))
  render(<KernelsPanel {...base} interpreters={{ r: '/kept/R', python: '/kept/python' }} onSetInterpreter={save} onProbe={probe} autoProbe />)
  expect(screen.getAllByRole('group').map(el => el.getAttribute('aria-label'))).toEqual(['R 解释器', 'Python 解释器'])
  await vi.waitFor(() => expect(probe).toHaveBeenCalledTimes(1))
  expect(save).not.toHaveBeenCalled()
})

it("解释器全未配置时明确说明可继续对话，按需运行时再配置", () => {
  render(<KernelsPanel {...base} onSetInterpreter={vi.fn()} />)
  expect(screen.getByText("解释器可稍后配置，不影响 AI 对话和 Agent。运行 R/Python 代码时，再连接对应解释器。")).toBeTruthy()
})
