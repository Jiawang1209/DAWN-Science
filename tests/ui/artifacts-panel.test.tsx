/**
 * 坞「产物」格（spec 2026-08-26-产物 §5，Task 11）。
 *
 * 三条要害：按目录分组、未知次数数得出来、已不存在的标出来；
 * 空态与「还没取到」是两码事；点一行进预览、能回清单——
 * 而且回清单之后，读到一半的迟到内容不许再把人拽回预览。
 */
import { describe, expect, it, vi } from "vitest"
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react"
import { ArtifactsPanel } from "../../src/ui/artifacts.js"
import type { FileContent } from "../../src/ui/files.js"

const art = (path: string, exists = true) =>
  ({ path, kind: "table" as const, bornRunId: "r", bornToolCallId: "c", bornAt: "2026-08-26T10:00:00.000Z", exists })

const imgArt = (path: string, exists = true) =>
  ({ path, kind: "image" as const, bornRunId: "r", bornToolCallId: "c", bornAt: "2026-08-26T10:00:00.000Z", exists })

const 图片内容 = (): FileContent => ({ kind: "image", mediaType: "image/png", base64: "ZZ", bytes: 2 })

const noop = { readFile: vi.fn(), onOpenInFiles: vi.fn(), onDownload: vi.fn(), onOpenExternally: vi.fn() }

