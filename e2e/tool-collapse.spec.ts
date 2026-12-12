import { showProcessTools } from "./response-actions.js"
/**
 * 工具调用整块可折叠（2026-08-10）。**跑真实构建产物。**
 *
 * 作者：*「dawn-science 回复的时候我会看到很多 Linux 的命令，
 * 这个在 codex 和 claude 里面，都是可以折叠的。」*
 *
 * 统一过程区中，失败状态必须直接可见，展开后可核查命令退出码。
 */
import { test, expect, 开一段临时会话 } from "./fixtures.js"

test.describe("成功的工具调用", () => {
  test.use({
    dawnOptions: {
      toolCall: { toolName: "write", args: { path: "结果.md", content: "# 写好了\n" } },
    },
  })

  test("**默认折叠，且折叠时看得见它做了什么**", async ({ dawn }) => {
    const { page } = dawn
    await 开一段临时会话(page)
    await page.getByPlaceholder(/输入问题/).fill("写一个文件")
    await page.getByRole("button", { name: "发送", exact: true }).click()
    await expect(page.getByText(/假模型已应答/).last()).toBeVisible({ timeout: 30_000 })

    const tool = (await showProcessTools(page)).first()
    await expect(tool).toBeVisible()
    // 折叠着：正文不在
    await expect(tool.locator(".tool-body")).toHaveCount(0)
    await expect(tool.locator(".tool-head")).toHaveAttribute("aria-expanded", "false")
    /**
     * **折叠不等于什么都不说。** 那一行里必须还看得见它做了什么——
     * 一排「write / 完成」而不知道写的是哪个文件，等于把信息藏没了。
     */
    await expect(tool.getByRole("button", { name: "结果.md", exact: true })).toBeVisible()
  })

  test("点一下就展开，再点收起 —— **整行都可点**，不是那个小三角", async ({ dawn }) => {
    const { page } = dawn
    await 开一段临时会话(page)
    await page.getByPlaceholder(/输入问题/).fill("写一个文件")
    await page.getByRole("button", { name: "发送", exact: true }).click()
    await expect(page.getByText(/假模型已应答/).last()).toBeVisible({ timeout: 30_000 })

    const tool = (await showProcessTools(page)).first()
    const head = tool.locator(".tool-head")
    // 点在整行的右半边——只有小三角可点的话这里点不动
    const box = (await head.boundingBox())!
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2)

    await expect(tool.locator(".tool-body")).toBeVisible()
    await expect(head).toHaveAttribute("aria-expanded", "true")

    await head.click()
    await expect(tool.locator(".tool-body")).toHaveCount(0)
  })
})

/**
 * **本机工具真的失败时，界面要说失败**（2026-09-15 查到的真 bug）。
 *
 * **喂给规则的那个
 * `status` 是错的**：pi 把失败放在 `tool_execution_end` 的顶层 `isError`，而 `native.ts` 只读
 * `result.isError`。pi 自带的工具失败是抛异常，结果对象里没有那个字段——于是本机 bash 退出码 3、
 * read 一个不存在的文件，**界面上全是「✓ 成功」**。远端 bash 是我们自己写的工具、把 `isError`
 * 放在结果里，所以作者在服务器上看到的失败是对的，这条只在本机那条路上漏。
 *
 * 单元测试读不出这件事——它得真跑一次 pi 的 bash。
 */
test.describe("本机命令退出码非零", () => {
  test.use({
    dawnOptions: { toolCall: { toolName: "bash", args: { command: "echo 要失败了; exit 3" } } },
  })

  test("**那一行显示失败，展开后看得见退出码**", async ({ dawn }) => {
    const { page } = dawn
    await 开一段临时会话(page)
    await page.getByPlaceholder(/输入问题/).fill("跑一条会失败的")
    await page.getByRole("button", { name: "发送", exact: true }).click()

    const tool = (await showProcessTools(page)).first()
    await expect(tool).toHaveAttribute("data-status", "error", { timeout: 60_000 })
    await expect(tool.locator(".tool-status")).toHaveText("失败")
    await expect(tool.locator(".tool-head")).toHaveAttribute("aria-expanded", "false")
    await tool.locator(".tool-head").click()
    await expect(tool.locator(".tool-head")).toHaveAttribute("aria-expanded", "true")
    await expect(tool.locator(".tool-result")).toContainText("exited with code 3")
  })
})
