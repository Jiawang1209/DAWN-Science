import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs"
import { join, basename } from "node:path"
import { tmpdir } from "node:os"
import { test, expect, 进坞 } from "./fixtures.js"
const input = mkdtempSync(join(tmpdir(),"dawn-directory-fixture-"))
const name = basename(input)
test.use({ dawnOptions: { fakeSsh: true, pickDirectory: input } })
test.beforeAll(() => { mkdirSync(join(input,"nested")); mkdirSync(join(input,"empty")); writeFileSync(join(input,"nested","说明.txt"),"科研数据\n"); writeFileSync(join(input,"zero"),""); writeFileSync(join(input,"binary.bin"),Buffer.from([0,1,128,255])) })
test.afterAll(() => rmSync(input,{recursive:true,force:true}))
async function remote(page: import("@playwright/test").Page) {
 const head=page.getByRole("button",{name:/^服务器/}); if(await head.getAttribute("aria-expanded")!=="true")await head.click()
 await page.getByRole("button",{name:/添加服务器/}).click(); await page.locator("#conn-host").fill("fake.example");await page.locator("#conn-user").fill("dawn");await page.locator("#conn-label").fill("目录传输验收");await page.locator("#conn-secret").fill("dawn");await page.getByRole("button",{name:"保存并连接",exact:true}).click()
 await expect(page.getByRole("dialog",{name:"添加服务器",exact:true})).toHaveCount(0)
 await page.locator(".remote-row").first().getByRole("button",{name:"新建远端任务",exact:true}).click()
 await page.getByRole("button", { name: "开始对话", exact: true }).click();await expect(page.locator(".conv-remote")).toBeVisible();await 进坞(page,"文件")
}
async function call(page: import("@playwright/test").Page, op:string, request:unknown={}) {return page.evaluate(async({op,request})=>{const r=await (window as any).dawn.invoke(op,request);if(!r.ok)throw new Error(JSON.stringify(r));return r.data},{op,request})}
test("文件夹通过真实界面往返，保留空目录和二进制，批次跨面板可见",async({dawn},testInfo)=>{
 const {page}=dawn;await remote(page)
 const files=page.locator(".right-dock .files-view")
 await files.getByRole("button",{name:"上传",exact:true}).click();await page.getByRole("menuitem",{name:"上传文件夹",exact:true}).click();await page.getByRole("button",{name:"开始上传",exact:true}).click()
 await page.getByRole("button",{name:"传输任务",exact:true}).click();
 const upload=page.locator(".transfer-job").first();await expect(upload.locator(".transfer-state").first()).toHaveText("已完成")
 await upload.getByRole("button",{name:`查看传输：${name}`,exact:true}).click();await expect(upload).toContainText("nested/说明.txt");await expect(upload).toContainText("empty")
 await 进坞(page,"笔记本");await 进坞(page,"文件");await page.getByRole("button",{name:"传输任务",exact:true}).click();await expect(page.locator(".transfer-job").first()).toContainText("已完成")
 await files.getByRole("button",{name:`目录操作：${name}`,exact:true}).click();await page.getByRole("menuitem",{name:"下载文件夹",exact:true}).click();await page.getByRole("button",{name:"开始传输",exact:true}).click()
 const download=page.locator('.transfer-job[data-direction="download"]').first();await expect(download.locator(".transfer-state").first()).toHaveText("已完成")
 const jobs=await call(page,"listTransferBatches");const target=jobs[0].target
 expect(readFileSync(join(target,"nested","说明.txt"),"utf8")).toBe("科研数据\n");expect(existsSync(join(target,"empty"))).toBe(true);expect(readFileSync(join(target,"binary.bin"))).toEqual(Buffer.from([0,1,128,255]));expect(readFileSync(join(target,"zero"))).toHaveLength(0)
 await download.getByRole("button",{name:`查看传输：${name}`,exact:true}).click(); await expect(download.locator(".transfer-entry")).toHaveCount(5)
 const entryColumns=await download.locator(".transfer-entry-line").evaluateAll(rows=>rows.map(row=>{
  const state=row.querySelector(".transfer-state")!.getBoundingClientRect()
  return {left:state.left,right:state.right,height:row.getBoundingClientRect().height}
 }))
 expect(Math.max(...entryColumns.map(c=>c.left))-Math.min(...entryColumns.map(c=>c.left))).toBeLessThanOrEqual(1)
 expect(Math.max(...entryColumns.map(c=>c.right))-Math.min(...entryColumns.map(c=>c.right))).toBeLessThanOrEqual(1)
 expect(entryColumns.every(c=>c.height<=36)).toBe(true)
 await page.getByRole("button",{name:"传输任务",exact:true}).click();
 await expect(page.locator(".transfer-job")).toHaveCount(0);
 const summaryHeight=await page.locator(".transfer-batches").evaluate(el=>el.getBoundingClientRect().height);expect(summaryHeight).toBeLessThan(90);
 await page.screenshot({path:testInfo.outputPath("directory-transfer-compact.png")});
 await page.getByRole("button",{name:"传输任务",exact:true}).click();
 await expect(page.locator(".transfer-entry")).toHaveCount(5);
 await page.screenshot({path:testInfo.outputPath("directory-transfer-light.png")})
 await page.evaluate(()=>{localStorage.setItem("dawn.global.theme","dark");document.documentElement.classList.remove("dawn-light");document.documentElement.classList.add("dawn-dark")})
 await page.screenshot({path:testInfo.outputPath("directory-transfer-dark.png")})
 await dawn.app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0]!.setSize(900,720))
 await page.screenshot({path:testInfo.outputPath("directory-transfer-narrow.png")})
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})
test("权限失败清单与手动重试可见，取消保留已完成文件",async({dawn})=>{
 const {page,app}=dawn;await remote(page);const files=page.locator(".files-view")
 await files.getByRole("button",{name:"输入目录路径",exact:true}).click()
 await files.getByLabel("跳到路径",{exact:true}).fill("/home/dawn/只读");await files.getByLabel("跳到路径",{exact:true}).press("Enter")
 await files.getByRole("button",{name:"上传",exact:true}).click();await page.getByRole("menuitem",{name:"上传文件夹",exact:true}).click();await page.getByRole("button",{name:"开始上传",exact:true}).click()
 await page.getByRole("button",{name:"传输任务",exact:true}).click();
 const failed=page.locator(".transfer-job").first();await expect(failed.locator(".transfer-state").first()).toHaveText("失败");await expect(failed).toContainText("Permission denied")
 await failed.getByRole("button",{name:"重传未完成项",exact:true}).click();await expect(failed).toContainText("Permission denied")
 await files.getByRole("button",{name:"输入目录路径",exact:true}).click()
 await files.getByLabel("跳到路径",{exact:true}).fill("/home/dawn");await files.getByLabel("跳到路径",{exact:true}).press("Enter")
 writeFileSync(join(input,"slow.bin"),Buffer.alloc(4*1024*1024,3))
 await app.evaluate(()=>{process.env.DAWN_FAKE_SSH_TRANSFER_DELAY_MS="40"})
 await files.getByRole("button",{name:"上传",exact:true}).click();await page.getByRole("menuitem",{name:"上传文件夹",exact:true}).click();await page.getByRole("button",{name:"开始上传",exact:true}).click()
 const current=page.locator(".transfer-job").first()
 await expect(current.locator(".transfer-timing")).toHaveText(/上传速度 [\d.]+ [KM]iB\/s.*预计剩余 \d+ 秒/)
 await current.getByRole("button",{name:"取消",exact:true}).click();await expect(current.locator(".transfer-state").first()).toHaveText("已取消")
 await current.getByRole("button",{name:`查看传输：${name}`,exact:true}).click();await expect(current).toContainText("已取消")
 const d=await call(page,"getTransferBatch",{batchId:await current.getAttribute("data-batch-id")});expect(d.entries.some((e:any)=>e.state==="cancelled")).toBe(true)
 expect(d.entries.filter((e:any)=>e.kind==="file"&&e.state==="completed").every((e:any)=>e.transferred===e.size)).toBe(true)
})

