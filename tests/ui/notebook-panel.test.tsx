/**
 * 坞「笔记本」格（spec 2026-08-26-笔记本 §5/§6，Task 7）。
 *
 * 要害：胶囊只画挂着的内核、「中断」只贴在忙着的那台旁边；三种空态/提示条分得开；
 * 非 native 会话整格一句话；cell 流不替孤儿假装有代码、不替未知语言猜一个；
 * ⌘↩ 跑一次、跑着时禁用、失败红字但草稿不丢。
 */
import { describe, expect, it, vi } from "vitest"
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react"
import { NotebookPanel } from "../../src/ui/notebook.js"
import type { Cell } from "../../src/ui/notebook.js"
import type { KernelState } from "../../src/protocol/index.js"

const noop = { onRun: vi.fn(async () => {}), onInterrupt: vi.fn(), onOpenVariables: vi.fn() }

const cell = (over: Omit<Partial<Cell>, "language"> & { language?: Cell["language"] | undefined } = {}): Cell => {
  const c: Cell = { n: 1, id: "c1", who: "you", languageKnown: true, code: "x = 1", status: "ok", outputs: [], ...over, language: "python" }
  if ("language" in over) {
    if (over.language === undefined) delete (c as { language?: unknown }).language
    else c.language = over.language
  }
  return c
}

const 输出 = (text: string): Cell["outputs"][number] => ({
  type: "kernelOutput",
  id: "o1",
  kernelInstanceId: "k1",
  kernelRevision: 0,
  output: { kind: "stream", stream: "stdout", text },
})

const 基本 = { sessionKind: "native", running: false, error: undefined, ...noop }

describe("NotebookPanel · 头部胶囊", () => {
  it("每台挂着的内核一颗胶囊；只有忙着的那台旁边有「中断」", () => {
    const kernels: KernelState[] = [
      { language: "python", state: "idle" },
      { language: "R", state: "busy" },
    ]
    const onInterrupt = vi.fn()
    render(<NotebookPanel {...基本} kernels={kernels} cells={[]} onInterrupt={onInterrupt} />)
    expect(screen.getByText("Python · 空闲")).toBeTruthy()
    expect(screen.getByText("R · 运行中")).toBeTruthy()
    const 中断 = screen.getAllByRole("button", { name: "中断" })
    expect(中断).toHaveLength(1)
    fireEvent.click(中断[0]!)
    expect(onInterrupt).toHaveBeenCalledWith("R")
  })

  it("按下「中断」后胶囊写「正在中断…」，直到内核状态下一次变化才换回", () => {
    const { rerender } = render(<NotebookPanel {...基本} kernels={[{ language: "python", state: "busy" }]} cells={[]} />)
    fireEvent.click(screen.getByRole("button", { name: "中断" }))
    expect(screen.getByText("Python · 正在中断…")).toBeTruthy()
    // 同一份状态再渲染：还在中断中
    rerender(<NotebookPanel {...基本} kernels={[{ language: "python", state: "busy" }]} cells={[]} />)
    expect(screen.getByText("Python · 正在中断…")).toBeTruthy()
    rerender(<NotebookPanel {...基本} kernels={[{ language: "python", state: "idle" }]} cells={[]} />)
    expect(screen.getByText("Python · 空闲")).toBeTruthy()
    expect(screen.queryByText(/正在中断/)).toBeNull()
  })

  it("按下「中断」时在跑的那个 cell 收尾了 → 「正在中断…」换回，哪怕内核还 busy（后面还排着段）", () => {
    const busy: KernelState[] = [{ language: "python", state: "busy" }]
    const 在跑 = cell({ id: "a", n: 1, status: "running" })
    const 排着 = cell({ id: "b", n: 2, status: "running" })
    const { rerender } = render(<NotebookPanel {...基本} kernels={busy} cells={[在跑, 排着]} />)
    fireEvent.click(screen.getByRole("button", { name: "中断" }))
    expect(screen.getByText("Python · 正在中断…")).toBeTruthy()
    // 排着的那段没变，只是重新渲染：还在中断中
    rerender(<NotebookPanel {...基本} kernels={busy} cells={[在跑, 排着]} />)
    expect(screen.getByText("Python · 正在中断…")).toBeTruthy()
    // 在跑的那个收成 error，内核仍 busy（b 接着跑）
    rerender(<NotebookPanel {...基本} kernels={busy} cells={[cell({ id: "a", n: 1, status: "error", interrupted: true }), 排着]} />)
    expect(screen.getByText("Python · 运行中")).toBeTruthy()
    expect(screen.queryByText(/正在中断/)).toBeNull()
  })

  it("正在起 / 已退出 也有各自的字", () => {
    render(
      <NotebookPanel
        {...基本}
        kernels={[
          { language: "python", state: "starting" },
          { language: "R", state: "exited" },
        ]}
        cells={[]}
      />,
    )
    expect(screen.getByText("Python · 正在起")).toBeTruthy()
    expect(screen.getByText("R · 已退出")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "中断" })).toBeNull()
  })

  it("「变量 →」交给外面切面板", () => {
    const onOpenVariables = vi.fn()
    render(<NotebookPanel {...基本} kernels={[]} cells={[]} onOpenVariables={onOpenVariables} />)
    fireEvent.click(screen.getByRole("button", { name: "变量 →" }))
    expect(onOpenVariables).toHaveBeenCalledTimes(1)
  })
})

