import { fileAction } from "./file-action.js"
import { showProcessTools } from "./response-actions.js"
import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { test, expect, 在项目里开会话, 进坞, 进设置 } from "./fixtures.js"

async function preview(page: Page) {
  await (await fileAction(page.locator(".right-dock"), "初始化分析目录")).click()
  const dialog = page.getByRole("dialog", { name: "项目文件夹", exact: true })
  await expect(dialog.locator(".layout-paths")).toBeVisible()
  return dialog
}

test("已有项目预览、取消、补齐后自动刷新，重复打开显示已就绪", async ({ dawn }, info) => {
  const { page, workspace } = dawn
  await 在项目里开会话(page)
  await 进坞(page, "文件")
  const tree = page.locator(".right-dock .file-tree")
  await expect(tree).toContainText("README.md")
  await expect(page.getByText("初始化科研目录")).toHaveCount(0)
  const original = readFileSync(join(workspace, "README.md"), "utf8")
  const dialog = await preview(page)
  await expect(dialog).toContainText(workspace.split("/").slice(-2).join("/"))
  await expect(dialog).toContainText("results/figures")
  await expect(dialog).toContainText("AGENTS.md")
  await page.screenshot({scale:"css",path:info.outputPath("existing.png")})
  await dialog.getByText("取消",{exact:true}).click()
  expect(existsSync(join(workspace, "data"))).toBe(false)
  await preview(page)
  await dialog.getByText("确认添加").click()
  await expect(dialog.getByRole("status")).toContainText("已补齐")
  await dialog.getByRole("button", { name: "知道了", exact: true }).click()
  await expect(tree).toContainText("AGENTS.md")
  await expect(tree).toContainText("results")
  expect(readFileSync(join(workspace, "README.md"), "utf8")).toBe(original)
  expect(existsSync(join(workspace, "results/figures"))).toBe(true)
  expect(existsSync(join(workspace, "literature"))).toBe(false)
  await expect(page.locator("main.main textarea.composer-field")).toBeInViewport()
  await page.screenshot({scale:"css",path:info.outputPath("tree.png")})
  await page.locator(".proj-list").getByRole("button",{name:/项目操作/}).first().click()
  await page.getByRole("menuitem", {name:"项目文件夹",exact:true}).click()
  await expect(dialog).toContainText("无需重复创建")
  await expect(dialog.getByText("确认添加")).toHaveCount(0)
})

test("英文界面在预览过期后完整提示原因，重新检查不覆盖新文件", async ({ dawn }) => {
  const { page, workspace } = dawn
  await 在项目里开会话(page)
  await 进坞(page, "文件")
  await 进设置(page, "外观")
  await page.getByRole("radio", { name: "English" }).click()
  await page.getByRole("button", { name: "Back", exact: true }).click()
  await (await fileAction(page.locator(".right-dock"), "Initialize analysis folders", "More file actions")).click()
  const dialog = page.getByRole("dialog", { name: "Project folder", exact: true })
  const confirm = dialog.getByRole("button", { name: "Confirm and add" })
  await expect(confirm).toBeEnabled()
  const guide = join(workspace, "AGENTS.md")
  writeFileSync(guide, "keep this", { flag: "wx" })
  await confirm.click()
  const alert = dialog.getByRole("alert")
  await expect(alert).toBeVisible()
  expect(await alert.innerText()).toMatch(/project.*changed.*preview/i)
  expect(await alert.innerText()).not.toMatch(/[一-龥]/)
  expect(existsSync(join(workspace, "data"))).toBe(false)
  await dialog.getByRole("button", { name: "Check again" }).click()
  await confirm.click()
  await expect(dialog.getByRole("status")).toBeVisible()
  expect(readFileSync(guide, "utf8")).toBe("keep this")
})

