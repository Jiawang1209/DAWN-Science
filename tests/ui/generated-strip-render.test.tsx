/**
 * 产物条的渲染（2026-08-26，审查 B / D）：取失败要出声、chip 的可达名不与坞里清单行同名。
 */
import { describe, expect, it, vi } from "vitest"
import { render, screen, waitFor, fireEvent } from "@testing-library/react"
import { $lang } from "../../src/ui/i18n/index.js"
import { GeneratedStrip } from "../../src/ui/generated-strip.js"

const art = (path: string, kind: "table" | "image" = "table", exists = true) =>
  ({ path, kind, bornRunId: "r", bornToolCallId: "c", bornAt: "2026-08-26T10:00:00.000Z", exists }) as const

describe("GeneratedStrip", () => {
  it("load_failed → 「产物清单没取到」+ 原因，不画 GENERATED", () => {
    render(<GeneratedStrip 产物={{ kind: "unknown", reason: "load_failed", error: "ECONNRESET" }} onOpen={vi.fn()} />)
    expect(screen.getByText("本轮产出未知")).toBeTruthy()
    expect(screen.getByText("产物清单没取到：ECONNRESET")).toBeTruthy()
    expect(screen.queryByRole("group", { name: "本轮生成的文件" })).toBeNull()
  })

  it("chip 的可达名是「打开产物 <路径>」，与坞清单行那颗（名字就是路径）分得开", () => {
    const onOpen = vi.fn()
    render(
      <GeneratedStrip
        产物={{ kind: "some", unknownCount: 0, artifacts: [{ path: "outputs/a.csv", kind: "table", bornRunId: "r", bornToolCallId: "c", bornAt: "2026-08-26T10:00:00.000Z", exists: true }] }}
        onOpen={onOpen}
      />,
    )
    const chip = screen.getByRole("button", { name: "打开产物 outputs/a.csv" })
    expect(screen.queryByRole("button", { name: "outputs/a.csv" })).toBeNull()
    chip.click()
    expect(onOpen).toHaveBeenCalledWith("outputs/a.csv")
  })

  it("chip 按生成先后排，不按字母序（b 先建就 b 在前）", () => {
    render(<GeneratedStrip 产物={{ kind: "some", unknownCount: 0, artifacts: [art("out/b.csv"), art("out/a.csv")] }} onOpen={vi.fn()} />)
    const 名字 = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")).filter(n => n?.startsWith("打开产物"))
    expect(名字).toEqual(["打开产物 out/b.csv", "打开产物 out/a.csv"])
  })

  it("图片 chip：loadThumb 有结果就在徽标那格画 <img>（src 是 data URL），保留格式", async () => {
    const { container } = render(
      <GeneratedStrip
        产物={{ kind: "some", unknownCount: 0, artifacts: [art("figures/p.png", "image")] }}
        onOpen={vi.fn()}
        loadThumb={() => Promise.resolve("data:image/png;base64,AAAA")}
      />,
    )
    await waitFor(() => expect(container.querySelector(".generated-chip img")).toBeTruthy())
    expect(container.querySelector(".generated-chip img")!.getAttribute("src")).toBe("data:image/png;base64,AAAA")
    expect(screen.getByText("PNG")).toBeTruthy()
  })

  it("图片 chip：loadThumb 返回 undefined 或没给 → 退回文件图标，绝不画 img", async () => {
    const { container, rerender } = render(
      <GeneratedStrip 产物={{ kind: "some", unknownCount: 0, artifacts: [art("figures/p.png", "image")] }} onOpen={vi.fn()} loadThumb={() => Promise.resolve(undefined)} />,
    )
    await Promise.resolve()
    expect(container.querySelector(".generated-chip .row-icon")).toBeTruthy()
    expect(container.querySelector(".generated-chip img")).toBeNull()
    // 根本没给 loadThumb 也一样
    rerender(<GeneratedStrip 产物={{ kind: "some", unknownCount: 0, artifacts: [art("figures/p.png", "image")] }} onOpen={vi.fn()} />)
    expect(container.querySelector(".generated-chip .row-icon")).toBeTruthy()
    expect(container.querySelector(".generated-chip img")).toBeNull()
  })

  it("图片 chip：img 触发 error（读得到但解码不出）→ 退回文件图标，不留断图", async () => {
    const { container } = render(
      <GeneratedStrip 产物={{ kind: "some", unknownCount: 0, artifacts: [art("figures/p.png", "image")] }} onOpen={vi.fn()} loadThumb={() => Promise.resolve("data:image/png;base64,AAAA")} />,
    )
    const img = await waitFor(() => {
      const el = container.querySelector(".generated-chip img")
      if (!el) throw new Error("还没画出 img")
      return el as HTMLImageElement
    })
    fireEvent.error(img)
    expect(container.querySelector(".generated-chip img")).toBeNull()
    expect(container.querySelector(".generated-chip .row-icon")).toBeTruthy()
  })

  it("已不存在的图片 chip：即便给了 loadThumb 也不加载、退回图标 + 「已不存在」，不画断图", () => {
    const loadThumb = vi.fn().mockResolvedValue("data:image/png;base64,AAAA")
    const { container } = render(
      <GeneratedStrip 产物={{ kind: "some", unknownCount: 0, artifacts: [art("figures/p.png", "image", false)] }} onOpen={vi.fn()} loadThumb={loadThumb} />,
    )
    expect(loadThumb).not.toHaveBeenCalled()
    expect(container.querySelector(".generated-chip .row-icon")).toBeTruthy()
    expect(screen.getByText("已不存在")).toBeTruthy()
    expect(container.querySelector(".generated-chip img")).toBeNull()
  })
})