describe("NotebookPanel · 空态与提示条", () => {
  it("没有内核也没有 cell → 「这段对话还没有内核」，输入框仍在", () => {
    render(<NotebookPanel {...基本} kernels={undefined} cells={[]} />)
    expect(screen.getByText("这段对话还没有内核")).toBeTruthy()
    const editor = screen.getByRole("textbox")
    expect(editor.getAttribute("aria-keyshortcuts")).toBe("Meta+Enter Control+Enter")
    expect(editor.getAttribute("placeholder")).toBe("Python 代码")
    fireEvent.change(screen.getByRole("combobox", {name:"语言"}), {target:{value:"R"}})
    expect(editor.getAttribute("placeholder")).toBe("R 代码")
    expect(screen.queryByText(/内核已重起/)).toBeNull()
  })

  it("有 cell 但快照里没内核 → 顶上「内核已重起…」", () => {
    render(<NotebookPanel {...基本} kernels={undefined} cells={[cell()]} />)
    expect(screen.getByText(/内核已重起，上面 cell 里的变量已经不在了/)).toBeTruthy()
    expect(screen.queryByText("这段对话还没有内核")).toBeNull()
  })

  it("只有起失败的 error cell（没输出）、没内核 → **不**说「内核已重起」：它压根没起过（2026-08-27 探针抓到的）", () => {
    render(<NotebookPanel {...基本} kernels={undefined} cells={[{ ...cell(), status: "error", outputs: [] }]} />)
    expect(screen.queryByText(/内核已重起/)).toBeNull()
  })

  it("有 cell 且内核全退出 → 同样提示；还有一台活着就不提", () => {
    const { rerender } = render(
      <NotebookPanel {...基本} kernels={[{ language: "python", state: "exited" }]} cells={[cell()]} />,
    )
    expect(screen.getByText(/内核已重起/)).toBeTruthy()
    rerender(
      <NotebookPanel
        {...基本}
        kernels={[
          { language: "python", state: "exited" },
          { language: "R", state: "idle" },
        ]}
        cells={[cell()]}
      />,
    )
    expect(screen.queryByText(/内核已重起/)).toBeNull()
  })

  it("kernels 为空表等同缺省：没 cell 时提示「还没有内核」，有 cell 时提示「内核已重起」", () => {
    const { rerender } = render(<NotebookPanel {...基本} kernels={[]} cells={[]} />)
    expect(screen.getByText("这段对话还没有内核")).toBeTruthy()
    rerender(<NotebookPanel {...基本} kernels={[]} cells={[cell()]} />)
    expect(screen.getByText(/内核已重起/)).toBeTruthy()
    expect(screen.queryByText("这段对话还没有内核")).toBeNull()
  })

  it("远端会话且两门都没配 → 整格是解释器选择器，带服务器名，不画输入框（远程内核，2026-09-03）", () => {
    // 「远端会话的内核还没做」那句 2026-09-03 作废了：内核现在**在服务器上**起，缺的只是解释器路径
    render(
      <NotebookPanel
        {...基本}
        sessionKind="native"
        remoteLabel="gs191"
        remoteInterpreters={{}}
        remoteProbe={async () => ({ python: [], r: [] })}
        onPickRemoteInterpreter={() => {}}
        kernels={undefined}
        cells={[cell()]}
      />,
    )
    expect(screen.getByText(/gs191 上还没选解释器/).textContent).toContain("gs191")
    expect(screen.queryByRole("textbox")).toBeNull()
  })

  it("非 native 会话 → 整格一句「这种会话没有内核，笔记本不可用」，不画输入框", () => {
    render(<NotebookPanel {...基本} sessionKind="acp" kernels={undefined} cells={[cell()]} />)
    expect(screen.getByText("这种会话没有内核，笔记本不可用")).toBeTruthy()
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(screen.queryByText("x = 1")).toBeNull()
  })

  it("kind: kernel 的独立内核会话**有**内核——不说「没有内核」，说它的输出在对话区的 Console 里", () => {
    render(<NotebookPanel {...基本} sessionKind="kernel" kernels={undefined} cells={[]} />)
    expect(screen.getByText("独立内核会话的输出就在对话区的 Console 里；笔记本只管普通对话")).toBeTruthy()
    expect(screen.queryByText(/这种会话没有内核/)).toBeNull()
    expect(screen.queryByRole("textbox")).toBeNull()
  })
})