it('路线登记图表报告与工具产物合并去重，并保留来源与缺失状态', async () => {
  const readFile = vi.fn().mockResolvedValue({ kind: 'text', text: 'report', bytes: 6 })
  render(<ArtifactsPanel {...noop} readFile={readFile} data={{
    artifacts: [art('summary.csv')], unknown: [],
    routeArtifacts: [
      { path: 'summary.csv', kind: 'table', routeId: 'route', stepIds: ['S1'], exists: true },
      { path: 'figure.png', kind: 'image', routeId: 'route', stepIds: ['S2'], exists: true },
      { path: 'report.md', kind: 'markdown', routeId: 'route', stepIds: ['S2'], exists: true },
      { path: 'missing.pdf', kind: 'pdf', routeId: 'route', stepIds: ['S2'], exists: false },
    ],
  }} />)
  expect(screen.getAllByRole('button', { name: 'summary.csv' })).toHaveLength(1)
  expect((screen.getByRole('button', { name: 'figure.png' }) as HTMLButtonElement).disabled).toBe(false)
  expect((screen.getByRole('button', { name: 'missing.pdf' }) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getAllByText('路线登记')).toHaveLength(3)
  fireEvent.click(screen.getByRole('button', { name: 'report.md' }))
  await waitFor(() => expect(readFile).toHaveBeenCalledWith('report.md'))
})

/** 一个能手动 resolve/reject 的 promise——模拟「点开了但还没读完」那一刻 */
function 挂起<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const 文本内容 = (): FileContent => ({ kind: "text", mediaType: "text/plain", bytes: 2, text: "hi" })

describe("ArtifactsPanel", () => {
  it("keeps keyboard focus through image reads and skips missing siblings", async () => {
    const readFile = vi.fn().mockResolvedValue(图片内容())
    const data = { artifacts: [imgArt("a.png"), imgArt("b.png", false), imgArt("c.png")], unknown: [] }
    render(<ArtifactsPanel {...noop} readFile={readFile} data={data}
      renderPreviewActions={() => <input aria-label="Note" />} />)
    fireEvent.click(screen.getByRole("button", { name: "a.png" }))
    const first = await screen.findByRole("button", { name: "放大图片 a.png" })
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Note" }), { key: "ArrowRight" })
    fireEvent.keyDown(first, { key: "ArrowRight", altKey: true })
    fireEvent.keyDown(first, { key: "ArrowRight", isComposing: true })
    expect(readFile).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(first, { key: "ArrowRight" })
    await screen.findByRole("button", { name: "放大图片 c.png" })
    const position = screen.getByText("2 / 2")
    expect(document.activeElement).toBe(position)
    fireEvent.keyDown(position, { key: "ArrowRight" })
    fireEvent.keyDown(position, { key: "ArrowLeft" })
    await screen.findByRole("button", { name: "放大图片 a.png" })
    expect(document.activeElement).toBe(position)
    expect(readFile.mock.calls.map(([path]) => path)).toEqual(["a.png", "c.png", "a.png"])
  })

  it("按目录分组、数得出未知次数；已不存在的标出来", () => {
    render(
      <ArtifactsPanel
        data={{ artifacts: [art("outputs/a.csv"), art("outputs/b.csv", false), art("c.txt")], unknown: [{ runId: "r9" }] }}
        {...noop}
      />,
    )
    expect(screen.getByText("outputs/")).toBeTruthy()
    expect(screen.getByText(/另有 1 次运行产出未知/)).toBeTruthy()
    expect(screen.getByText("已不存在")).toBeTruthy()
  })

  it("同目录多个产物：行按生成先后，不按字母序（b 先建就 b 在前）", () => {
    render(<ArtifactsPanel data={{ artifacts: [art("out/b.csv"), art("out/a.csv")], unknown: [] }} {...noop} />)
    // open 按钮的可达名恰是路径本身（下载 / 定位那两颗带前缀，不会撞进来）
    const 行 = screen
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"))
      .filter((n): n is string => n === "out/b.csv" || n === "out/a.csv")
    expect(行).toEqual(["out/b.csv", "out/a.csv"])
  })

  it("图片产物格子化：缩略图 + 文件名；非图片仍是文本行；点格子走同一条预览", async () => {
    const loadThumb = vi.fn().mockResolvedValue("data:image/png;base64,ZZ")
    const readFile = vi.fn().mockResolvedValue(图片内容())
    const { container } = render(
      <ArtifactsPanel data={{ artifacts: [imgArt("out/p.png"), art("out/a.csv")], unknown: [] }} {...noop} readFile={readFile} loadThumb={loadThumb} />,
    )
    // 图片进了格子，画出 <img>，src 是 data URL
    await waitFor(() => expect(container.querySelector(".artifact-thumb-grid img")).toBeTruthy())
    expect(container.querySelector(".artifact-thumb-grid img")!.getAttribute("src")).toBe("data:image/png;base64,ZZ")
    expect(loadThumb).toHaveBeenCalledWith("out/p.png")
    // 非图片仍是文本行（图片不在文本行里）
    expect(container.querySelector(".artifacts-list")).toBeTruthy()
    expect(screen.getByRole("button", { name: "out/a.csv" })).toBeTruthy()
    // 点格子进预览，走的还是 readFile 那条路
    fireEvent.click(screen.getByRole("button", { name: "out/p.png" }))
    expect(readFile).toHaveBeenCalledWith("out/p.png")
  })

  it("图片格子：img 触发 error（解码失败）→ 回退占位方块，不画断图", async () => {
    const loadThumb = vi.fn().mockResolvedValue("data:image/png;base64,ZZ")
    const { container } = render(<ArtifactsPanel data={{ artifacts: [imgArt("out/p.png")], unknown: [] }} {...noop} loadThumb={loadThumb} />)
    const img = await waitFor(() => {
      const el = container.querySelector(".artifact-thumb-grid img")
      if (!el) throw new Error("还没画出 img")
      return el as HTMLImageElement
    })
    fireEvent.error(img)
    expect(container.querySelector(".artifact-thumb-grid img")).toBeNull()
    // 占位方块还在（格子没塌）
    expect(container.querySelector(".artifact-thumb-img")).toBeTruthy()
  })

  it("格子懒加载：没滚进视野不读缩略图，滚进来才读一次（大图不吃内存）", () => {
    const 观察者: { cb: (e: { isIntersecting: boolean }[]) => void; disconnected: boolean }[] = []
    class FakeIO {
      cb: (e: { isIntersecting: boolean }[]) => void
      constructor(cb: (e: { isIntersecting: boolean }[]) => void) {
        this.cb = cb
        观察者.push({ cb, disconnected: false })
      }
      observe(): void {}
      disconnect(): void {
        const 我 = 观察者.find((o) => o.cb === this.cb)
        if (我) 我.disconnected = true
      }
    }
    const 原 = (globalThis as unknown as { IntersectionObserver?: unknown }).IntersectionObserver
    ;(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = FakeIO
    try {
      const loadThumb = vi.fn().mockResolvedValue("data:image/png;base64,ZZ")
      render(<ArtifactsPanel data={{ artifacts: [imgArt("out/p.png")], unknown: [] }} {...noop} loadThumb={loadThumb} />)
      // 还没滚进视野：一次都没读
      expect(loadThumb).not.toHaveBeenCalled()
      // 滚进视野：读一次，然后断开观察
      act(() => 观察者.forEach((o) => o.cb([{ isIntersecting: true }])))
      expect(loadThumb).toHaveBeenCalledWith("out/p.png")
      expect(观察者.every((o) => o.disconnected)).toBe(true)
    } finally {
      ;(globalThis as unknown as { IntersectionObserver?: unknown }).IntersectionObserver = 原
    }
  })

  it("已不存在的图片：占位格子（划掉名字、按钮禁用），不加载、不画断图", () => {
    const loadThumb = vi.fn().mockResolvedValue("data:image/png;base64,ZZ")
    const { container } = render(<ArtifactsPanel data={{ artifacts: [imgArt("out/gone.png", false)], unknown: [] }} {...noop} loadThumb={loadThumb} />)
    expect(loadThumb).not.toHaveBeenCalled()
    expect(container.querySelector(".artifact-thumb.gone")).toBeTruthy()
    expect(container.querySelector(".artifact-thumb img")).toBeNull()
    expect(screen.getByText("已不存在")).toBeTruthy()
    expect(screen.getByRole("button", { name: "out/gone.png" }).hasAttribute("disabled")).toBe(true)
  })

  it("空态与「还没取到」分得开", () => {
    const { rerender } = render(<ArtifactsPanel data={undefined} {...noop} />)
    expect(screen.getByText(/正在取产物清单/)).toBeTruthy()
    rerender(<ArtifactsPanel data={{ artifacts: [], unknown: [] }} {...noop} />)
    expect(screen.getByText(/还没有生成文件/)).toBeTruthy()
  })

  it("点一行进预览，「回到清单」回来——回来之后那一行还在、还能点", async () => {
    const readFile = vi.fn().mockResolvedValue(文本内容())
    render(<ArtifactsPanel data={{ artifacts: [art("c.txt")], unknown: [] }} {...noop} readFile={readFile} />)
    fireEvent.click(screen.getByRole("button", { name: "c.txt" }))
    expect(readFile).toHaveBeenCalledWith("c.txt")
    expect(await screen.findByRole("button", { name: "回到清单" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "回到清单" }))
    // **不是随便找到「c.txt」这几个字**——它得是清单里那颗可以再点开的行按钮
    expect(screen.getByRole("button", { name: "c.txt" })).toBeTruthy()
  })

  it("同一个 path 换个 nonce 能再次被 focus 打开——光 path 不变不会重新触发", async () => {
    const readFile = vi.fn().mockResolvedValue(文本内容())
    const { rerender } = render(
      <ArtifactsPanel data={{ artifacts: [art("c.txt")], unknown: [] }} {...noop} readFile={readFile} focus={{ path: "c.txt", nonce: 1 }} />,
    )
    expect(await screen.findByRole("button", { name: "回到清单" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "回到清单" }))
    expect(screen.queryByRole("button", { name: "回到清单" })).toBeNull()

    // 同一个 path，nonce 没变——不该被重新拉进预览
    rerender(
      <ArtifactsPanel data={{ artifacts: [art("c.txt")], unknown: [] }} {...noop} readFile={readFile} focus={{ path: "c.txt", nonce: 1 }} />,
    )
    expect(screen.queryByRole("button", { name: "回到清单" })).toBeNull()

    // nonce 变了——即使 path 相同也要重新打开
    rerender(
      <ArtifactsPanel data={{ artifacts: [art("c.txt")], unknown: [] }} {...noop} readFile={readFile} focus={{ path: "c.txt", nonce: 2 }} />,
    )
    expect(await screen.findByRole("button", { name: "回到清单" })).toBeTruthy()
  })

  it("读到一半点了回清单——迟到的内容不许把人拽回预览（过期守卫）", async () => {
    const 挂 = 挂起<FileContent>()
    const readFile = vi.fn().mockReturnValue(挂.promise)
    render(<ArtifactsPanel data={{ artifacts: [art("c.txt")], unknown: [] }} {...noop} readFile={readFile} />)

    fireEvent.click(screen.getByRole("button", { name: "c.txt" }))
    expect(await screen.findByRole("button", { name: "回到清单" })).toBeTruthy()

    // 还没等 readFile 回来就已经回了清单
    fireEvent.click(screen.getByRole("button", { name: "回到清单" }))
    expect(screen.queryByRole("button", { name: "回到清单" })).toBeNull()

    // 这时候迟到的内容才回来
    await act(async () => {
      挂.resolve(文本内容())
      await Promise.resolve()
    })

    // 仍然在清单视图——没有被拽回预览
    expect(screen.queryByRole("button", { name: "回到清单" })).toBeNull()
    expect(screen.getByRole("button", { name: "c.txt" })).toBeTruthy()
  })
})

describe("ArtifactsPanel —— 取失败要出声", () => {
  it("**带 error 的清单画成「取不到」+ 重试，不是转圈也不是空态**", () => {
    const onReload = vi.fn()
    render(<ArtifactsPanel data={{ artifacts: [], unknown: [], error: "账本没开" }} {...noop} onReload={onReload} />)
    expect(screen.getByText("取不到产物清单")).toBeTruthy()
    expect(screen.getByText("账本没开")).toBeTruthy()
    expect(screen.queryByText("这段会话还没有生成文件")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "重试" }))
    expect(onReload).toHaveBeenCalledTimes(1)
  })
})

