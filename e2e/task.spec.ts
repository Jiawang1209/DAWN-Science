/** 新建任务先确认位置。本地不选文件夹时，首次发送消息才创建普通对话。 */
import { test, expect } from "./fixtures.js"

test("新建本地任务不选文件夹，发送前不创建会话", async ({ dawn }) => {
  const { page } = dawn

  // 先聊一段，好让侧栏上有东西、主区在对话里
  await page.getByPlaceholder(/输入问题/).fill("第一段")
  await page.getByRole("button", { name: "发送", exact: true }).click()
  await expect(page.locator(".turns").getByText("第一段")).toBeVisible({ timeout: 30_000 })
  await expect(page.locator(".sidebar .sess-item")).toHaveCount(1)

  await page.getByRole("button", { name: "新建任务" }).click()
  await page.getByRole("button", { name: "开始对话", exact: true }).click()

  // 回到那个画面：起手卡片 + 能直接打字的输入卡
  await expect(page.locator(".welcome")).toBeVisible()
  await expect(page.getByPlaceholder(/输入问题/)).toBeVisible()
  // **一条都没多**：还没开口，就还没有这段对话
  await expect(page.locator(".sidebar .sess-item")).toHaveCount(1)
})

test("**直接开口 → 归「会话」栏**", async ({ dawn }) => {
  const { page } = dawn
  await page.getByPlaceholder(/输入问题/).fill("你好")
  await page.getByRole("button", { name: "发送", exact: true }).click()
  await expect(page.locator(".turns").getByText("你好")).toBeVisible({ timeout: 30_000 })

  await expect(page.locator(".sidebar .sess-item")).toHaveCount(1)
  const 分区 = await page.locator(".sidebar .side-section").allTextContents()
  expect(分区.some((t) => t.startsWith("会话"))).toBe(true)
  expect(分区.some((t) => t.startsWith("项目"))).toBe(false)
  // 写权那条路也要通——它此前在四个地方各写了一遍，漏一个就是「点了没反应」
  await expect(page.getByText(/写入被拒/)).toHaveCount(0)
})

/**
 * **应用名点一下也回初始画面**（作者提）。
 *
 * 与侧栏那颗「新建任务」是**同一个动作**——
 * 一个动作可以有多个入口，但它们调用同一份实现、同一份状态。
 */
test("应用名与侧栏共用新建任务入口，默认选择本地项目", async ({ dawn }) => {
  const { page } = dawn
  await page.getByPlaceholder(/输入问题/).fill("先说一句")
  await page.getByRole("button", { name: "发送", exact: true }).click()
  await expect(page.locator(".turns").getByText("先说一句")).toBeVisible({ timeout: 30_000 })

  await page.getByRole("button", { name: "DAWN Science" }).click()
  await page.getByRole("button", { name: "开始对话", exact: true }).click()
  await expect(page.locator(".welcome")).toBeVisible()
  await expect(page.locator(".sidebar .sess-item")).toHaveCount(1)
})