it("短清单直接显示，已删除的文件不可点，查看产物跳过已删除的文件", () => {
  const onOpen = vi.fn()
  render(<GeneratedStrip 产物={{ kind: "some", unknownCount: 1, artifacts: [
    art("old/a.csv", "table", false), art("out/a.xlsx"), art("raw/a.xlsx"), art("plots/b.png", "image"),
  ] }} onOpen={onOpen} />)
  expect(screen.getByText("已生成 4 个文件")).toBeTruthy()
  expect(screen.getByText("表格 3 · 图片 1")).toBeTruthy()
  expect(screen.getByText("另有 1 次运行产出未知")).toBeTruthy()
  expect(screen.getAllByText("XLSX")).toHaveLength(2)
  expect(screen.getByText("raw/")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "展开文件列表" })).toBeNull()
  expect(screen.getByRole("button", { name: "打开产物 old/a.csv" })).toHaveProperty("disabled", true)
  fireEvent.click(screen.getByRole("button", { name: "查看产物" }))
  expect(onOpen).toHaveBeenCalledWith("out/a.xlsx")
  fireEvent.click(screen.getByRole("button", { name: "打开产物 raw/a.xlsx" }))
  expect(onOpen).toHaveBeenLastCalledWith("raw/a.xlsx")
})

it("默认列前四个，展开后能打开第十个文件，收起后保留前四个", () => {
  const onOpen = vi.fn()
  const loadThumb = vi.fn().mockResolvedValue(undefined)
  const artifacts = [...Array.from({ length: 9 }, (_, i) => art(`out/${i}.csv`)), art("figures/last.png", "image")]
  render(<GeneratedStrip 产物={{ kind: "some", unknownCount: 0, artifacts }} onOpen={onOpen} loadThumb={loadThumb} />)
  expect(screen.getAllByRole("listitem")).toHaveLength(4)
  expect(loadThumb).not.toHaveBeenCalled()
  const toggle = screen.getByRole("button", { name: "展开文件列表", expanded: false })
  expect(toggle.textContent).toContain("全部 10 个文件")
  fireEvent.click(toggle)
  expect(screen.getAllByRole("listitem")).toHaveLength(10)
  expect(loadThumb).toHaveBeenCalledWith("figures/last.png")
  fireEvent.click(screen.getByRole("button", { name: "打开产物 figures/last.png" }))
  expect(onOpen).toHaveBeenCalledWith("figures/last.png")
  fireEvent.click(screen.getByRole("button", { name: "收起文件列表", expanded: true }))
  expect(screen.getAllByRole("listitem")).toHaveLength(4)
})

it("英文单文件标题使用单数，全部缺失时没有查看入口", () => {
  const previous = $lang.get()
  try {
    $lang.set("en")
    render(<GeneratedStrip 产物={{ kind: "some", unknownCount: 0, artifacts: [art("out/a.csv", "table", false)] }} onOpen={vi.fn()} />)
    expect(screen.getByText("Generated 1 file")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "View artifacts" })).toBeNull()
    expect(screen.getByRole("button")).toHaveProperty("disabled", true)
  } finally {
    $lang.set(previous)
  }
})

it("混合修改仅汇总文本行数，图片展示当前缩略图并打开文件", async () => {
  const open = vi.fn()
  const load = vi.fn()
  const base = { toolCallId: "write", mayIncludeUserEdits: false }
  const { container } = render(<GeneratedStrip 产物={{ kind: "some", artifacts: [], unknownCount: 0, changes: [
    { ...base, path: "report.md", stats: { kind: "text", added: 6, removed: 2 } },
    { ...base, path: "figure.png", stats: { kind: "image" } },
  ] }} onOpen={vi.fn()} review={{ open, load }} loadThumb={async () => "data:image/png;base64,AAAA"} />)
  expect(screen.queryByRole("group", { name: "本轮生成的文件" })).toBeNull()
  expect(container.querySelector(".generated-head")?.textContent).toContain("+6 −2 · 仅统计 1 个文本文件")
  const image = screen.getByRole("button", { name: "查看当前文件 figure.png" })
  await waitFor(() => expect(image.querySelector("img")).toBeTruthy())
  fireEvent.click(image)
  expect(open).toHaveBeenCalledWith("figure.png")
  expect(load).not.toHaveBeenCalled()
})

it("新建与修改共用一个标题、清单和展开入口，折叠时仍可点开差异", () => {
  const artifacts = [art("plot.png", "image"), ...[1, 2, 3, 4].map(i => art(i + ".csv"))]
  const changes = ["a.R", "b.md"].map(path => ({
    path, toolCallId: "write", mayIncludeUserEdits: false, stats: { kind: "text" as const, added: 2, removed: 1 },
  }))
  const { container } = render(<GeneratedStrip 产物={{ kind: "some", artifacts, unknownCount: 0, changes }}
    onOpen={vi.fn()} review={{ open: vi.fn(), load: vi.fn() }} />)
  expect(screen.getAllByRole("group")).toHaveLength(1)
  expect(screen.getAllByRole("list")).toHaveLength(1)
  expect(screen.getByText("本轮 7 个文件")).toBeTruthy()
  expect(screen.getByText("新建 5 · 修改 2")).toBeTruthy()
  expect(container.querySelector(".generated-head .review-num")?.textContent).toBe("+4 −2")
  expect(screen.getAllByRole("listitem")).toHaveLength(4)
  expect(screen.getByRole("button", { name: "查看本轮差异 a.R" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "查看本轮差异 b.md" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "展开文件列表" }))
  expect(screen.getAllByRole("listitem")).toHaveLength(7)
  expect(screen.getByRole("button", { name: "打开产物 4.csv" })).toBeTruthy()
})
