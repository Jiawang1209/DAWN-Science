import { test, expect, 进坞, 在项目里开会话 } from "./fixtures.js"
import { existsSync, mkdirSync, readdirSync, writeFileSync, readFileSync, realpathSync } from "node:fs"
import { dirname, join } from "node:path"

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

test("拖回原目录、拖到取消区或按 Esc 都不会生成副本", async ({ dawn }, info) => {
  const { page, workspace } = dawn
  mkdirSync(join(workspace, "目标"))
  writeFileSync(join(workspace, "数据.csv"), "original")
  const before = readdirSync(workspace)
  await 进坞(page, "文件")
  const files = page.locator(".files-view")
  const row = (name: string) => files.locator(`.tree-row[data-dock-path$="/${name}"]`)
  const ghost = page.locator(".dock-drag-ghost")
  const cancel = files.locator(".dock-drag-cancel")
  const start = async () => {
    await row("数据.csv").hover()
    await page.mouse.down()
    await row("目标").hover()
    await expect(ghost).toContainText("移动")
  }
  await start()
  await page.keyboard.down("Alt")
  await files.locator('[aria-current="location"]').hover()
  await expect(ghost).toHaveText("松开取消", { timeout: 2000 })
  await expect(files.locator("[data-dock-hover]")).toHaveCount(0)
  await page.mouse.up()
  await page.keyboard.up("Alt")
  await start()
  const bounds = (await files.boundingBox())!
  const zone = (await cancel.boundingBox())!
  expect(zone.y).toBeGreaterThan(bounds.y + bounds.height * 0.7)
  await expect(cancel).toContainText("拖动到这里取消")
  await expect(files.getByRole("button", { name: "搜文件名" })).toBeVisible()
  await files.screenshot({ path: info.outputPath("dragging.png"), scale: "css" })
  await cancel.hover()
  await expect(cancel).toHaveAttribute("data-active", "")
  await expect(ghost).toBeHidden()
  await expect(files.locator("[data-dock-hover]")).toHaveCount(0)
  await files.screenshot({ path: info.outputPath("cancel-drop.png"), scale: "css" })
  await page.mouse.up()
  await expect(cancel).toBeHidden()
  await page.evaluate(() => document.documentElement.classList.add("dawn-dark"))
  await start()
  await cancel.hover()
  await files.screenshot({ path: info.outputPath("cancel-dark.png"), scale: "css" })
  await row("目标").hover()
  await expect(ghost).toContainText("移动")
  await expect(cancel).not.toHaveAttribute("data-active", "")
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await expect(ghost).toBeHidden()
  await expect(cancel).toBeHidden()
  expect(readdirSync(workspace)).toEqual(before)
  expect(readdirSync(join(workspace, "目标"))).toEqual([])
})

test("长列表拖动时仍能在取消区上方滚动并放到末行", async ({ dawn }) => {
  const { page, workspace } = dawn
  for (let i = 100; i < 136; i++) mkdirSync(join(workspace, String(i)))
  await 进坞(page, "文件")
  const files = page.locator(".files-view")
  const tree = files.locator(".file-tree")
  const row = (name: string) => files.locator(`.tree-row[data-dock-path$="/${name}"]`)
  await row("100").hover()
  await page.mouse.down()
  await row("101").hover()
  const zone = (await files.locator(".dock-drag-cancel").boundingBox())!
  await tree.evaluate(el => { el.scrollTop = el.scrollHeight })
  const last = (await row("135").boundingBox())!
  expect(last.y + last.height).toBeLessThanOrEqual(zone.y)
  await row("135").hover()
  await page.mouse.up()
  await expect.poll(() => existsSync(join(workspace, "135", "100"))).toBe(true)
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
  // Simulate Finder handing the temporary copy back to the same file dock.
  await page.evaluate(() => {
    const input = document.createElement("input")
    input.type = "file"
    input.multiple = true
    input.id = "returning-export"
    input.hidden = true
    document.body.append(input)
  })
  await page.locator("#returning-export").setInputFiles([file, staged])
  await page.locator(".file-tree").evaluate(tree => {
    const dataTransfer = new DataTransfer()
    for (const item of document.querySelector<HTMLInputElement>("#returning-export")!.files!) dataTransfer.items.add(item)
    tree.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }))
  })
  await expect(page.locator(".files-row-note")).toHaveText("已取消拖放")
  expect(readdirSync(workspace).filter(name => name.startsWith("source"))).toEqual(["source.txt"])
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

