/**
 * 工具调用行（Task 3.1 · R5，返工 R 的收尾）。
 *
 * **数据通路在 R4 就建好了，但一条测试都没有。**
 * `grep -rn "tool" tests/ui/*.tsx` 在写这份文件之前返回空——
 * 也就是说「界面能不能让人看见 agent 在干什么」从来没被验证过。
 * 这与本项目已经犯过五次的那类缺陷同源：**内部模型完整，用户可见的那一端没人看。**
 *
 * 这里验四件事，后三件当前实现都做不到：
 *   1. 名称与 running/ok/error 状态可见
 *   2. **长结果默认折叠** —— 否则一次 `bash` 的输出能把整个对话区淹掉
 *   3. **截断必须出声，且说清省了多少** —— 规格 7.5，且 Rho 的每个预览字段
 *      都配一个 `*_truncated` 布尔，不靠一个省略号暗示
 *   4. **error 即使没有 result 也必须说明失败了** —— 失败静默是最坏的一种
 */
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { ConversationView } from "../../src/ui/views.js"
import type { SessionSummary, TranscriptItem } from "../../src/protocol/index.js"

const session: SessionSummary = {
  sessionId: "s1",
  projectId: "p1",
  agentId: "ds-chat",
  kind: "native",
  pinned: false,
  sortOrder: 1,
  state: "alive",
  createdAt: "2026-08-08T00:00:00Z",
}

const tool = (over: Partial<Extract<TranscriptItem, { type: "tool" }>> = {}) =>
  ({
    type: "tool",
    id: "t1",
    name: "bash",
    input: { command: "ls -la" },
    status: "ok",
    ...over,
  }) as TranscriptItem

/**
 * 渲染，**并把工具行展开**。
 *
 * 2026-08-10 工具调用改成默认折叠（作者要「像 codex / claude 那样可折叠」）。
 * 这份文件里的断言绝大多数验的是**正文里的措辞**——截断有没有出声、
 * 全文去处在不在、字节怎么写——那些与折不折叠无关。
 *
 * 所以在这里统一展开，**七条断言的意图一个字都不用改**。
 * 折叠规则本身（默认折叠、报错默认展开）在 `tool-collapse.test.tsx` 里单独盯。
 */
const show = (items: TranscriptItem[]) => {
  const r = render(<ConversationView session={session} items={items} onSend={() => {}} />)
  // **只展开还没展开的**：报错那些默认就是展开的，再点一下会把它们收起来
  for (const head of r.container.querySelectorAll('.tool-head[aria-expanded="false"]')) {
    fireEvent.click(head)
  }
  return r
}

describe("工具调用行 · 名称与状态", () => {
  it("显示工具名", () => {
    show([tool()])
    expect(screen.getByText(/bash/)).toBeTruthy()
  })

  it("显示入参摘要", () => {
    show([tool()])
    expect(screen.getByText("ls -la")).toBeTruthy()
  })

  it("展开脚本时只给代码编号，参数和输出保留原样", () => {
    const code = "x <- 2\n\nprint(x)"
    const { container } = show([tool({ name: "run_code", input: { language: "r", code }, result: "[1] 2" })])
    expect(container.querySelector(".tool-script")?.textContent).toBe(code)
    expect(container.querySelectorAll(".dawn-code-line")).toHaveLength(3)
    expect(container.querySelector(".tool-input:not(.tool-script)")?.textContent).toBe('{"language":"r"}')
    expect(container.querySelector(".tool-result")?.textContent).toBe("[1] 2")
  })

  it("running 时不显示结果区 —— 还没有结果就别造一个空框", () => {
    const { container } = show([tool({ status: "running", result: undefined })])
    expect(container.querySelector(".tool-result")).toBeNull()
  })

  it("三种状态各自可辨识 —— 不能只靠颜色（DESIGN.md：no meaning by color alone）", () => {
    for (const status of ["running", "ok", "error"] as const) {
      const { container, unmount } = show([tool({ status, result: "x" })])
      const row = container.querySelector(".tool")
      // 状态必须以文本形式出现在无障碍树里，而不只是一个 class
      expect(row?.getAttribute("data-status")).toBe(status)
      expect(row?.textContent).toMatch(/执行中|成功|失败/)
      unmount()
    }
  })

  it("被停下的那一步写「已中断」，不写「失败」（调整方向，2026-09-25）", () => {
    const { container } = show([tool({ status: "error", interrupted: true, result: "Command aborted" })])
    const row = container.querySelector(".tool")
    expect(row?.getAttribute("data-interrupted")).toBe("true")
    expect(row?.querySelector(".tool-status")?.textContent).toBe("已中断")
  })

  it("**已中断长得也不像失败**（复审 I-2）：不挂 error 类、不自己弹开、没有「失败了」那句", () => {
    // 不走 `show`：它会把收着的点开，而这条要验的正是「没自己弹开」
    const { container, rerender } = render(
      <ConversationView session={session} items={[tool({ status: "error", interrupted: true })]} onSend={() => {}} />,
    )
    const row = () => container.querySelector(".tool")!
    expect(row().classList.contains("error"), "挂着 .error 就会画红线、写红字——对错固定红绿，它没错").toBe(false)
    expect(row().classList.contains("interrupted")).toBe(true)
    expect(container.querySelector(".tool.error")).toBeNull()
    expect(row().querySelector(".tool-head")?.getAttribute("aria-expanded"), "报错才自己弹开，被停下的不弹").toBe("false")

    // 跑着跑着被停下（真实的路：先 running 再结束）：同样不弹开
    rerender(<ConversationView session={session} items={[tool({ status: "running" })]} onSend={() => {}} />)
    rerender(
      <ConversationView session={session} items={[tool({ status: "error", interrupted: true })]} onSend={() => {}} />,
    )
    expect(row().querySelector(".tool-head")?.getAttribute("aria-expanded")).toBe("false")

    // 点开看：没有结果也不说「失败了但没给原因」
    fireEvent.click(row().querySelector(".tool-head")!)
    expect(screen.queryByText("这次调用失败了，但没有给出原因")).toBeNull()
  })

  it("真失败的照旧：挂 error 类、自己弹开、没有结果就说失败了", () => {
    const { container } = render(
      <ConversationView session={session} items={[tool({ status: "error" })]} onSend={() => {}} />,
    )
    expect(container.querySelector(".tool.error")).not.toBeNull()
    expect(container.querySelector(".tool-head")?.getAttribute("aria-expanded")).toBe("true")
    expect(screen.getByText("这次调用失败了，但没有给出原因")).toBeTruthy()
  })
})