it("预览时保留紧凑文件列表，迟到读取不能覆盖新选择", async () => {
  const first = 挂起<FileContent>()
  const readFile = vi.fn((path: string) => path === "a.txt" ? first.promise
    : Promise.resolve({ kind: "text", mediaType: "text/plain", bytes: 6, text: "second" } as FileContent))
  render(<ArtifactsPanel data={{ artifacts: [art("a.txt"), art("b.txt")], unknown: [] }} {...noop} readFile={readFile} />)
  fireEvent.click(screen.getByRole("button", { name: "a.txt" }))
  fireEvent.click(screen.getByRole("button", { name: "b.txt" }))
  await screen.findByText("second")
  await act(async () => first.resolve({ kind: "text", mediaType: "text/plain", bytes: 5, text: "first" }))
  expect(screen.queryByText("first")).toBeNull()
  expect(screen.getByRole("button", { name: "a.txt" })).toBeTruthy()
})


it("从对话直接预览不重复清单，展开阅读保持代码滚动，切换文件退出阅读", async () => {
  const data = { artifacts: [art("a.txt"), art("b.txt")], unknown: [] }
  const readFile = vi.fn().mockResolvedValue(文本内容())
  const { container, rerender } = render(<ArtifactsPanel data={data} {...noop} readFile={readFile} focus={{ path: "a.txt", nonce: 1 }} />)
  await screen.findByText("hi")
  expect(container.querySelector(".artifacts-compact")).toBeNull()
  const head = container.querySelector<HTMLElement>(".artifacts-head")!
  const pre = container.querySelector<HTMLElement>(".preview-text")!
  pre.scrollTop = 180
  fireEvent.click(screen.getByRole("button", { name: "展开阅读" }))
  expect(container.querySelector(".artifacts-compact")).toBeNull()
  expect(head.hidden).toBe(true)
  expect(container.querySelector(".preview-text")).toBe(pre)
  expect(pre.scrollTop).toBe(180)
  fireEvent.click(screen.getByRole("button", { name: "还原" }))
  expect(container.querySelector(".artifacts-compact")).toBeNull()
  expect(head.hidden).toBe(false)
  expect(pre.scrollTop).toBe(180)
  fireEvent.click(screen.getByRole("button", { name: "展开阅读" }))
  rerender(<ArtifactsPanel data={data} {...noop} readFile={readFile} focus={{ path: "b.txt", nonce: 2 }} />)
  await screen.findByRole("button", { name: "展开阅读" })
  expect(screen.queryByRole("button", { name: "还原" })).toBeNull()
  expect(container.querySelector(".artifacts-compact")).toBeNull()
})


