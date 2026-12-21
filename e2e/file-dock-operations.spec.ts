import { test, expect, 进坞, 在项目里开会话 } from "./fixtures.js"
import { existsSync, mkdirSync, writeFileSync, readFileSync, realpathSync } from "node:fs"
import { join } from "node:path"

test("文件坞拖入、移动、右键重命名、复制粘贴与回到项目", async ({ dawn }, info) => {
  const { page, workspace, dir } = dawn
  const external = join(dir, "样本.txt")
  writeFileSync(external, "test-content")
  mkdirSync(join(workspace, "归档"))
  mkdirSync(join(workspace, "备份"))
  await 在项目里开会话(page)
  await 进坞(page, "文件")
  const files = page.locator(".files-view")
  const row = (name: string) => files.locator(`.tree-row[data-dock-path$="/${name}"]`)
  const menu = (name: string) => page.getByRole("menuitem", { name, exact: true })
  await expect(row("归档")).toBeVisible()
  await page.evaluate(() => {
    const input = document.createElement("input")
    input.type = "file"
    input.id = "external-source"
    input.hidden = true
    document.body.append(input)
  })
  await page.locator("#external-source").setInputFiles(external)
  await files.locator(".file-tree").evaluate((tree) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(document.querySelector<HTMLInputElement>("#external-source")!.files![0]!)
    for (const type of ["dragover", "drop"])
      tree.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }))
  })
  await expect(row("样本.txt")).toBeVisible()
  expect(readFileSync(external, "utf8")).toBe("test-content")
  await row("样本.txt").click()
  await expect(files.locator(".file-preview")).toContainText("test-content")
  await row("样本.txt").dragTo(row("归档"))
  const moved = join(workspace, "归档", "样本.txt")
  await expect.poll(() => existsSync(moved)).toBe(true)
  expect(existsSync(join(workspace, "样本.txt"))).toBe(false)
  await expect(row("归档/样本.txt")).toBeVisible()
  await row("归档/样本.txt").click({ button: "right" })
  await expect(menu("另存为…")).toBeVisible()
  await page.screenshot({ path: info.outputPath("file-menu.png"), scale: "css" })
  await menu("重命名").click()
  const dialog = page.getByRole("dialog", { name: "重命名" })
  await dialog.getByRole("textbox").fill("新样本.txt")
  await dialog.getByRole("button", { name: "确认重命名" }).click()
  await expect(row("归档/新样本.txt")).toBeVisible()
  await expect(files.locator(".file-preview")).toContainText("test-content")
  await files.getByRole("button", { name: "文件操作：新样本.txt" }).click()
  await menu("复制").click()
  await row("备份").click({ button: "right" })
  await menu("粘贴").click()
  await expect(row("备份/新样本.txt")).toBeVisible()
  expect(readFileSync(join(workspace, "备份", "新样本.txt"), "utf8")).toBe("test-content")
  expect(existsSync(join(workspace, "归档", "新样本.txt"))).toBe(true)
  await files.getByRole("button", { name: "在此处浏览：备份" }).click()
  await expect(files.locator('[aria-current="location"]')).toHaveText("备份")
  const home = files.getByRole("button", { name: "回到项目文件夹", exact: true })
  await home.hover()
  await expect(page.locator('.topbar-tooltip[data-scope="files-view"]')).toHaveText("回到项目文件夹")
  await home.click()
  await expect(files.locator('[aria-current="location"]')).toHaveText("workspace")
})

test("另存为、系统定位和向外拖拽只传递临时副本", async ({ dawn }) => {
  const { page, app, workspace, dir } = dawn
  const file = join(workspace, "source.txt"),
    saved = join(dir, "saved.txt")
  writeFileSync(file, "preserve")
  await 进坞(page, "文件")
  await app.evaluate(({ BrowserWindow, dialog, shell }, dest) => {
    const calls: Record<string, string | undefined> = {}
    Object.assign(globalThis, { __fileDock: calls })
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest })
    shell.showItemInFolder = (path) => {
      calls.reveal = path
    }
    shell.openPath = async (path) => {
      calls.parent = path
      return ""
    }
    BrowserWindow.getAllWindows()[0]!.webContents.startDrag = (item) => {
      calls.drag = item.file
    }
  }, saved)
  const row = page.locator('.files-view .tree-row[data-dock-path$="/source.txt"]')
  const choose = async (name: string) => {
    await row.click({ button: "right" })
    await page.getByRole("menuitem", { name, exact: true }).click()
  }
  const call = (name: string) =>
    app.evaluate(
      (_, key) =>
        (globalThis as typeof globalThis & { __fileDock: Record<string, string | undefined> }).__fileDock[key],
      name,
    )
  await choose("另存为…")
  await expect.poll(() => existsSync(saved)).toBe(true)
  expect(readFileSync(saved, "utf8")).toBe("preserve")
  await choose(process.platform === "darwin" ? "在访达中显示" : "在文件资源管理器中显示")
  await expect.poll(() => call("reveal")).toBe(realpathSync(file))
  await choose("打开所在文件夹")
  await expect.poll(() => call("parent")).toBe(realpathSync(workspace))
  await row.hover()
  await page.mouse.down()
  await page.mouse.move(0, 200, { steps: 5 })
  await expect.poll(() => call("drag")).toBeTruthy()
  await page.mouse.up()
  const staged = (await call("drag"))!
  expect(realpathSync(staged)).not.toBe(realpathSync(file))
  expect(readFileSync(staged, "utf8")).toBe("preserve")
  writeFileSync(staged, "changed copy")
  expect(readFileSync(file, "utf8")).toBe("preserve")
})

test("文件夹支持剪切粘贴、取消拖拽与同名冲突提示", async ({ dawn }) => {
  const { page, workspace } = dawn
  mkdirSync(join(workspace, "A", "nested"), { recursive: true })
  mkdirSync(join(workspace, "B"))
  writeFileSync(join(workspace, "A", "nested", "item.txt"), "content")
  await 进坞(page, "文件")
  const files = page.locator(".files-view")
  const row = (name: string) => files.locator(`.tree-row[data-dock-path$="/${name}"]`)
  await row("A").hover()
  await page.mouse.down()
  await row("B").hover()
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await row("A").click({ button: "right" })
  await page.getByRole("menuitem", { name: "重命名", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "重命名" })
  await dialog.getByRole("textbox").fill("B")
  await dialog.getByRole("textbox").press("Enter")
  await expect(dialog.getByRole("alert")).toContainText("同名")
  await dialog.getByRole("button", { name: "取消" }).click()
  await row("A").click({ button: "right" })
  await page.getByRole("menuitem", { name: "剪切", exact: true }).click()
  await row("B").click({ button: "right" })
  await page.getByRole("menuitem", { name: "粘贴", exact: true }).click()
  await expect(row("B/A")).toBeVisible()
  expect(readFileSync(join(workspace, "B", "A", "nested", "item.txt"), "utf8")).toBe("content")
  expect(existsSync(join(workspace, "A"))).toBe(false)
  await row("B/A").dragTo(files.getByRole("button", { name: "回到项目文件夹", exact: true }))
  await expect.poll(() => existsSync(join(workspace, "A", "nested", "item.txt"))).toBe(true)
})