describe("NotebookPanel · cell 流", () => {
  it("[n]、语言徽标、谁、代码、输出走 KernelOutputRow", () => {
    render(
      <NotebookPanel
        {...基本}
        kernels={[{ language: "python", state: "idle" }]}
        cells={[
          cell({ n: 1, id: "a", who: "agent", code: "print(1)", outputs: [输出("1")] }),
          cell({ n: 2, id: "b", who: "you", language: "R", code: "x <- 2", status: "running" }),
        ]}
      />,
    )
    expect(screen.getByText("[1]")).toBeTruthy()
    expect(screen.getByText("[2]")).toBeTruthy()
    expect(screen.getByText("agent")).toBeTruthy()
    expect(screen.getByText("你")).toBeTruthy()
    expect(screen.getByText("print(1)")).toBeTruthy()
    expect(screen.getByText("x <- 2")).toBeTruthy()
    expect(screen.getByText("1")).toBeTruthy()
    expect(screen.getByText("运行中")).toBeTruthy()
    expect(screen.getAllByText("Python").length).toBeGreaterThan(0)
    expect(screen.getAllByText("R").length).toBeGreaterThan(0)
  })

  it("被中断的 cell：输出后面跟一句「（已中断）」；普通报错的不带", () => {
    render(
      <NotebookPanel
        {...基本}
        kernels={[]}
        cells={[
          cell({ id: "a", n: 1, status: "error", interrupted: true, outputs: [输出("KeyboardInterrupt")] }),
          cell({ id: "b", n: 2, status: "error" }),
        ]}
      />,
    )
    const 标 = screen.getAllByText("（已中断）")
    expect(标).toHaveLength(1)
    expect(标[0]!.closest(".nb-cell")!.textContent).toContain("KeyboardInterrupt")
    // 复审 I-2：被中断的那格不挂 `nb-cell-error`（红槽说「它错了」）；真报错的照旧挂
    const 停了 = 标[0]!.closest(".nb-cell")!
    expect(停了.classList.contains("nb-cell-error")).toBe(false)
    expect(停了.classList.contains("nb-cell-interrupted")).toBe(true)
    expect(screen.getByText("[2]").closest(".nb-cell")!.classList.contains("nb-cell-error")).toBe(true)
  })

  it("cell 流套在贴底滚动容器里（.nb-cells > .nb-cells-inner）——滚动行为本身归库管", () => {
    const { container } = render(<NotebookPanel {...基本} kernels={[]} cells={[cell()]} />)
    const 外 = container.querySelector(".nb-cells")
    expect(外).toBeTruthy()
    expect(外!.querySelector(".nb-cells-inner")).toBeTruthy()
    expect(外!.querySelector(".nb-cell")).toBeTruthy()
  })

  it("孤儿 cell 显示「（未记录代码）」；语言不明就写「语言未知」，不猜", () => {
    render(
      <NotebookPanel
        {...基本}
        kernels={[]}
        cells={[cell({ orphan: true, code: "", languageKnown: false, language: undefined, outputs: [输出("hi")] })]}
      />,
    )
    expect(screen.getByText("（未记录代码）")).toBeTruthy()
    expect(screen.getByText("语言未知")).toBeTruthy()
    expect(screen.getByText("hi")).toBeTruthy()
  })
})