test("服务器文件坞混合拖入文件与文件夹，拖出确认下载，取消不创建任务", async ({ dawn }, info) => {
  const { page, dir } = dawn
  await remote(page)
  const downloadRoot = join(dir, "本机下载")
  const folder = join(dir, "测序结果")
  const file = join(dir, "样本信息.csv")
  mkdirSync(downloadRoot)
  mkdirSync(join(folder, "空目录"), { recursive: true })
  mkdirSync(join(folder, "数据"))
  const bytes = Buffer.alloc(4096, Buffer.from([0, 1, 42, 128, 255]))
  writeFileSync(join(folder, "数据", "读数.bin"), bytes)
  writeFileSync(file, "sample,value\nA,5")
  await call(page, "setDownloadDir", { path: downloadRoot })
  const panel = page.locator(".files-view")
  const row = (name: string) => panel.locator(`.tree-row[data-dock-path$="/${name}"]`)
  const root = row("dawn")
  await expect(root).toBeVisible({ timeout: 5000 })
  const box = (await root.boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  const zone = panel.locator(".dock-drag-cancel")
  const drop = async (cancel = false) => {
    for (const type of ["dragEnter", "dragOver", "drop"] as const) {
      const target = cancel && type !== "dragEnter" ? (await zone.boundingBox())! : box
      await cdp.send("Input.dispatchDragEvent", {
        type,
        x: Math.round(target.x + 60),
        y: Math.round(target.y + target.height / 2),
        data: { items: [], files: [folder, file], dragOperationsMask: 1 },
      })
    }
  }
  const jobs = () => call(page, "listTransferBatches")
  const confirm = page.getByRole("dialog", { name: "上传到服务器" })
  await drop(true)
  await expect(zone).toBeHidden()
  await expect(confirm).toHaveCount(0)
  await expect(page.locator(".files-row-note")).toHaveCount(0)
  expect(await jobs()).toHaveLength(0)
  await drop()
  await expect(confirm).toContainText("1 个文件，1 个文件夹", { timeout: 5000 })
  await expect(confirm).toContainText("/home/dawn")
  await confirm.getByRole("button", { name: "取消" }).click()
  expect(await jobs()).toHaveLength(0)
  await drop()
  await confirm.getByRole("button", { name: "开始上传" }).click()
  await expect
    .poll(async () => (await jobs()).map((job: { state: string }) => job.state))
    .toEqual(["completed", "completed"])
  expect(readFileSync(file, "utf8")).toBe("sample,value\nA,5")
  expect(readFileSync(join(folder, "数据", "读数.bin"))).toEqual(bytes)
  await expect(row("测序结果")).toBeVisible()
  await expect(row("样本信息.csv")).toBeVisible()
  await row("样本信息.csv").click({ button: "right" })
  await expect(page.getByRole("menuitem", { name: "下载", exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  const leave = async (name: string) => {
    await row(name).hover()
    await page.mouse.down()
    await page.mouse.move(box.x - 160, box.y + 90, { steps: 6 })
    await expect(panel.locator(".file-drop-hint")).toContainText("松开后确认下载到本机")
    await expect(panel.locator(".file-drop-hint")).toContainText(name)
    await expect(row("测序结果")).toHaveCSS("filter", /blur/)
  }
  await leave("样本信息.csv")
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await expect(panel.locator(".file-drop-layer")).toBeHidden()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await leave("测序结果")
  // A preceding upload positioned its hint near the cursor. That position must
  // not leak into the centered download hint when the same panel is reused.
  const bounds = (await panel.boundingBox())!
  const hint = (await panel.locator(".file-export-hint").boundingBox())!
  expect(Math.abs(hint.x + hint.width / 2 - bounds.x - bounds.width / 2)).toBeLessThan(2)
  await page.screenshot({ path: info.outputPath("drag-download.png"), scale: "css" })
  await page.mouse.up()
  const download = page.getByRole("dialog", { name: "下载文件夹" })
  await expect(download).toContainText(downloadRoot)
  await page.screenshot({ path: info.outputPath("confirm-download.png"), scale: "css" })
  await download.getByRole("button", { name: "选择其他目录…" }).click()
  await expect(download).toContainText(input)
  await download.getByRole("button", { name: "取消" }).click()
  expect(await jobs()).toHaveLength(2)
  for (const [name, title] of [
    ["样本信息.csv", "下载文件"],
    ["测序结果", "下载文件夹"],
  ] as const) {
    await leave(name)
    await page.mouse.up()
    const dialog = page.getByRole("dialog", { name: title, exact: true })
    await expect(dialog).toContainText("/home/dawn/" + name)
    await expect(dialog).toContainText(downloadRoot)
    const before = (await jobs()).length
    if (title === "下载文件夹") await dawn.app.evaluate(() => { process.env.DAWN_FAKE_SSH_TRANSFER_DELAY_MS = "160" })
    await dialog.getByRole("button", { name: "开始传输" }).click()
    await expect.poll(async () => (await jobs()).length).toBe(before + 1)
    if (title === "下载文件夹") {
      await expect(panel.locator(".transfer-timing")).toHaveText(/下载速度 [\d.]+ (Ki)?B\/s.*预计剩余 \d+ 秒/)
      await panel.screenshot({ path: info.outputPath("folder-download.png") })
    }
    await expect.poll(async () => (await jobs())[0].state).toBe("completed")
    await expect(panel.locator(".transfer-timing")).toHaveCount(0)
    await expect(row(name)).toBeVisible()
  }
  expect(readFileSync(join(downloadRoot, "样本信息.csv"), "utf8")).toBe("sample,value\nA,5")
  expect(readFileSync(join(downloadRoot, "测序结果", "数据", "读数.bin"))).toEqual(bytes)
  expect(existsSync(join(downloadRoot, "测序结果", "空目录"))).toBe(true)
})
