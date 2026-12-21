import { test, expect, 进坞, 在项目里开会话 } from "./fixtures.js"

test.use({ dawnOptions: {
  reply: Array.from({ length: 30 }, (_, n) => "第 " + (n + 1) + " 步的分析记录").join("\n\n"),
  toolCall: [
    { toolName: "write", args: { path: "README.md", content: "修改后的说明\n第二行\n" } },
    { toolName: "write", args: { path: "result.csv", content: "sample,value\nA,1\n" } },
    { toolName: "write", args: { path: "plot.svg", content: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><circle cx="20" cy="20" r="10"/></svg>' } },
    { toolName: "todo_write", args: { todos: ["整理数据", "更新说明"].map(content => ({ content, status: "completed" })) } },
  ],
} })

test("对话和文件树悬停可读差异，滚动消息不移动任务与输入栏", async ({ dawn }) => {
  const { page } = dawn
  await page.setViewportSize({ width: 1400, height: 900 })
  await 在项目里开会话(page)
  await 进坞(page, "文件")
  const tree = page.locator(".right-dock .file-tree")
  await expect(tree).toContainText("README.md")
  await expect(page.locator(".file-preview")).toHaveCount(0)
  const input = page.locator("main.main textarea.composer-field")
  await input.fill("更新说明，保存结果，并列出任务")
  await input.press("Enter")
  const row = page.getByRole("button", { name: "查看本轮差异 README.md" })
  await expect(row).toBeVisible()
  await expect(tree.locator(".tree-row").filter({ hasText: "result.csv" })).toContainText("新建")
  const edited = tree.locator(".tree-row").filter({ hasText: "README.md" })
  await expect(edited).toContainText("+2 −1")
  await expect(page.getByRole("tab", { name: "对话", exact: true })).toBeVisible()
  const tasks = page.locator(".session-progress")
  await expect(tasks).toContainText("2 已完成")
  await expect(input).toBeInViewport()
  const preview = page.locator(".change-hover")
  await edited.hover()
  await expect(preview).toContainText("修改后的说明")
  await expect(preview).toContainText("# e2e 工作区")
  await expect(page.locator(".file-preview")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(preview).toHaveCount(0)
  await row.hover()
  await expect(preview).toContainText("修改后的说明")
  await expect(page.locator(".turn-change-dialog")).toHaveCount(0)
  await row.click()
  await expect(page.locator(".turn-change-dialog")).toContainText("第二行")
  await page.keyboard.press("Escape")
  await page.mouse.move(150, 110)
  await expect(preview).toHaveCount(0)
  const scroller = page.locator("main.main .turns-inner").locator("..")
  const before = await scroller.evaluate(el => el.scrollTop)
  const fixed = async () => Promise.all([tasks, input, tree].map(el => el.boundingBox()))
  const original = await fixed()
  const box = (await scroller.boundingBox())!
  await page.mouse.move(box.x + 24, box.y + 35)
  await page.mouse.wheel(0, -500)
  await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeLessThan(before - 50)
  expect(await fixed()).toEqual(original)
  await edited.click()
  await expect(page.locator(".right-dock .file-preview")).toContainText("修改后的说明")
  await expect(input).toBeInViewport()
  await expect(tasks).toBeInViewport()
  await expect(scroller).toBeInViewport()
})

test("图片与表格文件行同高，缩略图随侧栏预览收起", async ({ dawn }) => {
  const { page } = dawn
  await 在项目里开会话(page)
  const input = page.locator("main.main textarea.composer-field")
  await input.fill("保存结果和图表")
  await input.press("Enter")
  const list = page.getByRole("group", { name: "本轮文件" })
  const plot = list.getByRole("button", { name: "打开产物 plot.svg" })
  const table = list.getByRole("button", { name: "打开产物 result.csv" })
  await plot.hover()
  await expect(list.locator(".result-strip img")).toBeVisible()
  await expect(page.locator(".preview-img")).toHaveCount(0)
  expect((await plot.boundingBox())!.height).toEqual((await table.boundingBox())!.height)
  await plot.click()
  const preview = page.locator(".right-dock .visual-preview .preview-img")
  await expect(preview).toBeVisible()
  await expect.poll(() => preview.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(80)
  await expect(list.locator("img")).toHaveCount(0)
  await expect(input).toBeInViewport()
})