describe("NotebookPanel · 输入框", () => {
  it("语言缺省跟最近一个语言已知的 cell；没有 cell 就 Python", () => {
    const { rerender } = render(<NotebookPanel {...基本} kernels={[]} cells={[]} />)
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("python")
    rerender(<NotebookPanel {...基本} kernels={[]} cells={[cell({ language: "R" })]} />)
    // 重挂：面板状态按会话 key 重挂，这里模拟新挂一次
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("python")
    rerender(<div />)
    rerender(<NotebookPanel {...基本} kernels={[]} cells={[cell({ language: "R" })]} />)
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("R")
  })

  it("⌘↩ 调 onRun(language, code) 一次；Shift↩ 不跑", async () => {
    const onRun = vi.fn(async () => {})
    render(<NotebookPanel {...基本} kernels={[]} cells={[]} onRun={onRun} />)
    const box = screen.getByRole("textbox")
    fireEvent.change(box, { target: { value: "y = 2" } })
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true })
    expect(onRun).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter", metaKey: true })
    })
    expect(onRun).toHaveBeenCalledTimes(1)
    expect(onRun).toHaveBeenCalledWith("python", "y = 2")
    // 跑成功后草稿清空
    expect((box as HTMLTextAreaElement).value).toBe("")
  })

  it("输入法组合中（isComposing）的 ⌘↩ 不跑——那是在选字", () => {
    const onRun = vi.fn(async () => {})
    render(<NotebookPanel {...基本} kernels={[]} cells={[]} onRun={onRun} />)
    const box = screen.getByRole("textbox")
    fireEvent.change(box, { target: { value: "y = 2" } })
    const ev = new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true, cancelable: true })
    Object.defineProperty(ev, "isComposing", { value: true })
    act(() => {
      box.dispatchEvent(ev)
    })
    fireEvent.compositionStart(box)
    fireEvent.keyDown(box, { key: "Enter", keyCode: 229, ctrlKey: true })
    fireEvent.compositionEnd(box)
    expect(onRun).not.toHaveBeenCalled()
  })

  it("点「跑」也行；空白不跑", async () => {
    const onRun = vi.fn(async () => {})
    render(<NotebookPanel {...基本} kernels={[]} cells={[]} onRun={onRun} />)
    fireEvent.click(screen.getByRole("button", { name: "跑" }))
    expect(onRun).not.toHaveBeenCalled()
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "1+1" } })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "跑" }))
    })
    expect(onRun).toHaveBeenCalledWith("python", "1+1")
  })

  it("运行期间禁用并显示「运行中…」", () => {
    render(<NotebookPanel {...基本} kernels={[]} cells={[]} running={true} />)
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).disabled).toBe(true)
    expect(screen.getByText("运行中…")).toBeTruthy()
  })

  it("onRun reject → 红字，草稿仍在；外面传的 error 也显示", async () => {
    const onRun = vi.fn(async () => {
      throw new Error("内核没起来")
    })
    const { rerender } = render(<NotebookPanel {...基本} kernels={[]} cells={[]} onRun={onRun} />)
    const box = screen.getByRole("textbox")
    fireEvent.change(box, { target: { value: "z = 3" } })
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter", ctrlKey: true })
    })
    expect(screen.getByText("内核没起来")).toBeTruthy()
    expect((box as HTMLTextAreaElement).value).toBe("z = 3")
    rerender(<NotebookPanel {...基本} kernels={[]} cells={[]} onRun={onRun} error="还没配 R 的解释器路径" />)
    expect(screen.getByText("还没配 R 的解释器路径")).toBeTruthy()
  })

  it("常驻小字「会记进对话，agent 下一轮知道」", () => {
    render(<NotebookPanel {...基本} kernels={[]} cells={[]} />)
    expect(screen.getByText("会记进对话，agent 下一轮知道")).toBeTruthy()
  })
})