it("refreshes recorded artifacts and thumbnails, then rereads the selected preview without leaving it", async () => {
  const pending = 挂起<void>()
  const onReload = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined)
  const loadThumb = vi.fn().mockResolvedValue("data:image/png;base64,AA")
  const readFile = vi.fn().mockResolvedValueOnce(文本内容()).mockResolvedValue({ kind: "text", text: "updated", bytes: 7 })
  render(<ArtifactsPanel data={{ artifacts: [art("a.txt"), imgArt("plot.png")], unknown: [] }} {...noop} readFile={readFile} loadThumb={loadThumb} onReload={onReload} />)
  await waitFor(() => expect(loadThumb).toHaveBeenCalledTimes(1))
  const refresh = screen.getByRole("button", { name: "刷新产物" })
  expect(refresh.textContent).toContain("刷新")
  fireEvent.click(refresh)
  expect(screen.getByRole("button", { name: "刷新产物" }).hasAttribute("disabled")).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "刷新产物" }))
  expect(onReload).toHaveBeenCalledTimes(1)
  await act(async () => pending.resolve())
  await waitFor(() => expect(loadThumb).toHaveBeenCalledTimes(2))
  fireEvent.click(screen.getByRole("button", { name: "a.txt" }))
  await screen.findByText("hi")
  fireEvent.click(screen.getByRole("button", { name: "刷新产物" }))
  await screen.findByText("updated")
  expect(screen.getByRole("button", { name: "回到清单" })).toBeTruthy()
  expect(readFile).toHaveBeenCalledTimes(2)
})

