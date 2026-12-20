/**
 * 待发条（调整方向，2026-09-25）：每条三颗常驻按钮；坞里那段不给「到坞里问」。
 */
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { 待发条 } from "../../src/ui/queued-strip.js"

const 两条 = [
  { id: "a", text: "改成只打偶数", behavior: "followUp" as const },
  { id: "b", text: "顺便画个图", behavior: "followUp" as const },
]

describe("待发条", () => {
  it("持续目标只能在主区启动，可调整或取回，不能作为普通文字转去侧边", () => {
    render(<待发条 items={[{ ...两条[0]!, text: "/goal 核对数据" }]} onEdit={async () => {}} onToDock={async () => {}} onError={() => {}} />)
    expect(screen.queryByRole("button", { name: "到坞里问" })).toBeNull()
    expect(screen.getByRole("button", { name: "调整方向" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "取回" })).toBeTruthy()
  })

  it("纯图片只显示一次数量，多条时在消息前标出顺序", () => {
    const 图片 = { id: "img", text: "", behavior: "followUp" as const, images: ["a", "b"] }
    const props = { onEdit: async () => {}, onError: () => {} }
    const { rerender } = render(<待发条 items={[图片]} {...props} />)
    expect(screen.getAllByText("2 张图")).toHaveLength(1)
    expect(screen.queryByText("1/1")).toBeNull()
    rerender(<待发条 items={[图片, 两条[0]!]} {...props} />)
    expect(screen.getByText("1/2")).toBeTruthy()
    expect(screen.getByText("2/2")).toBeTruthy()
  })

  it("主区：每条三颗——调整方向 / 到坞里问 / 取回；标签只有「排队中」", () => {
    render(<待发条 items={两条} onEdit={async () => {}} onToDock={async () => {}} onError={() => {}} />)
    expect(screen.getAllByRole("button", { name: "调整方向" })).toHaveLength(2)
    expect(screen.getAllByRole("button", { name: "到坞里问" })).toHaveLength(2)
    expect(screen.getAllByRole("button", { name: "取回" })).toHaveLength(2)
    expect(screen.getAllByText("排队中")).toHaveLength(2)
    expect(screen.queryByText(/插队/)).toBeNull()
  })

  it("每颗按钮都指到它那一条的原文（aria-describedby）：读屏听得出是哪句（复审 M-7）", () => {
    render(<待发条 items={两条} onEdit={async () => {}} onToDock={async () => {}} onError={() => {}} />)
    for (const [i, q] of 两条.entries()) {
      for (const 名 of ["调整方向", "到坞里问", "取回"]) {
        const 钮 = screen.getAllByRole("button", { name: 名 })[i]!
        const 指 = 钮.getAttribute("aria-describedby")
        expect(指, `${名} #${i}`).toBeTruthy()
        expect(document.getElementById(指!)?.textContent).toBe(q.text)
      }
    }
  })

  it("坞里那段（不给 onToDock）：没有「到坞里问」", () => {
    render(<待发条 items={两条} onEdit={async () => {}} onError={() => {}} />)
    expect(screen.queryByRole("button", { name: "到坞里问" })).toBeNull()
    expect(screen.getAllByRole("button", { name: "调整方向" })).toHaveLength(2)
  })

  it("点哪颗就是哪个动作；失败出声", async () => {
    const onEdit = vi.fn(async () => {})
    const onToDock = vi.fn(async () => {
      throw new Error("坞里没能另开一段")
    })
    const onError = vi.fn()
    render(<待发条 items={两条} onEdit={onEdit} onToDock={onToDock} onError={onError} />)
    fireEvent.click(screen.getAllByRole("button", { name: "调整方向" })[0]!)
    await vi.waitFor(() => expect(onEdit).toHaveBeenCalledWith("a", "redirect"))
    // 回执回来之前整条是灰的（一次只动一条），等它亮回来再按下一颗
    await vi.waitFor(() => expect((screen.getAllByRole("button", { name: "到坞里问" })[1] as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getAllByRole("button", { name: "到坞里问" })[1]!)
    await vi.waitFor(() => expect(onToDock).toHaveBeenCalledWith("b"))
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith("坞里没能另开一段"))
  })

  it("一颗按下、回执没回来之前：整条的按钮都灰（别拿一个已经不在单上的 id 去动）", async () => {
    let 放行!: () => void
    const onEdit = vi.fn(() => new Promise<void>((r) => (放行 = r)))
    render(<待发条 items={两条} onEdit={onEdit} onToDock={async () => {}} onError={() => {}} />)
    fireEvent.click(screen.getAllByRole("button", { name: "调整方向" })[0]!)
    for (const b of screen.getAllByRole("button")) expect((b as HTMLButtonElement).disabled).toBe(true)
    放行()
    await vi.waitFor(() => expect((screen.getAllByRole("button")[0] as HTMLButtonElement).disabled).toBe(false))
  })

  it("外面说「在调整方向」（Cmd/Ctrl+回车那次请求还没回来，复审 m-C）：整条的按钮都灰", () => {
    render(<待发条 items={两条} onEdit={async () => {}} onToDock={async () => {}} onError={() => {}} disabled />)
    const 按钮们 = screen.getAllByRole("button")
    expect(按钮们).toHaveLength(6)
    for (const b of 按钮们) expect((b as HTMLButtonElement).disabled).toBe(true)
  })

  it("在调整方向和到坞里问之后新增会话，取回仍排在最后", () => {
    const onNewSession = vi.fn(async () => {})
    render(<待发条 items={[两条[0]!]} onEdit={async () => {}} onToDock={async () => {}} onNewSession={onNewSession} onError={() => {}} />)
    const 操作顺序 = [...document.querySelectorAll(".queued-one button")].map((button) => button.getAttribute("aria-label"))
    for (const button of screen.getAllByRole("button")) {
      expect(button.textContent).toBe("")
      expect(button.querySelector("svg")).toBeTruthy()
      expect(button.getAttribute("data-tooltip")).toBe(button.getAttribute("aria-label"))
    }
    expect(操作顺序).toEqual(["调整方向", "到坞里问", "新增会话", "取回"])

    fireEvent.click(screen.getByRole("button", { name: "新增会话" }))
    expect(onNewSession).toHaveBeenCalledTimes(1)
  })

})
