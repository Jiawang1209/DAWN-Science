import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test, expect, 在项目里开会话, 进坞 } from "./fixtures.js"

const workbook = "监测样地_年度分析结果_2025-2026_汇总明细.xlsx"
const names = [workbook, "监测报告.docx", "结果汇报.pptx", "样地统计.csv"]
const content = "sample,value\nA,7\n"
// These fixtures exercise file handling and byte preservation, not Office rendering.
test.use({ dawnOptions: {
  toolCall: { toolName: "bash", args: {
    command: "mkdir -p outputs; " + names.map(name => `printf 'sample,value\\nA,7\\n' > 'outputs/${name}'`).join("; "),
  } },
  reply: "已将汇总表、报告、演示文稿和样地统计表保存到 outputs 文件夹。",
} })

test.beforeEach(async ({ dawn }) => {
  const { page } = dawn
  await page.setViewportSize({ width: 1300, height: 850 })
  await 在项目里开会话(page)
  const input = page.locator("main textarea.composer-field")
  await input.fill("请整理监测样地的年度分析结果")
  await input.press("Enter")
  await expect(page.locator(".generated-card .chat-file-actions")).toHaveCount(names.length)
})

test("会话结果逐项定位、右键和下拉菜单、另存及复制到文件坞", async ({ dawn }, info) => {
  const { page, app, workspace, dir } = dawn
  const card = page.locator(".generated-card")
  const more = (name: string) => card.getByRole("button", { name: "文件操作：outputs/" + name })
  const menu = (name: string) => page.getByRole("menuitem", { name, exact: true })
  const saved = join(dir, "备份.xlsx")
  await app.evaluate(({ dialog, shell }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    shell.showItemInFolder = path => { Object.assign(globalThis, { revealed: path }) }
  }, saved)
  for (const name of names) await expect(more(name)).toBeVisible()
  await page.mouse.move(30, 30)
  await card.screenshot({ path: info.outputPath("result-files.png"), scale: "css" })
  const row = card.getByRole("listitem").filter({ hasText: workbook })
  await row.locator(".chat-file-actions button").first().click()
  await expect.poll(() => app.evaluate(() => (globalThis as typeof globalThis & { revealed?: string }).revealed))
    .toBe(realpathSync(join(workspace, "outputs", workbook)))
  await more(workbook).click()
  await expect(menu("另存为…")).toBeVisible()
  await expect(menu("重命名")).toHaveCount(0)
  await expect(menu("删除")).toHaveCount(0)
  await expect(menu("剪切")).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("result-menu.png"), scale: "css" })
  await menu("另存为…").click()
  await expect.poll(() => existsSync(saved)).toBe(true)
  expect(readFileSync(saved, "utf8")).toBe(content)
  await row.locator(".generated-chip").click({ button: "right" })
  await expect(menu("另存为…")).toBeVisible()
  await expect(menu("重命名")).toHaveCount(0)
  await menu("复制").click()
  await expect(page.locator(".artifacts-preview")).toHaveCount(0)
  await 进坞(page, "文件")
  await page.getByRole("button", { name: "粘贴到此处" }).click()
  await expect.poll(() => existsSync(join(workspace, workbook))).toBe(true)
  expect(readFileSync(join(workspace, workbook), "utf8")).toBe(content)
  await page.setViewportSize({ width: 1000, height: 750 })
  await expect(more(workbook)).toBeInViewport()
  await page.mouse.move(30, 30)
  await card.screenshot({ path: info.outputPath("result-narrow.png"), scale: "css" })
})

test("结果只向外拖出副本，取消和拖回不添加附件，外部同名文件仍进入输入框", async ({ dawn }, info) => {
  const { page, app, dir, workspace } = dawn
  const file = join(workspace, "outputs", workbook)
  const input = page.locator("main textarea.composer-field")
  const row = page.getByRole("button", { name: "打开产物 outputs/" + workbook })
  const cancel = page.locator("main .conversation .dock-drag-cancel")
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]!.webContents.startDrag = item => {
      Object.assign(globalThis, { staged: item.file })
    }
  })
  const exported = () => app.evaluate(() => (globalThis as typeof globalThis & { staged?: string }).staged)
  const start = async () => {
    await row.hover()
    const box = (await row.boundingBox())!
    await page.mouse.down()
    await page.mouse.move(box.x + 8, box.y - 35, { steps: 4 })
    await expect(cancel).toBeVisible()
    await expect(page.locator(".file-export-hint")).toContainText("拖出窗口复制，保留原件")
  }
  await start()
  await cancel.hover()
  await expect(cancel).toHaveAttribute("data-active", "")
  await page.screenshot({ path: info.outputPath("cancel.png"), scale: "css" })
  await page.mouse.up()
  await expect(cancel).toBeHidden()
  await start()
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await expect(cancel).toBeHidden()
  await start()
  await page.mouse.up()
  await expect(input).toHaveValue("")
  expect(await exported()).toBeUndefined()
  await start()
  await page.mouse.move(0, 220, { steps: 4 })
  await expect.poll(exported).toBeTruthy()
  await page.mouse.up()
  const staged = (await exported())!
  expect(realpathSync(staged)).not.toBe(realpathSync(file))
  expect(readFileSync(staged, "utf8")).toBe(content)
  writeFileSync(staged, "modified")
  expect(readFileSync(file, "utf8")).toBe(content)
  await page.evaluate(() => {
    const input = document.createElement("input")
    input.type = "file"
    input.id = "drop-source"
    input.hidden = true
    document.body.append(input)
  })
  const drop = async (path: string) => {
    await page.locator("#drop-source").setInputFiles(path)
    await row.evaluate(el => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(document.querySelector<HTMLInputElement>("#drop-source")!.files![0]!)
      for (const type of ["dragover", "drop"])
        el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }))
    })
  }
  await drop(staged)
  await expect(input).toHaveValue("")
  const external = join(dir, workbook)
  writeFileSync(external, "external")
  await drop(external)
  await expect(input).toHaveValue("@" + workbook + " ")
  await expect(page.locator(".at-rail-row")).toHaveCount(1)
  expect(existsSync(join(workspace, workbook))).toBe(false)
})
