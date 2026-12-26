import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test, expect, 在项目里开会话, 进坞 } from "./fixtures.js"

const script = [
  'import pandas as pd',
  '',
  'df = pd.read_csv("biomass.csv")',
  'groups = df.groupby("site").biomass',
  'print(groups.agg(["count", "mean"]))',
].join("\n")
const reply = [
  "## 样地生物量汇总", "",
  "以**样地**为单位分组，计算有效样方数和平均生物量。",
  "缺失值不参与均值计算。", "",
  "```python", script, "```", "",
  "| 样地 | 有效样方 | 平均生物量（g/m²） |", "| --- | ---: | ---: |",
  "| 草甸草原 | 3 | 215.0 |", "| 典型草原 | 2 | 168.5 |", "",
  "- 核对两组的有效样方数。", "- 保留原始文件，单独写出汇总表。",
].join("\n")
test.use({ dawnOptions: { reply } })

test("仅代码块计数，转入 IDE、复制和导出表格保留原文", async ({ dawn }, info) => {
  const { page } = dawn
  await page.setViewportSize({ width: 1440, height: 1260 })
  await 在项目里开会话(page)
  const main = page.locator("main.main")
  const input = main.getByPlaceholder(/输入问题/)
  await input.fill("请用 Python 按样地汇总生物量，列出有效样方数和均值。")
  await input.press("Enter")
  const md = main.locator(".turn.agent .md").last()
  const code = md.locator('[data-streamdown="code-block-body"] pre code')
  await expect(code).toBeVisible()
  await expect(code.locator("[data-code-token]").first()).toBeVisible()
  await expect(md.locator("li")).toHaveCount(2)
  await page.mouse.move(0, 0)
  await page.screenshot({ path: info.outputPath("chat-light.png"), scale: "css", animations: "disabled" })
  await expect(md.locator("thead th")).toHaveCount(3)
  await expect(md.locator("tbody td")).toHaveCount(6)
  await expect(md.locator(":is(table, p, h2, li) .dawn-code-line")).toHaveCount(0)
  expect(await md.locator("th, td, tr").evaluateAll(nodes => nodes.every(n =>
    getComputedStyle(n, "::before").content === "none",
  ))).toBe(true)
  const rows = code.locator(".dawn-code-line")
  await expect(rows).toHaveCount(5)
  const measure = () => rows.evaluateAll(nodes => nodes.map(n => ({
    number: getComputedStyle(n, "::before").content,
    height: n.getBoundingClientRect().height,
  })))
  const sizes = await measure()
  for (const [index, row] of sizes.entries()) {
    expect(row.number).toContain(JSON.stringify(String(index + 1)))
    expect(row.height).toBeGreaterThan(0)
    expect(Math.abs(row.height - sizes[0]!.height)).toBeLessThan(1)
  }
  expect(await code.innerText()).toBe(script)
  expect(await code.evaluate(el => {
    const selection = window.getSelection()!
    selection.selectAllChildren(el)
    const value = selection.toString()
    selection.removeAllRanges()
    return value
  })).toBe(script)
  await page.evaluate(() => {
    // 只读取页面写出的内容，保留系统剪贴板。
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => { document.body.dataset.copied = text } },
    })
  })
  await md.getByRole("button", { name: "复制表格" }).click()
  const table = "样地\t有效样方\t平均生物量（g/m²）\n草甸草原\t3\t215.0\n典型草原\t2\t168.5"
  await expect.poll(() => page.locator("body").getAttribute("data-copied")).toBe(table)
  const csv = join(dawn.dir, "table.csv")
  await dawn.app.evaluate(({ BrowserWindow }, file) => {
    BrowserWindow.getAllWindows()[0]!.webContents.session.once("will-download", (_, item) => item.setSavePath(file))
  }, csv)
  await md.getByRole("button", { name: "导出 CSV" }).click()
  await expect.poll(() => existsSync(csv) && readFileSync(csv, "utf8")).toBe("\uFEFF" + table.replaceAll("\t", ","))
  await md.locator('[data-streamdown="code-block-copy-button"]').click()
  await expect.poll(() => page.locator("body").getAttribute("data-copied")).toBe(script + "\n")
  await md.getByRole("button", { name: "在旁边编辑" }).click()
  const editor = page.locator(".code-editor-panel .cm-content")
  await expect(editor).toBeVisible()
  await expect(editor.locator(".cm-line").nth(3)).toHaveText(script.split("\n")[3]!)
  await page.locator(".code-editor-panel .cm-lineNumbers").waitFor()
  await page.mouse.move(0, 0)
  await page.screenshot({ path: info.outputPath("chat-ide.png"), scale: "css", animations: "disabled" })
  await page.evaluate(() => document.documentElement.classList.replace("dawn-light", "dawn-dark"))
  await page.screenshot({ path: info.outputPath("chat-ide-dark.png"), scale: "css", animations: "disabled" })
})

test("文件坞在普通文本、脚本和 Markdown 报告之间切换时只标注代码", async ({ dawn }, info) => {
  const { page, workspace } = dawn
  await page.setViewportSize({ width: 1680, height: 1260 })
  writeFileSync(join(workspace, "notes.txt"), "样地记录\n整理中")
  writeFileSync(join(workspace, "biomass.py"), script)
  writeFileSync(join(workspace, "report.md"), reply)
  await 在项目里开会话(page)
  const input = page.locator("main.main").getByPlaceholder(/输入问题/)
  await input.fill("请解释 biomass.py 的计算过程，附上样地汇总表。")
  await input.press("Enter")
  await expect(page.locator("main.main .turn.agent .md table")).toBeVisible()
  await 进坞(page, "文件")
  const dock = page.locator(".right-dock")
  const file = dock.locator(".file-preview")
  await dock.getByRole("button", { name: /^notes\.txt/ }).click()
  await expect(file).toContainText("样地记录")
  await expect(file.locator(".dawn-code-line")).toHaveCount(0)
  await dock.getByRole("button", { name: /^biomass\.py/ }).click()
  await expect(file.locator('[data-highlighted="true"]')).toBeVisible()
  await expect(file.locator(".dawn-code-line")).toHaveCount(5)
  expect(await file.locator("pre code").textContent()).toBe(script)
  await page.mouse.move(0, 0)
  await page.screenshot({ path: info.outputPath("chat-file.png"), scale: "css", animations: "disabled" })
  await dock.getByRole("button", { name: /^report\.md/ }).click()
  await expect(file.locator(".md pre .dawn-code-line")).toHaveCount(5)
  await expect(file.locator("tbody td")).toHaveCount(6)
  await expect(file.locator("table .dawn-code-line")).toHaveCount(0)
})
