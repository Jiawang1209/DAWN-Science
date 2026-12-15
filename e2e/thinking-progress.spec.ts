import { test, expect, 开一段临时会话 } from "./fixtures.js"

const 思考 = "第一段首行\n第一段续行\n\n第二段首行\n第二段续行\n\n第三段首行（未完）"

test.describe("思考原文按需展开", () => {
  test.use({ dawnOptions: { thinking: 思考 } })

  test("完成后一键展开完整思考段落", async ({ dawn }) => {
    const { page } = dawn
    await 开一段临时会话(page)
    await page.getByPlaceholder(/输入问题/).fill("请开始思考")
    await page.getByRole("button", { name: "发送", exact: true }).click()
    await expect(page.getByText(/假模型已应答/).last()).toBeVisible({ timeout: 30_000 })

    const 块 = page.locator(".response-process").first()
    await expect(块.locator(".response-process-head .response-process-title")).toHaveText("思考过程")
    if(await 块.locator('.response-process-head').getAttribute('aria-expanded')==='false')await 块.locator('.response-process-head').click()
    await expect(块.locator(".response-thought-text")).toBeVisible()
    await expect(块.locator(".response-thought-text")).toHaveText(思考)

  })

  test("扫光遵守系统减弱动效偏好", async ({ dawn }) => {
    const { page } = dawn
    await 开一段临时会话(page)
    const 读取动画 = () => page.locator(".turns").evaluate((turns) => {
      const preview = document.createElement("span")
      preview.className = "thought-preview sweeping"
      preview.textContent = "测试摘要"
      turns.appendChild(preview)
      const animation = getComputedStyle(preview).animationName
      preview.remove()
      return animation
    })

    expect(await 读取动画()).toBe("thought-preview-sweep")
    await page.emulateMedia({ reducedMotion: "reduce" })
    expect(await 读取动画()).toBe("none")
  })
})