test("外部文件拖入时虚化文件坞，虚线框和浮动提示随落点更新", async ({ dawn }, info) => {
  const { page, workspace, dir } = dawn
  const source = join(dir, "样本表.csv")
  writeFileSync(source, "sample,value\nS1,16")
  for (const name of ["原始数据", "分析脚本", "分析结果"]) mkdirSync(join(workspace, name))
  writeFileSync(join(workspace, "项目说明.md"), "# 项目说明\n\n样本表和原始数据请放在同一目录。")
  await 在项目里开会话(page)
  await 进坞(page, "文件")
  const panel = page.locator(".files-view")
  const row = (name: string) => panel.locator(`.tree-row[data-dock-path$="/${name}"]`)
  const layer = panel.locator(".file-drop-layer")
  const hint = panel.locator(".file-drop-hint")
  await row("项目说明.md").click()
  await expect(panel.locator(".file-preview h1")).toHaveText("项目说明")
  await page.mouse.move(100, 100)
  await page.evaluate(() => {
    const input = document.createElement("input")
    input.type = "file"
    input.id = "incoming-file"
    input.hidden = true
    document.body.append(input)
  })
  await page.locator("#incoming-file").setInputFiles(source)
  const transfer = await page.evaluateHandle(() => {
    const dt = new DataTransfer()
    dt.items.add(document.querySelector<HTMLInputElement>("#incoming-file")!.files![0]!)
    return dt
  })
  const target = row("原始数据")
  const box = (await target.boundingBox())!
  const event = { dataTransfer: transfer, clientX: box.x + 112, clientY: box.y + 12 }
  await target.dispatchEvent("dragenter", event)
  await expect(layer).toBeVisible()
  await expect(layer).toHaveCSS("border-top-style", "dashed")
  await expect(layer).toHaveCSS("pointer-events", "none")
  await expect(hint).toContainText("松开复制到原始数据")
  await expect(target).toHaveCSS("filter", "none")
  await expect(row("分析结果")).toHaveCSS("filter", /blur/)
  await expect(panel.locator(".file-preview")).toHaveCSS("filter", /blur/)
  const start = (await hint.boundingBox())!
  await target.dispatchEvent("dragover", { ...event, clientX: event.clientX + 36 })
  await expect.poll(async () => (await hint.boundingBox())!.x).toBeGreaterThan(start.x)
  await page.screenshot({ path: info.outputPath("incoming-files.png"), scale: "css" })
  await row("分析结果").dispatchEvent("dragover", event)
  await expect(hint).toContainText("分析结果")
  await expect(target).toHaveCSS("filter", /blur/)
  await expect(panel.locator(".drop-on")).toHaveCount(1)
  await row("分析结果").dispatchEvent("dragleave")
  await expect(layer).toBeHidden()
  await expect(panel.locator(".dock-drag-cancel")).toBeHidden()
  await expect(target).toHaveCSS("filter", "none")
  await target.dispatchEvent("dragover", event)
  await page.keyboard.press("Escape")
  await expect(layer).toBeHidden()
  await expect(panel.locator(".dock-drag-cancel")).toBeHidden()
  expect(readdirSync(join(workspace, "原始数据"))).toEqual([])
  expect(readdirSync(join(workspace, "分析结果"))).toEqual([])
  await target.dispatchEvent("dragover", event)
  await target.dispatchEvent("drop", event)
  await expect(layer).toBeHidden()
  await expect(row("原始数据/样本表.csv")).toBeVisible()
  expect(readFileSync(source, "utf8")).toBe("sample,value\nS1,16")
})

