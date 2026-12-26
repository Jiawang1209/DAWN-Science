import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { AgentMarkdown } from "../../src/ui/markdown.js"

const lines = (node: ParentNode) => Array.from(node.querySelectorAll<HTMLElement>(".dawn-code-line"), el => el.dataset.line)

describe("Markdown 代码块行号", () => {
  it("只标注代码块，标题、正文、列表、引用、行内代码、公式和表格保持原样", () => {
    const text = [
      "## 数据核查", "", "样本 **总计**", "有效样本 8 个", "",
      "- 检查单位", "  - 统一到米", "- 复核", "", "> 单独保留", "",
      "| 样地 | 数量 |", "| --- | ---: |", "| `A` | 8 |", "",
      "```r", "x <- 1", "", "print(x)", "```", "", "结论 $x^2$",
    ].join("\r\n")
    const { container } = render(<AgentMarkdown text={text} streaming={false} />)
    expect(lines(container)).toEqual(["1", "2", "3"])
    expect(lines(container.querySelector("pre code")!)).toEqual(lines(container))
    expect(container.querySelector("p")?.textContent).toBe("样本 总计\n有效样本 8 个")
    expect(container.querySelectorAll("th")).toHaveLength(2)
    expect(container.querySelectorAll("td")).toHaveLength(2)
    expect(container.querySelector("td code")?.textContent).toBe("A")
    expect(container.querySelector("math")).toBeTruthy()
  })

  it("流式代码完成后保留空行和可复制的原文，每一段代码从 1 重新计数", () => {
    const text = "说明\n\n```python\nx = 2\n\nprint(x)"
    const view = render(<AgentMarkdown text={text} streaming />)
    expect(lines(view.container)).toEqual(["1", "2", "3"])
    expect(view.container.querySelector("pre code")?.textContent).toBe("x = 2\n\nprint(x)")
    const reply = text + "\n```\n\n**结果**\n\n```\nsecond\nblock\n```"
    view.rerender(<AgentMarkdown text={reply} streaming={false} />)
    const blocks = Array.from(view.container.querySelectorAll("pre code"))
    expect(blocks.map(lines)).toEqual([["1", "2", "3"], ["1", "2"]])
    expect(blocks.map(el => el.textContent)).toEqual(["x = 2\n\nprint(x)", "second\nblock"])
  })
})