test("显示冲突并允许再次检查，已有自定义指令能查看和复制建议", async ({dawn},info) => {
  const {page, workspace} = dawn
  writeFileSync(join(workspace, "results"), "keep")
  mkdirSync(join(workspace, "figures"))
  writeFileSync(join(workspace, "CLAUDE.md"), "keep my rules")
  await 在项目里开会话(page)
  await 进坞(page, "文件")
  const dialog = await preview(page)
  await expect(dialog.getByRole("alert")).toContainText("results")
  await expect(dialog.getByText("确认添加")).toHaveCount(0)
  expect(existsSync(join(workspace,"analysis"))).toBe(false)
  await dialog.getByText("查看建议约定").click()
  await expect(dialog.locator("pre")).toContainText("产物落位")
  await expect(dialog.getByText("复制建议约定")).toBeVisible()
  await page.screenshot({scale:"css",path:info.outputPath("conflict.png")})
  unlinkSync(join(workspace,"results"))
  await dialog.getByText("重新检查").click()
  await dialog.getByText("确认添加").click()
  await expect(dialog.getByRole("status")).toContainText("已补齐")
  expect(existsSync(join(workspace,"results/figures"))).toBe(false)
  expect(existsSync(join(workspace,"AGENTS.md"))).toBe(false)
  expect(readFileSync(join(workspace,"CLAUDE.md"),"utf8")).toBe("keep my rules")
})

test("空项目从工具栏「初始化分析目录」添加缺失目录，创建后空状态消失", async ({dawn}) => {
  const {page, workspace} = dawn
  unlinkSync(join(workspace, "README.md"))
  await 在项目里开会话(page)
  await 进坞(page, "文件")
  const hint=page.locator(".file-tree").getByText("暂无可显示的文件")
  await expect(hint).toBeVisible()
  const dialog=await preview(page)
  await dialog.getByText("确认添加").click()
  await dialog.getByRole("button", { name: "知道了", exact: true }).click()
  await expect(hint).toHaveCount(0)
  await expect(page.locator(".file-tree")).toContainText("README.md")
})

test.describe("原始输入保护", () => {
  test.use({ dawnOptions: { toolCall: { toolName: "write", args: { path: "data/raw/input.csv", content: "changed" }, once: true } } })

  test("完全访问也会拒绝 write 覆盖原始输入，并提示衍生数据位置", async ({ dawn }) => {
    const { page, workspace } = dawn
    mkdirSync(join(workspace, "data/raw"), { recursive: true })
    const input = join(workspace, "data/raw/input.csv")
    writeFileSync(input, "original")
    await 在项目里开会话(page)
    await expect(page.locator(".composer-tools .perm-pill-trigger")).toHaveText(/^完全访问/)
    await page.locator("main.main textarea.composer-field").fill("更新样例文件")
    await page.keyboard.press("Enter")
    const tool = (await showProcessTools(page)).and(page.locator('[data-tool-name="write"]')).first()
    await expect(tool).toHaveAttribute("data-status", "error")
    await tool.locator(".tool-head").click()
    await expect(tool.locator(".tool-result")).toContainText("data/processed/")
    expect(readFileSync(input, "utf8")).toBe("original")
  })
})