describe("工具调用行 · 长结果默认折叠", () => {
  const long = "行\n".repeat(400)

  it("长结果默认不整个铺开", () => {
    const { container } = show([tool({ result: long })])
    const shown = container.querySelector(".tool-result")?.textContent ?? ""
    // 全量铺开会把对话区淹掉。折叠后展示的内容必须显著短于原文
    expect(shown.length).toBeLessThan(long.length / 2)
  })

  it("有展开入口，展开后能看到全文", () => {
    const { container } = show([tool({ result: long })])
    const toggle = screen.getByRole("button", { name: /展开|全部/ })
    fireEvent.click(toggle)
    const shown = container.querySelector(".tool-result")?.textContent ?? ""
    expect(shown.length).toBe(long.length)
  })

  it("短结果不加折叠控件 —— 不给不需要的东西加仪式", () => {
    show([tool({ result: "ok" })])
    expect(screen.queryByRole("button", { name: /展开|全部/ })).toBeNull()
  })
})

describe("工具调用行 · 截断必须出声", () => {
  it("折叠时说清还有多少没显示，而不只是一个省略号", () => {
    const { container } = show([tool({ result: "行\n".repeat(400) })])
    // 规格 7.5：不许静默截断。省略号不构成说明——要给出数量
    expect(container.textContent).toMatch(/还有\s*\d+/)
  })

  it("超长入参摘要同样出声", () => {
    const input = { note: "长".repeat(5000) }
    const { container } = show([tool({ input })])
    expect(container.querySelector(".tool-input")?.textContent ?? "").toMatch(/…$/)
    expect(container.textContent).toMatch(/入参已截断|已截断/)
  })
})

describe("工具调用行 · 失败不许静默", () => {
  it("error 且没有 result 时，仍然说明它失败了", () => {
    const { container } = show([tool({ status: "error", result: undefined })])
    // 当前实现在这种情况下什么都不渲染 —— 界面上看不出发生过失败
    expect(container.textContent).toMatch(/失败/)
    expect(container.textContent).toMatch(/没有给出原因|未提供原因/)
  })

  it("error 带 result 时把原因显示出来", () => {
    const { container } = show([tool({ status: "error", result: "command not found: qq" })])
    expect(container.textContent).toContain("command not found: qq")
  })
})