it("keeps artifacts accessible after refresh fails and allows retry", async () => {
  const onReload = vi.fn().mockRejectedValueOnce(new Error("inventory unavailable")).mockResolvedValue(undefined)
  render(<ArtifactsPanel data={{ artifacts: [art("a.txt")], unknown: [] }} {...noop} onReload={onReload} />)
  fireEvent.click(screen.getByRole("button", { name: "刷新产物" }))
  expect((await screen.findByRole("alert")).textContent).toContain("inventory unavailable")
  expect(screen.getByRole("button", { name: "a.txt" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "刷新产物" }))
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
})


it("keeps the last recorded inventory and active preview when a reload supplies an error", async () => {
  const data = { artifacts: [art("a.txt")], unknown: [] }
  const readFile = vi.fn().mockResolvedValue(文本内容())
  const p = { ...noop, readFile, onReload: vi.fn() }
  const { rerender } = render(<ArtifactsPanel {...p} data={data} />)
  fireEvent.click(screen.getByRole("button", { name: "a.txt" }))
  await screen.findByText("hi")
  rerender(<ArtifactsPanel {...p} data={{ artifacts: [], unknown: [], error: "inventory unavailable" }} />)
  expect(screen.getByRole("alert").textContent).toContain("inventory unavailable")
  expect(screen.getByText("hi")).toBeTruthy()
  expect(screen.getByRole("button", { name: "a.txt" })).toBeTruthy()
})


