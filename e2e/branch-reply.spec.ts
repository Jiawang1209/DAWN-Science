import { test, expect, CANNED_REPLY, 开一段临时会话, 在项目里开会话, 进坞 } from "./fixtures.js"

test("主会话和坞内回复的复制与分支按钮紧邻，点击区域互不重叠", async ({ dawn }, info) => {
  const { page } = dawn
  await 在项目里开会话(page)
  for (const side of [false, true]) {
    const panel = page.locator(side ? "aside.right-dock" : "main.main")
    if (side) {
      await 进坞(page, "对话")
      await panel.getByRole("button", { name: "另开一段", exact: true }).click()
      await panel.locator(".side-chat-head").waitFor()
    }
    const input = panel.getByPlaceholder(/输入问题/)
    await input.fill("核对样地分组")
    await input.press("Enter")
    const row = panel.locator(".turn.agent .turn-actions").last()
    const copy = row.getByRole("button", { name: "复制这段回答" })
    const branch = row.getByRole("button", { name: "分支到新聊天" })
    await expect(branch).toBeVisible()
    await page.mouse.move(0, 0)
    await row.screenshot({ path: info.outputPath(side ? "dock.png" : "main.png") })
    const a = (await copy.boundingBox())!
    const b = (await branch.boundingBox())!
    expect(a.width).toBeGreaterThanOrEqual(26)
    expect(b.width).toBe(a.width)
    expect(b.y).toBe(a.y)
    expect.soft(b.x - a.x - a.width).toBeCloseTo(0, 1)
  }
})

test("从相同回答中的第二条分支，模型只收到前两轮，原会话和草稿保留", async ({ dawn }, info) => {
  const { page } = dawn
  await page.setViewportSize({ width: 1360, height: 1150 })
  await 开一段临时会话(page)
  const main = page.locator("main.main")
  const box = main.locator("textarea.composer-field")
  const branch = main.getByRole("button", { name: "分支到新聊天", exact: true })
  const send = async (text: string, count: number) => {
    await box.fill(text)
    await box.press("Enter")
    await expect(main.locator(".turn.agent").last()).toContainText(CANNED_REPLY)
    await expect(branch).toHaveCount(count, { timeout: 8000 })
  }
  await send("检查样品分组", 1)
  await send("核对第二组", 2)
  await send("仅在原会话中保留第三轮", 3)
  await box.fill("原会话草稿")
  // 等第三轮的平滑滚动结束，避免悬浮期间第二轮按钮从指针下移走。
  await expect.poll(() => main.locator(".turns > div").first().evaluate(
    el => el.scrollHeight - el.clientHeight - el.scrollTop,
  )).toBeLessThanOrEqual(1)
  await branch.nth(1).hover()
  await expect(page.getByRole("tooltip")).toHaveText("分支到新聊天", { timeout: 2500 })
  await page.screenshot({ path: info.outputPath("branch.png") })
  await branch.nth(1).click()
  await expect(page.locator(".session-list .sess-item")).toHaveCount(2)
  await expect(branch).toHaveCount(2)
  await expect(main.locator(".turn.user")).toHaveCount(2)
  await expect(main.locator(".turns")).not.toContainText("第三轮")
  await expect(box).toHaveValue("")
  await send("从分支单独继续分析", 3)
  const requests = dawn.requests as {body?: { messages?: { role: string; content: unknown }[] }}[]
  const context = requests.find(r => JSON.stringify(r.body?.messages ?? []).includes("从分支单独继续分析"))?.body?.messages
  expect(JSON.stringify(context)).toContain("检查样品分组")
  expect(JSON.stringify(context)).toContain("核对第二组")
  expect(context?.filter(m => m.role === "assistant" && JSON.stringify(m.content).includes(CANNED_REPLY))).toHaveLength(2)
  expect(JSON.stringify(context)).not.toContain("第三轮")
  // Branch again from the restored first answer, whose display ID is now different.
  await branch.first().click()
  await expect(page.locator(".session-list .sess-item")).toHaveCount(3)
  await expect(branch).toHaveCount(1)
  await expect(main.locator(".turns")).not.toContainText("核对第二组")
  await page.locator(".session-list .sess-item").filter({ hasText: "检查样品分组" }).last().click()
  await expect(main.locator(".turns")).toContainText("仅在原会话中保留第三轮")
  await expect(main.locator(".turns")).not.toContainText("从分支单独继续分析")
  await expect(box).toHaveValue("原会话草稿")
})

test("重启后从历史回复分支，重开分支也不会带回后续消息", async ({ dawn }) => {
  let page = dawn.page
  await 开一段临时会话(page, "重启前的首轮")
  const branch = () => page.getByRole("button", { name: "分支到新聊天", exact: true })
  await expect(branch()).toHaveCount(1)
  const input = page.locator("textarea.composer-field")
  await input.fill("仅保留在旧会话的内容")
  await input.press("Enter")
  await expect(branch()).toHaveCount(2)
  page = await dawn.重开()
  const rows = () => page.locator(".session-list .sess-item .row")
  await rows().first().click()
  await expect(branch()).toHaveCount(2)
  await branch().first().click()
  await expect(rows()).toHaveCount(2)
  await expect(branch()).toHaveCount(1)
  page = await dawn.重开()
  await rows().first().click()
  await expect(page.locator(".turns")).toContainText("重启前的首轮")
  await expect(branch()).toHaveCount(1)
  await expect(page.locator(".turns")).not.toContainText("仅保留在旧会话的内容")
})

test.describe("分支沿用原会话的运行环境", () => {
  test.use({ dawnOptions: { fakeSsh: true } })

  for (const remote of [false, true]) {
    test(remote ? "分支保留服务器和远端工作目录" : "分支留在同一个本地项目下", async ({ dawn }) => {
      const { page } = dawn
      const group = page.locator(remote ? ".remote-row" : ".proj-list .proj-item").first()
      if (remote) {
        await page.getByRole("button", { name: /添加服务器/ }).click()
        await page.locator("#conn-host").fill("fake.example")
        await page.locator("#conn-user").fill("dawn")
        await page.locator("#conn-label").fill("分支测试服务器")
        await page.locator("#conn-secret").fill("dawn")
        await page.getByRole("button", { name: "保存并连接", exact: true }).click()
        await group.getByRole("button", { name: "新建远端任务" }).click()
        await page.getByRole("button", { name: "开始对话", exact: true }).click()
        await expect(page.locator(".conv-remote")).toBeVisible()
      } else {
        await 在项目里开会话(page)
      }
      const main = page.locator("main.main")
      const box = main.locator("textarea.composer-field")
      const branch = main.getByRole("button", { name: "分支到新聊天", exact: true })
      await box.fill("保留在当前环境")
      await box.press("Enter")
      await expect(branch).toHaveCount(1)
      const source = await main.locator(".conversation").getAttribute("data-quote-session-id")
      expect(source).toBeTruthy()
      await branch.click()
      await expect(group.locator(".sess-item")).toHaveCount(2)
      await expect(main.locator(".conversation")).not.toHaveAttribute("data-quote-session-id", source!)
      await expect(main.locator(".turn.agent")).toContainText(CANNED_REPLY)
      if (remote) await expect(page.locator(".conv-remote")).toHaveAttribute("title", /分支测试服务器.*:\/home\/dawn/)
      await box.fill("继续分析")
      await box.press("Enter")
      await expect(branch).toHaveCount(2)
    })
  }
})