test.describe("手动生成报告", () => {
  const python = process.env.DAWN_E2E_PYTHON
  test.use({ dawnOptions: { reply: "## 分析方法\n用算术平均值描述样本。\n## 结果解读\n三项观测的均值为 4。\n## 主要结论\n本例均值与中间一项相同。\n## 局限性\n只作描述性比较。", toolCall: {
    toolName: "bash", args: { command: python + " analysis/scripts/01_分组统计.py" }, once: true,
  } } })

  test("点击生成后更新 README，可从总报告打开分步记录", async ({ dawn }, info) => {
    test.skip(!python || !existsSync(python), "需设置 DAWN_E2E_PYTHON")
    const { page, workspace } = dawn
    await 在项目里开会话(page)
    await 进坞(page, "文件")
    const dialog = await preview(page)
    await dialog.getByText("确认添加").click()
    await dialog.getByRole("button", { name: "知道了" }).click()
    const dock = page.locator(".right-dock")
    await dock.locator(".file-tree").getByText("README.md", { exact: true }).click()
    // Exercise keyboard navigation in the overflow menu even on wide displays.
    const sash = page.getByRole("separator", { name: "调整面板宽度", exact: true })
    const steps = Math.ceil((Number(await sash.getAttribute("aria-valuenow")) - 340) / 16)
    for (let i = 0; i < steps; i++) await sash.press("ArrowRight")
    const reportButton = dock.getByRole("button",{name:"生成报告",exact:true})
    const more = dock.getByRole("button", {name:"更多文件操作",exact:true})
    const publish = page.getByRole("menuitem", {name:"生成报告",exact:true})
    await more.click()
    await expect(publish).toBeDisabled()
    await expect(publish).toContainText("尚无可用的分析步骤")
    await page.keyboard.press("Escape")
    writeFileSync(join(workspace, "analysis/scripts/01_分组统计.py"), [
      'from pathlib import Path',
      'mean = sum([2, 4, 6]) / 3',
      'print("mean =", mean)',
      'Path("results/tables/mean.csv").write_text(f"group,mean\\nA,{mean}\\n")',
      `Path("results/figures/mean.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="20" height="40" /></svg>')`,
    ].join("\n"))
    await page.locator("main.main textarea.composer-field").fill("运行已有的分析脚本")
    await page.keyboard.press("Enter")
    await expect(page.locator(".composer-card").getByRole("button",{name:"生成报告",exact:true})).toHaveCount(0)
    await more.click()
    await expect(publish).toBeEnabled({timeout: 15000})
    await expect(publish).toBeInViewport()
    await expect(publish.locator("svg")).toBeVisible()
    const folders = page.getByRole("menuitem", {name:"初始化分析目录",exact:true})
    await folders.focus()
    await page.keyboard.press("ArrowDown")
    await expect(publish).toBeFocused()
    await page.getByRole("menu", {name:"更多文件操作"}).screenshot({ path: info.outputPath("report-ready.png") })
    await expect(dock.locator(".files-breadcrumbs button")).toHaveCount(1)
    await expect(dock.locator(".file-tree .tree-row").getByText("workspace", {exact:true})).toHaveCount(0)
    expect(existsSync(join(workspace,"results/reports/分析总报告.md"))).toBe(false)
    await publish.click()
    await expect.poll(()=>readFileSync(join(workspace,"README.md"),"utf8")).toContain("查看分析总报告")
    await expect(dock.getByText("mean = 4.0", {exact:true})).toBeVisible()
    await expect(dock.getByText("本例均值与中间一项相同。", {exact:true})).toBeVisible()
    await expect(dock.getByRole("cell", {name: "4.0", exact:true})).toBeVisible()
    await expect(dock.getByRole("img", {name:"mean"})).toBeVisible()
    await dock.getByRole("button",{name:"展开阅读",exact:true}).click()
    await expect(reportButton).toHaveCount(1)
    await reportButton.click()
    await expect(reportButton).toBeEnabled()
    await dock.getByRole("button",{name:"还原",exact:true}).click()
    await more.click()
    await expect(publish).toBeEnabled()
    await page.keyboard.press("Escape")
    expect(dawn.requests).toHaveLength(3)
    await expect(reportButton).toHaveCount(0)
    await expect(dock.getByRole("button", {name:/深度撰写|确认撰写/})).toHaveCount(0)
    await dock.getByText("1. 分组统计", {exact:true}).click()
    await expect(dock.getByText("调用命令", {exact:true})).toBeVisible()
    await dock.getByText("analysis/scripts/01_分组统计.py", {exact:true}).first().click()
    const pane = page.locator(".code-editor-panel")
    await pane.locator(".cm-lineNumbers").getByText("2", {exact:true}).click()
    await pane.getByRole("toolbar",{name:"AI 操作"}).getByRole("button", {name:"添加到对话"}).click()
    await expect(page.locator("main.main")).toContainText("01_分组统计.py · L2")
    expect(dawn.requests).toHaveLength(3)
    await expect(page.locator("main.main textarea.composer-field")).toBeInViewport()
    await 进坞(page, "概览")
    const usage = dock.locator(".token-ledger")
    await expect(usage).toContainText("对话 · 1 轮")
    await expect(usage).toContainText("总报告 · 1 次")
    // Only the chat reply and report synthesis
    // supply receipts, each with 12 input and 8 output tokens.
    await expect(usage.locator("tbody td")).toHaveText(["12","8","0","12","8","0"])
    await expect(dock.locator(".token-summary")).toContainText("40 tokens")
    expect(dawn.requests).toHaveLength(3)
  })
})