test("文件和文件夹向外拖时虚化文件坞，拖回、取消与复制后恢复", async ({ dawn }, info) => {
  const { page, app, workspace } = dawn
  mkdirSync(join(workspace, "原始数据", "样本"), { recursive: true })
  mkdirSync(join(workspace, "归档"))
  const source = join(workspace, "原始数据", "样本", "读数.csv")
  writeFileSync(source, "sample,value\nA,7")
  writeFileSync(join(workspace, "项目说明.md"), "# 项目说明\n\n样本表和原始数据请放在同一目录。")
  await 在项目里开会话(page)
  await 进坞(page, "文件")
  const panel = page.locator(".files-view")
  const row = (name: string) => panel.locator(`.tree-row[data-dock-path$="/${name}"]`)
  const layer = panel.locator(".file-drop-layer")
  const ghost = page.locator(".dock-drag-ghost")
  const preview = panel.locator(".file-preview")
  await row("项目说明.md").click()
  await expect(preview.locator("h1")).toHaveText("项目说明")
  const box = (await panel.boundingBox())!
  const leave = async (name: string) => {
    await row(name).hover()
    await page.mouse.down()
    await page.mouse.move(box.x - 230, box.y + 205, { steps: 6 })
    await expect(layer).toBeVisible()
    await expect(layer).toHaveCSS("border-top-style", "dashed")
    await expect(layer).toHaveCSS("pointer-events", "none")
    await expect(preview).toHaveCSS("filter", /blur/)
    await expect(row("归档")).toHaveCSS("filter", /blur/)
    await expect(layer).toContainText("拖出窗口复制，保留原件")
    await expect(layer).toContainText(name)
    await expect(ghost).toContainText("复制 " + name)
  }
  await leave("项目说明.md")
  await row("归档").hover()
  await expect(layer).toBeHidden()
  await expect(preview).toHaveCSS("filter", "none")
  await expect(row("归档")).toHaveAttribute("data-dock-hover", "")
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await leave("原始数据")
  await page.screenshot({ path: info.outputPath("outgoing-folder.png"), scale: "css" })
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await expect(layer).toBeHidden()
  await expect(ghost).toBeHidden()
  await leave("项目说明.md")
  await page.mouse.up()
  await expect(layer).toBeHidden()
  expect(existsSync(join(workspace, "项目说明.md"))).toBe(true)

  // Intercept only the desktop handoff and inspect the real staged folder.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]!.webContents.startDrag = (item) => {
      Object.assign(globalThis, { __draggedFolder: item.file })
    }
  })
  await leave("原始数据")
  await page.mouse.move(0, 220, { steps: 3 })
  const exported = () => app.evaluate(() => (globalThis as typeof globalThis & { __draggedFolder?: string }).__draggedFolder)
  await expect.poll(exported).toBeTruthy()
  await page.mouse.up()
  await expect(layer).toBeHidden()
  await expect(preview).toHaveCSS("filter", "none")
  const copy = join((await exported())!, "样本", "读数.csv")
  expect(realpathSync(copy)).not.toBe(realpathSync(source))
  expect(readFileSync(copy, "utf8")).toBe("sample,value\nA,7")
  writeFileSync(copy, "changed")
  expect(readFileSync(source, "utf8")).toBe("sample,value\nA,7")
})

test("文件坞在校验路径或准备临时副本时取消，不再启动系统拖拽", async ({ dawn }) => {
  const { page, app, workspace } = dawn
  mkdirSync(join(workspace, "资料"))
  writeFileSync(join(workspace, "快速.csv"), "original")
  writeFileSync(join(workspace, "资料", "读数.csv"), "nested")
  await 在项目里开会话(page)
  await 进坞(page, "文件")
  const panel = page.locator(".files-view")
  const progress = panel.getByText("正在处理文件…", { exact: true })
  const row = (name: string) => panel.locator(`.tree-row[data-dock-path$="/${name}"]`)
  await row("快速.csv").hover()
  // Hold actual path validation, then a staged folder copy. Release only once
  // the cancellation reaches Electron, independent of the machine's speed.
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]!.webContents
    const fs = process.getBuiltinModule("node:fs/promises")
    const { realpath, copyFile } = fs
    const state = { checking: false, staged: "", handoffs: 0 }
    Object.assign(globalThis, { dockProbe: state })
    const untilCancel = () => new Promise<void>(resolve => contents.ipc.once("dawn:cancel-drag-export", () => resolve()))
    fs.realpath = (async (...args: Parameters<typeof realpath>) => {
      if (String(args[0]).endsWith("快速.csv") && !state.checking) {
        state.checking = true
        await untilCancel()
      }
      return realpath(...args)
    }) as typeof realpath
    fs.copyFile = async (source, target, mode) => {
      await copyFile(source, target, mode)
      const path = String(target)
      if (path.includes("dawn-export-") && path.endsWith("读数.csv")) {
        state.staged = path
        await untilCancel()
      }
    }
    process.getBuiltinModule("node:module").syncBuiltinESMExports()
    contents.startDrag = () => { state.handoffs++ }
  })
  const probe = () => app.evaluate(() => (globalThis as typeof globalThis & {
    dockProbe: { checking: boolean; staged: string; handoffs: number }
  }).dockProbe)
  for (const name of ["快速.csv", "资料"]) {
    await row(name).hover()
    await page.mouse.down()
    await page.mouse.move(0, 220, { steps: 4 })
    await expect(progress).toBeVisible({ timeout: 4000 })
    if (name === "快速.csv") {
      expect((await probe()).checking).toBe(true)
      await page.keyboard.press("Escape")
      await expect(progress).toBeHidden({ timeout: 4000 })
    } else {
      expect(existsSync((await probe()).staged)).toBe(true)
    }
    await page.mouse.up()
    await expect(progress).toBeHidden({ timeout: 4000 })
    await expect(panel.locator(".file-drop-layer")).toBeHidden()
    expect((await probe()).handoffs).toBe(0)
  }
  const { staged } = await probe()
  expect(existsSync(dirname(dirname(staged)))).toBe(false)
  expect(readFileSync(join(workspace, "快速.csv"), "utf8")).toBe("original")
  expect(readFileSync(join(workspace, "资料", "读数.csv"), "utf8")).toBe("nested")
})