/**
 * 导出（2026-08-27，fix-notebook）：两颗按钮只在有 cell 且给了 `onExport` 时才画；
 * 结果是浮出提示（`role="status"`），成功带路径、失败红边。
 */
describe("NotebookPanel · 导出", () => {
  it("没有 cell → 没有导出按钮；有 cell → 「导出 .ipynb」「导出 .md」两颗", () => {
    const onExport = vi.fn(async () => ({ path: "/w/docs/x.ipynb", cells: 1 }))
    const { rerender } = render(<NotebookPanel {...基本} kernels={undefined} cells={[]} onExport={onExport} />)
    expect(screen.queryByRole("button", { name: "导出 .ipynb" })).toBeNull()
    rerender(<NotebookPanel {...基本} kernels={undefined} cells={[cell()]} onExport={onExport} />)
    expect(screen.getByRole("button", { name: "导出 .ipynb" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "导出 .md" })).toBeTruthy()
  })

  it("点「导出 .md」→ onExport('md')；成功后浮出「已导出 N 个 cell 到 路径」", async () => {
    const onExport = vi.fn(async () => ({ path: "/w/docs/笔记本-x.md", cells: 3 }))
    render(<NotebookPanel {...基本} kernels={undefined} cells={[cell()]} onExport={onExport} />)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "导出 .md" }))
    })
    expect(onExport).toHaveBeenCalledWith("md")
    const 提示 = await screen.findByRole("status")
    expect(提示.textContent).toBe("已导出 3 个 cell 到 /w/docs/笔记本-x.md")
    expect(提示.className).not.toContain("bad")
  })

  it("失败 → 红边提示「导不了：…」", async () => {
    const onExport = vi.fn(async () => { throw new Error("EACCES") })
    render(<NotebookPanel {...基本} kernels={undefined} cells={[cell()]} onExport={onExport} />)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "导出 .ipynb" }))
    })
    const 提示 = await screen.findByRole("status")
    expect(提示.textContent).toBe("导不了：EACCES")
    expect(提示.className).toContain("bad")
  })
})