describe("工具调用行 · 截断的证据要显示出来", () => {
  // **这一组是 R2 的验收。** 修复前 runtime 层砍掉 2000 字符之后的内容且不留痕迹，
  // 界面却在说「还有 N 行」——那个数是对残缺品数出来的。
  it("截断时说清原始大小", () => {
    const { container } = show([tool({ result: "头…尾", resultTruncated: true, resultBytes: 5_242_880 })])
    expect(container.textContent).toMatch(/5\.0 MB/)
    expect(container.textContent).toMatch(/已截断/)
  })

  it("给出全文去处", () => {
    const { container } = show([
      tool({ result: "头…尾", resultTruncated: true, resultBytes: 99_999, fullOutputPath: "/s/tool-output/bash-1.txt" }),
    ])
    expect(container.textContent).toContain("/s/tool-output/bash-1.txt")
  })

  it("**写盘失败时更要说清楚** —— 内容真的丢了", () => {
    const { container } = show([tool({ result: "头…尾", resultTruncated: true, resultBytes: 99_999 })])
    expect(container.textContent).toMatch(/未能保存全文/)
  })

  it("没截断时不出现这一行 —— 不给不需要的东西加噪音", () => {
    const { container } = show([tool({ result: "短", resultTruncated: false, resultBytes: 3 })])
    expect(container.querySelector(".tool-spill")).toBeNull()
  })

  it("小于 1 KB 用字节 —— 「0.0 KB」会让人以为什么都没有", () => {
    const { container } = show([tool({ result: "x", resultTruncated: true, resultBytes: 512 })])
    expect(container.textContent).toMatch(/512 字节/)
  })
})

/**
 * 「已经跑了多久」（②-B · R2）。
 *
 * 作者：*「可以，不设默认超时，但把『已经跑了多久』显示出来，中止交给你按。」*
 * 这两句是**成对的**：不设超时意味着「还在跑」与「卡死了」在界面上长得一样，
 * 而人要按的那个「停止」不该是一次没有依据的赌。
 */
describe("工具调用行 · 跑了多久", () => {
  const 秒 = 1000

  it("running 时报「已跑 …」", () => {
    const t0 = Date.now() - 75 * 秒
    const { container } = show([tool({ status: "running", result: undefined, startedAt: t0 })])
    const el = container.querySelector(".tool-elapsed")
    expect(el?.textContent).toMatch(/^已跑 1 分 1[45] 秒$/)
  })

  it("跑完之后**停表**，用 endedAt 而不是现在", () => {
    const t0 = Date.now() - 3600 * 秒
    const { container } = show([tool({ status: "ok", startedAt: t0, endedAt: t0 + 12 * 秒 })])
    expect(container.querySelector(".tool-elapsed")?.textContent).toBe("12 秒")
  })

  it.each(["ok", "error"] as const)("%s 的历史调用缺少结束时刻时不编造耗时", (status) => {
    const { container } = show([tool({ status, startedAt: Date.now() - 3600 * 秒 })])
    expect(container.querySelector(".tool-elapsed")).toBeNull()
  })

  it("**没有开始时刻就什么都不说** —— 拿「现在」冒充会说出「0 秒」", () => {
    const { container } = show([tool({ status: "running", result: undefined })])
    expect(container.querySelector(".tool-elapsed")).toBeNull()
  })

  it("一秒以内不显示 —— 那个数除了闪之外不提供判断依据", () => {
    const t0 = Date.now()
    const { container } = show([tool({ status: "ok", startedAt: t0, endedAt: t0 + 200 })])
    expect(container.querySelector(".tool-elapsed")).toBeNull()
  })

  it("**折叠着也看得见** —— 一条在跑的命令正是不该点开才知道的那种", () => {
    const t0 = Date.now() - 30 * 秒
    const r = render(
      <ConversationView
        session={session}
        items={[tool({ status: "running", result: undefined, startedAt: t0 })]}
        onSend={() => {}}
      />,
    )
    expect(r.container.querySelector('.tool-head[aria-expanded="false"]')).toBeTruthy()
    expect(r.container.querySelector(".tool-elapsed")?.textContent).toContain("已跑")
  })
})

describe("工具结果里的回车进度条（2026-09-25 审查跟进）", () => {
  it("tqdm 只画最后一帧、颜色码不以文字出现；复制出来的与画出来的一致", () => {
    const 结果 =
      "\x1b[32mtraining\x1b[0m\n" +
      "\r  0%|          | 0/10" +
      "\r 50%|█████     | 5/10" +
      "\r100%|██████████| 10/10\n" +
      "done"
    const { container } = show([tool({ result: 结果 })])
    const 画 = container.querySelector(".tool-result")!.textContent
    expect(画).toBe("training\n100%|██████████| 10/10\ndone")

    const 写 = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, "clipboard", { value: { writeText: 写 }, configurable: true })
    fireEvent.click(screen.getByRole("button", { name: "复制这段输出" }))
    expect(写).toHaveBeenCalledWith(画)
  })
})