test("外部拖入可在坞底取消，离开取消区可继续导入或拖到对话框", async ({ dawn }, info) => {
  const { page, workspace, dir } = dawn
  const source = join(dir, "样本.csv")
  const folder = join(dir, "外部目录")
  mkdirSync(folder)
  writeFileSync(join(folder, "说明.txt"), "nested")
  writeFileSync(source, "sample,value")
  mkdirSync(join(workspace, "归档"))
  await 在项目里开会话(page)
  await 进坞(page, "文件")
  const panel = page.locator(".files-view")
  const target = panel.locator('.tree-row[data-dock-path$="/归档"]')
  const zone = panel.locator(".dock-drag-cancel")
  const hint = panel.locator(".file-drop-hint")
  const composer = page.locator("main textarea.composer-field")
  const cdp = await page.context().newCDPSession(page)
  const drag = async (type: "dragEnter" | "dragOver" | "drop", to: typeof panel, files = [source]) => {
    const box = (await to.boundingBox())!
    await cdp.send("Input.dispatchDragEvent", {
      type, x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2),
      data: { items: [], files, dragOperationsMask: 1 },
    })
  }
  const both = [source, folder]
  await drag("dragEnter", target, both)
  await drag("dragOver", target, both)
  await expect(zone).toBeVisible({ timeout: 2000 })
  await expect(zone).toContainText("拖动到这里取消")
  await expect(zone).toHaveCSS("filter", "none")
  await expect(hint).toContainText("松开复制到归档")
  await drag("dragOver", zone, both)
  await expect(zone).toHaveAttribute("data-active", "")
  await expect(hint).toBeHidden()
  await expect(panel.locator(".drop-on")).toHaveCount(0)
  await panel.screenshot({ path: info.outputPath("incoming-cancel.png"), scale: "css" })
  await drag("drop", zone, both)
  await expect(zone).toBeHidden()
  await expect(panel.locator(".file-drop-layer")).toBeHidden()
  await expect(composer).toHaveValue("")
  // A drag can cross the file dock without being dropped in a conversation.
  for (const selector of ["aside.sidebar", ".topbar-conversation", ".right-dock .dock-tabs-row"]) {
    const outside = page.locator(selector)
    await drag("dragEnter", target)
    await drag("dragOver", target)
    await expect(zone).toBeVisible()
    await drag("dragOver", outside)
    await expect(zone).toBeHidden()
    await drag("drop", outside)
    await expect(composer).toHaveValue("", { timeout: 1500 })
    await expect(page.locator(".at-rail-row")).toHaveCount(0)
  }
  await drag("dragEnter", target)
  await drag("dragOver", zone)
  await expect(zone).toHaveAttribute("data-active", "")
  await drag("dragOver", composer)
  await expect(zone).toBeHidden()
  await drag("drop", composer)
  await expect(composer).toHaveValue("@样本.csv ")
  expect(existsSync(join(workspace, "样本.csv"))).toBe(false)
  expect(existsSync(join(workspace, "外部目录"))).toBe(false)
  expect(readdirSync(join(workspace, "归档"))).toEqual([])
  await drag("dragEnter", target)
  await drag("dragOver", zone)
  await drag("dragOver", target)
  await expect(zone).not.toHaveAttribute("data-active", "")
  await expect(hint).toContainText("松开复制到归档")
  await drag("drop", target)
  await expect(zone).toBeHidden()
  await expect.poll(() => readdirSync(join(workspace, "归档"))).toEqual(["样本.csv"])
  expect(readFileSync(source, "utf8")).toBe("sample,value")
  expect(readFileSync(join(folder, "说明.txt"), "utf8")).toBe("nested")
})
