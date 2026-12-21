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
import type { Locator } from "@playwright/test"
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
  await header.scrollIntoViewIfNeeded()
  const before = await header.boundingBox()
  const beforeActions = await actions.boundingBox()
  const scroll = await header.evaluateHandle((element) => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent)
      if (/(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight) return parent
    }
    throw new Error("找不到对话转录的滚动容器")
  })
  await scroll.evaluate((element) => { element.scrollTop += 120 })

  // sticky 的 top 参照是转录滚动视口（它从窗口 y=140 开始），继续滚时标题应停在原位。
  await expect.poll(async () => Math.abs(((await header.boundingBox())?.y ?? -10) - before!.y)).toBeLessThan(2)
  const afterActions = await actions.boundingBox()
  expect(afterActions!.y).toBeGreaterThanOrEqual(0)
  expect(Math.abs(afterActions!.y - beforeActions!.y)).toBeLessThan(2)
  await expect(actions.locator("button").first()).toBeVisible()
})

async function checkFormats(wrapper: Locator, action: "copy" | "download") {
  const tools = wrapper.locator(":scope > div").first()
  const trigger = tools.locator("button:has(svg)")
  await expect(trigger).toHaveCount(3)
  // The transcript scrolls as streaming ends. Measure the table inside its wrapper.
  const tableLayout = () => wrapper.evaluate(root => {
    const box = root.getBoundingClientRect()
    const table = root.querySelector("table")!.getBoundingClientRect()
    return { top: table.top - box.top, left: table.left - box.left, width: table.width, height: table.height }
  })
  await tools.scrollIntoViewIfNeeded()
  const before = await tableLayout()
  await trigger.nth(action === "copy" ? 0 : 1).click()
  const options = tools.locator("button:not(:has(svg))")
  await expect(options).toHaveText(action === "copy" ? ["Markdown", "CSV", "TSV"] : ["CSV", "Markdown"])
  const rows = await options.evaluateAll(items => items.map(item => {
    const { top, bottom, left, right } = item.getBoundingClientRect()
    const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
    return { top, bottom, fits: item.scrollWidth <= item.clientWidth, clickable: item.contains(hit) }
  }))
  for (const [i, row] of rows.entries()) {
    expect(row.fits).toBe(true)
    expect(row.clickable).toBe(true)
    if (i > 0) expect(row.top).toBeGreaterThanOrEqual(rows[i - 1]!.bottom)
    await expect(options.nth(i)).toBeInViewport({ ratio: 1, timeout: 3000 })
  }
  const tops = await trigger.evaluateAll(buttons => buttons.map(b => b.getBoundingClientRect().top))
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(2)
  expect(await tableLayout()).toEqual(before)
  return options
}

test("表格的复制和下载菜单分行显示，打开时工具栏和表格保持原位", async ({ dawn }, info) => {
  const { page, app, dir } = dawn
  await 富回复(page)
  const wrapper = page.locator('.md [data-streamdown="table-wrapper"]').first()
  const download = await checkFormats(wrapper, "download")
  await wrapper.screenshot({ path: info.outputPath("table-download.png"), scale: "css" })
  const path = join(dir, "export.md")
  await app.evaluate(({ BrowserWindow }, file) => {
    BrowserWindow.getAllWindows()[0]!.webContents.session.once("will-download", (_, item) => item.setSavePath(file))
  }, path)
  await download.filter({ hasText: "Markdown" }).click()
  await expect.poll(() => existsSync(path) && readFileSync(path, "utf8")).toContain("|")
  await page.context().grantPermissions(["clipboard-write"])
  const copy = await checkFormats(wrapper, "copy")
  await copy.filter({ hasText: "TSV" }).click()
  await expect(copy).toHaveCount(0)
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain("\t")
})

test("窄文件坞与全屏表格均可选择导出格式", async ({ dawn }, info) => {
  const { page, workspace } = dawn
  writeFileSync(join(workspace, "数据.md"), "| 样本 | 浓度 |\n| --- | --- |\n| A | 1 |\n| B | 2 |\n")
  await 进坞(page, "文件")
  await page.getByRole("button", { name: /^数据\.md/ }).click()
  const wrapper = page.locator('.file-preview [data-streamdown="table-wrapper"]')
  await page.evaluate(() => document.documentElement.classList.add("dawn-dark"))
  await checkFormats(wrapper, "copy")
  await page.locator(".file-preview").screenshot({ path: info.outputPath("table-copy-dark.png"), scale: "css" })
  await wrapper.locator("button:has(svg)").last().click()
  const full = page.locator('[data-streamdown="table-fullscreen"]')
  await expect(full).toBeInViewport()
  await checkFormats(full.locator('[data-streamdown="table-wrapper"]'), "download")
  await full.locator("button:has(svg)").last().click()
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