it("clears the retained inventory after the owner resets data", () => {
  const { rerender } = render(<ArtifactsPanel {...noop} data={{ artifacts: [art("previous.txt")], unknown: [] }} />)
  rerender(<ArtifactsPanel {...noop} data={undefined} />)
  expect(screen.getByText("正在取产物清单")).toBeTruthy()
  rerender(<ArtifactsPanel {...noop} data={{ artifacts: [], unknown: [], error: "new scope unavailable" }} />)
  expect(screen.getByText("取不到产物清单")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "previous.txt" })).toBeNull()
})


it("preserves the last valid preview and its scroll when the same file fails to refresh", async () => {
  const reread = 挂起<FileContent>()
  const readFile = vi.fn().mockResolvedValueOnce(文本内容()).mockReturnValueOnce(reread.promise).mockImplementation(() => new Promise(() => {}))
  const { container } = render(<ArtifactsPanel {...noop} readFile={readFile} onReload={vi.fn()} data={{ artifacts: [art("a.txt"), art("b.txt")], unknown: [] }} />)
  fireEvent.click(screen.getByRole("button", { name: "a.txt" }))
  await screen.findByText("hi")
  const preview = container.querySelector<HTMLElement>(".preview-text")!
  preview.scrollTop = 125
  fireEvent.click(screen.getByRole("button", { name: "刷新产物" }))
  await waitFor(() => expect(readFile).toHaveBeenCalledTimes(2))
  expect(screen.getByText("hi")).toBeTruthy()
  await act(async () => reread.reject(new Error("preview refresh unavailable")))
  expect(screen.getByRole("alert").textContent).toContain("preview refresh unavailable")
  expect(container.querySelector(".preview-text")).toBe(preview)
  expect(preview.scrollTop).toBe(125)
  fireEvent.click(screen.getByRole("button", { name: "b.txt" }))
  expect(screen.queryByText("hi")).toBeNull()
  expect(screen.queryByRole("alert")).toBeNull()
})

it("本轮清单只读取选中的文件，返回时保留本轮顺序、缺失标记和未知次数", async () => {
  const readFile = vi.fn().mockResolvedValue({ kind: "text", text: "example", bytes: 7 })
  const turn = { paths: ["b.csv", "gone.csv", "a.csv"], unknownCount: 1 }
  const data = {
    artifacts: [art("old.csv"), art("a.csv"), art("gone.csv", false), art("b.csv")],
    unknown: [{ runId: "r1" }, { runId: "r2" }],
  }
  const panel = (nonce: number) => <ArtifactsPanel {...noop} data={data} readFile={readFile}
    focus={{ path: "", nonce, turn }} initialView="report" />
  const { container, rerender } = render(panel(1))
  const list = () => [...container.querySelectorAll(".artifact-open")].map(b => b.getAttribute("aria-label"))
  expect(list()).toEqual(turn.paths)
  expect(screen.getByText("另有 1 次运行产出未知")).toBeTruthy()
  expect(screen.getByRole("button", {name:"gone.csv"})).toHaveProperty("disabled", true)
  expect(readFile).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", {name:"a.csv"}))
  await screen.findByText("example")
  expect(readFile).toHaveBeenCalledExactlyOnceWith("a.csv")
  expect(screen.queryByText("另有 2 次运行产出未知")).toBeNull()
  fireEvent.click(screen.getByRole("button", {name:"回到清单"}))
  expect(list()).toEqual(turn.paths)
  fireEvent.click(screen.getByRole("button", {name:"b.csv"}))
  rerender(panel(2))
  await act(async () => {})
  expect(list()).toEqual(turn.paths)
  expect(container.querySelector(".artifacts-preview")).toBeNull()
})