describe("NotebookPanel · 远端（远程内核，2026-09-03）", () => {
  it.each([false, true])("只有 R 时输入提示、语言选择和实际运行都用 R（首次配置 %s）", async (firstSetup) => {
    const onRun = vi.fn(async () => {})
    const panel = (interpreters: { r?: string; python?: string }) => (
      <NotebookPanel {...基本} remoteLabel="remote" remoteInterpreters={interpreters} onRun={onRun} cells={[]} kernels={[]} />
    )
    const r = { r: "/srv/bin/R" }
    const { rerender } = render(panel(firstSetup ? {} : r))
    if (firstSetup) {
      expect(screen.queryByRole("textbox", { name:"要跑的代码" })).toBeNull()
      rerender(panel(r))
    }
    expect(screen.getByText("使用 R 内核运行代码")).toBeTruthy()
    const language = screen.getByRole("combobox", { name:"语言" }) as HTMLSelectElement
    const input = screen.getByRole("textbox", { name:"要跑的代码" })
    expect(language.value).toBe("R")
    expect(input.getAttribute("placeholder")).toBe("R 代码")
    fireEvent.change(input, { target: { value:"x <- 2" } })
    await act(async () => { fireEvent.click(screen.getByRole("button", { name:"跑" })) })
    expect(onRun).toHaveBeenCalledWith("R", "x <- 2")
    rerender(panel({ ...r, python:"/srv/bin/python" }))
    expect(language.value).toBe("R")
    fireEvent.change(language, { target: { value:"python" } })
    rerender(panel({ ...r, python:"/srv/other/python" }))
    expect(language.value).toBe("python")
  })

  it("两门都没配：整格是选择器，没有输入框；挂上时自动探一次", async () => {
    const 探 = vi.fn(async () => ({
      python: [{ path: "/srv/bio/bin/python", source: "PATH" as const, version: "3.11.9", kernelPackage: "present" as const }],
      r: [],
    }))
    render(
      <NotebookPanel
        {...基本}
        sessionKind="native"
        remoteLabel="genek"
        remoteInterpreters={{}}
        remoteProbe={探}
        onPickRemoteInterpreter={() => {}}
        kernels={undefined}
        cells={[]}
      />,
    )
    expect(screen.getByText(/genek 上还没选/)).toBeTruthy()
    expect(screen.queryByRole("textbox")).toBeNull()
    await waitFor(() => expect(探).toHaveBeenCalledTimes(1))
    expect(await screen.findByText("/srv/bio/bin/python")).toBeTruthy()
  })

  /**
   * **只差一门时不自动探**（审查 2026-09-04 #6）。已经配好 Python、只差 R 的人多半
   * 根本不用 R，而这一格每次挂上（换会话、切回坞）都会去连一趟 SSH 跑十几条命令——
   * 那是为一个没人要的答案反复花几秒。折叠起来那格里的「检测」按钮留着，要的人点开就有。
   */
  it("配了 Python：正常面板，胶囊带服务器名；R 那格只是一行提示 + 探测，**挂上时不自动探**", async () => {
    const 探 = vi.fn(async () => ({ python: [], r: [] }))
    render(
      <NotebookPanel
        {...基本}
        sessionKind="native"
        remoteLabel="genek"
        remoteInterpreters={{ python: "/srv/python" }}
        remoteProbe={探}
        onPickRemoteInterpreter={() => {}}
        kernels={[{ language: "python", state: "idle" }]}
        cells={[]}
      />,
    )
    expect(screen.getByText("Python · genek · 空闲")).toBeTruthy()
    expect(screen.getByRole("textbox")).toBeTruthy()
    expect(screen.getByText(/R 还没在 genek 上选/)).toBeTruthy()
    // 挂上之后让 effect 都跑完，再看它有没有偷偷出去问一趟
    await act(async () => {
      await Promise.resolve()
    })
    expect(探).not.toHaveBeenCalled()
  })

  it("非 native 的远端会话：说「这种会话没有内核」，不画选择器、**也不去探**（探测要走一趟 SSH）", () => {
    const 探 = vi.fn(async () => ({ python: [], r: [] }))
    render(
      <NotebookPanel
        {...基本}
        sessionKind="kernel"
        remoteLabel="genek"
        remoteInterpreters={{}}
        remoteProbe={探}
        onPickRemoteInterpreter={() => {}}
        kernels={undefined}
        cells={[]}
      />,
    )
    expect(screen.getByText("独立内核会话的输出就在对话区的 Console 里；笔记本只管普通对话")).toBeTruthy()
    expect(screen.queryByText(/genek 上还没选/)).toBeNull()
    expect(探).not.toHaveBeenCalled()
  })

  it("本机会话一切如旧：胶囊不带服务器名", () => {
    render(<NotebookPanel {...基本} sessionKind="native" kernels={[{ language: "python", state: "idle" }]} cells={[]} />)
    expect(screen.getByText("Python · 空闲")).toBeTruthy()
  })
})
