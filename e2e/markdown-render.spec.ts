/**
 * agent 回复的 markdown 排版（2026-08-10）。**跑真实构建产物。**
 *
 * 作者：*「回复的 markdown 格式并不美观，要效仿 claude app、codex app、hermes。」*
 *
 * ## 截图之后才看清主因不是间距
 *
 * **代码块的换行整段塌成一行**，而下载／复制／全屏三个按钮裸露地堆在左边。
 * 根因：我们用 `streamdown` 却**从来没有它的样式**——它那套 Tailwind 类
 * 在这个项目里一个都不存在，于是 `flex` / `sticky` / 行的 `display:block` 全失效。
 *
 * 所以这份用例盯的第一件事是**换行还在不在**：那是一眼看不出、
 * 却让代码块彻底没法读的东西。
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { test, expect, 开一段临时会话, 进坞 } from "./fixtures.js"

async function 富回复(page: import("@playwright/test").Page, prompt = "给我一段 markdown") {
  await 开一段临时会话(page)
  const b = page.getByPlaceholder(/输入问题/)
  await expect(b).toBeVisible()
  await b.fill(prompt)
  await b.press("Enter")
  await expect(page.locator(".md table")).toBeVisible({ timeout: 30_000 })
  // The table can arrive before the response finishes streaming. Wait until the
  // code renderer is allowed to highlight and the markdown tree stops changing.
  await expect(page.locator(".thinking")).toHaveCount(0, { timeout: 30_000 })
}

test("**代码块的每一行是一行** —— 塌成一行的代码没法读", async ({ dawn }) => {
  const { page } = dawn
  await 富回复(page)

  const 代码块 = page.locator(".md [data-code-highlighted]").first()
  await 代码块.scrollIntoViewIfNeeded()
  await expect(代码块).toHaveAttribute("data-code-highlighted", "true")
  const 代码 = 代码块.locator("pre")
  await expect(代码).toContainText("import pandas as pd")
  const 文本 = await 代码.innerText()
  expect(文本).toContain("import pandas as pd")
  // **三行就是三行**：塌掉的时候这里会是 1
  expect(文本.trim().split("\n").length).toBe(3)
})

test("代码块有头部：**语言在左、动作在右**", async ({ dawn }) => {
  const { page } = dawn
  await 富回复(page)

  const codeBlock = page.locator(".md [data-code-highlighted]").first()
  await codeBlock.scrollIntoViewIfNeeded()
  await expect(codeBlock).toHaveAttribute("data-code-highlighted", "true")
  const header = codeBlock.locator('[data-streamdown="code-block-header"]')
  await expect(header).toContainText("python")

  const 语言 = (await header.boundingBox())!
  const 动作 = (await page.locator('.md [data-streamdown="code-block-actions"]').boundingBox())!
  // 动作整体在语言名右边——**此前它们竖着堆在左边**
  expect(动作.x).toBeGreaterThan(语言.x + 语言.width / 2)
})

test("长代码滚动时**语言标题与复制操作仍钉在视口上沿**", async ({ dawn }) => {
  const { page } = dawn
  await 富回复(page, "给我一段长代码")

  const codeBlock = page.locator('.md [data-code-highlighted]').first()
  const code = codeBlock.locator("pre")
  await expect(codeBlock).toHaveAttribute("data-code-highlighted", "true")
  // 流式结束时会从原文pre切到懒加载高亮；等实际代码盒出现再量，判据不变。
  await expect.poll(async () => (await code.boundingBox())?.height ?? 0).toBeGreaterThan(600)

  const header = codeBlock.locator('[data-streamdown="code-block-header"]')
  const actions = codeBlock.locator('[data-streamdown="code-block-actions"]')
  const scroll = await header.evaluateHandle((element) => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent)
      if (/(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight) return parent
    }
    throw new Error("找不到对话转录的滚动容器")
  })
  // 回复完成时可能仍在平滑贴底。先用滚轮接管滚动，再从代码块内同一位置开始量。
  const viewport = await scroll.evaluate((element) => {
    const { x, y, height } = element.getBoundingClientRect()
    return { x: x + 8, y: y + height / 2, top: y + element.clientTop, distance: element.scrollHeight }
  })
  await page.mouse.move(viewport.x, viewport.y)
  await page.mouse.wheel(0, -viewport.distance)
  await expect(page.locator(".turns .stick-pill")).toBeVisible()
  await codeBlock.evaluate((element) => element.scrollIntoView({ block: "start", behavior: "instant" }))
  const start = await scroll.evaluate((element) => element.scrollTop)
  const before = await header.boundingBox()
  const beforeActions = await actions.boundingBox()
  expect(Math.abs(before!.y - viewport.top)).toBeLessThan(2)
  await scroll.evaluate((element) => { element.scrollTop += 120 })
  expect(await scroll.evaluate((element) => element.scrollTop)).toBe(start + 120)

  // sticky 的 top 参照是转录滚动视口，继续滚时标题应停在原位。
  await expect.poll(async () => Math.abs(((await header.boundingBox())?.y ?? -10) - before!.y)).toBeLessThan(2)
  const afterActions = await actions.boundingBox()
  expect(afterActions!.y).toBeGreaterThanOrEqual(0)
  expect(Math.abs(afterActions!.y - beforeActions!.y)).toBeLessThan(2)
  await expect(actions.locator("button").first()).toBeVisible()
})

test("表格工具栏单击复制 Excel 可用的行列，下载直接生成 CSV", async ({ dawn }, info) => {
  const { page, app, dir } = dawn
  await 富回复(page)
  const wrapper = page.locator('.md [data-streamdown="table-wrapper"]').first()
  const tools = wrapper.locator(".markdown-table-tools")
  await expect(tools.getByRole("button")).toHaveCount(3)
  const tops = await tools.locator("button").evaluateAll(buttons => buttons.map(b => b.getBoundingClientRect().top))
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(2)
  const download = tools.getByRole("button", { name: "导出 CSV" })
  const tip = page.getByRole("tooltip")
  await download.hover()
  await expect(tip).toHaveText("导出 CSV")
  expect(await download.evaluate(button => getComputedStyle(button, "::after").content)).toBe("none")
  await wrapper.screenshot({ path: info.outputPath("table-download.png"), scale: "css" })
  const copy = tools.getByRole("button", { name: "复制表格" })
  await copy.hover()
  await expect(tip).toHaveText("复制表格")
  await wrapper.screenshot({ path: info.outputPath("table-copy.png"), scale: "css" })
  await wrapper.locator("table").hover()
  await expect(tip).toHaveCount(0)
  await page.context().grantPermissions(["clipboard-write"])
  await copy.click()
  await expect(copy.getByRole("status")).toHaveText("已复制")
  const clipboard = await app.evaluate(({ clipboard }) => ({ text: clipboard.readText(), html: clipboard.readHTML() }))
  expect(clipboard.text.replaceAll("\r\n", "\n")).toBe("字段\t类型\t缺失\nid\tint\t0\nname\tstr\t3")
  expect(clipboard.html).toContain("<table")
  expect(clipboard.html.match(/<td[ >]/g)).toHaveLength(9)
  const path = join(dir, "table.csv")
  await app.evaluate(({ BrowserWindow }, file) => {
    BrowserWindow.getAllWindows()[0]!.webContents.session.once("will-download", (_, item) => {
      item.setSavePath(item.getFilename() === "table.csv" ? file : file + ".unexpected")
    })
  }, path)
  await download.click()
  await expect.poll(() => existsSync(path) && readFileSync(path, "utf8")).toBe("\uFEFF字段,类型,缺失\nid,int,0\nname,str,3")
  await expect(tools.getByRole("button")).toHaveCount(3)
})

test("文件坞表格在全屏中也能直接复制和下载，保留中文、标点和负数", async ({ dawn }, info) => {
  const { page, app, workspace, dir } = dawn
  writeFileSync(join(workspace, "数据.md"), '| 样本 | 浓度 |\n| --- | --- |\n| **甲,乙** | -1.2 |\n| "对照" | =1+2 |\n')
  await 进坞(page, "文件")
  await page.getByRole("button", { name: /^数据\.md/ }).click()
  const wrapper = page.locator('.file-preview [data-streamdown="table-wrapper"]')
  await page.evaluate(() => document.documentElement.classList.add("dawn-dark"))
  const expand = wrapper.getByRole("button", { name: "全屏查看表格" })
  await expand.hover()
  await expect(page.getByRole("tooltip")).toHaveText("全屏查看表格")
  await page.locator(".file-preview").screenshot({ path: info.outputPath("table-dark.png"), scale: "css" })
  await expand.click()
  const full = page.getByRole("dialog", { name: "全屏查看表格" })
  await expect(full).toBeInViewport()
  await expect(full.getByRole("cell", { name: "甲,乙" })).toBeVisible()
  await page.context().grantPermissions(["clipboard-write"])
  await full.getByRole("button", { name: "复制表格" }).click()
  await expect(full.getByRole("status")).toHaveText("已复制")
  const text = await app.evaluate(({ clipboard }) => clipboard.readText())
  expect(text.replaceAll("\r\n", "\n")).toBe("样本\t浓度\n甲,乙\t-1.2\n\"对照\"\t'=1+2")
  const path = join(dir, "full.csv")
  await app.evaluate(({ BrowserWindow }, file) => {
    BrowserWindow.getAllWindows()[0]!.webContents.session.once("will-download", (_, item) => item.setSavePath(file))
  }, path)
  await full.getByRole("button", { name: "导出 CSV" }).click()
  await expect.poll(() => existsSync(path) && readFileSync(path, "utf8")).toBe(
    "\uFEFF样本,浓度\n\"甲,乙\",-1.2\n\"\"\"对照\"\"\",'=1+2",
  )
  await full.getByRole("button", { name: "退出全屏" }).click()
  await expect(full).toHaveCount(0)
  await expand.click()
  await page.keyboard.press("Escape")
  await expect(full).toHaveCount(0)
})

test("标题有层级 —— 二级和三级不该长得一样", async ({ dawn }) => {
  const { page } = dawn
  await 富回复(page)

  const 字号 = async (sel: string) =>
    parseFloat(await page.locator(sel).first().evaluate((el) => getComputedStyle(el).fontSize))
  const h1 = await 字号(".md h1")
  const h2 = await 字号(".md h2")
  const h3 = await 字号(".md h3")
  expect(h1).toBeGreaterThan(h2)
  expect(h2).toBeGreaterThan(h3)
})
