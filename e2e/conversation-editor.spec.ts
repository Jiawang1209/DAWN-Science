import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { applyLayout } from "../src/project/science-layout.js"
import { test, expect, 在项目里开会话 } from "./fixtures.js"

test.use({ dawnOptions: { reply: "```python\nprint(42)\n```", realKernels: true } })
test("从回答进入右侧 IDE、拒绝建议、接受并运行，后续对话带上最新脚本", async ({dawn}) => {
  const path = process.env.DAWN_E2E_PYTHON
  test.skip(!path || !existsSync(path), "需设置 DAWN_E2E_PYTHON")
  const {page, workspace} = dawn
  await 在项目里开会话(page)
  await page.evaluate(path => window.dawn!.invoke("setInterpreter",{language:"python",path}),path!)
  const composer=page.locator("main.main textarea.composer-field")
  await composer.fill("给出打印数字的示例")
  await composer.press("Enter")
  const editor=page.locator(".right-dock .code-editor-panel")
  await page.getByRole("button",{name:"在旁边编辑",exact:true}).click()
  const line=editor.locator(".cm-lineNumbers").getByText("1",{exact:true})
  await line.click()
  await page.keyboard.type("print(17)")
  const click=(name:string)=>editor.getByRole("button",{name,exact:true}).click()
  await click("保存脚本")
  const file=join(workspace,"analysis.py")
  await expect.poll(()=>existsSync(file) ? readFileSync(file,"utf8").trim() : "").toBe("print(17)")
  const propose=async()=>{
    await line.click()
    await click("AI 操作")
    await click("改写选区")
    await editor.getByPlaceholder("描述希望如何修改选中代码").fill("改为 42")
    await click("生成建议")
    await expect(composer).toBeInViewport()
    await expect(page.locator(".turns-inner .cm-editor,.turns-inner .ce-review")).toHaveCount(0)
    await expect(editor.locator('[data-kind="del"] code')).toHaveText("print(17)")
    await expect(editor.locator('[data-kind="add"] code')).toHaveText("print(42)")
  }
  await propose()
  await click("拒绝")
  expect(readFileSync(file,"utf8").trim()).toBe("print(17)")
  await propose()
  await click("接受并运行")
  await expect(editor.locator(".kout-text")).toContainText("42",{timeout:15000})
  expect(readFileSync(file,"utf8").trim()).toBe("print(42)")
  await click("收起代码编辑区")
  await expect(editor).toHaveCount(0)
  await composer.fill("继续")
  await composer.press("Enter")
  await expect.poll(()=>JSON.stringify(dawn.requests.at(-1)).includes("当前脚本")).toBe(true)
  expect(JSON.stringify(dawn.requests.at(-1))).not.toContain("尚未重跑")
  expect(JSON.stringify(dawn.requests.at(-1))).toContain("analysis.py")
})

test.describe("分析步骤与 IDE 联动", () => {
  const python = process.env.DAWN_E2E_PYTHON
  const script = "analysis/scripts/compare.py"
  test.use({ dawnOptions: { reply: "## 结果解读\n本次脚本只输出了一个参数。\n## 主要结论\n尚无可供比较的观测。\n## 局限性\n缺少观测数据。", realKernels: true, toolCall: {
    toolName: "bash", args: { command: python + " " + script }, once: true,
  } } })
  test("修改脚本后在右侧更新结果，保留原对话和输入框", async ({ dawn }) => {
    test.skip(!python || !existsSync(python), "需设置 DAWN_E2E_PYTHON")
    const { page, workspace } = dawn
    applyLayout(workspace)
    const file = join(workspace, script)
    writeFileSync(file, "target = 1000\nprint(target)\n")
    await 在项目里开会话(page)
    await page.evaluate(path => window.dawn!.invoke("setInterpreter", { language: "python", path }), python!)
    const composer = page.locator("main.main textarea.composer-field")
    await composer.fill("运行比较脚本")
    await composer.press("Enter")
    const row = page.locator(".conversation-script").filter({ hasText: "compare.py" })
    await row.locator(".conversation-script-head").click()
    const pane = page.locator(".right-dock .code-editor-panel")
    await pane.locator(".cm-lineNumbers").getByText("1", { exact: true }).click()
    await page.keyboard.type("target = 675")
    await pane.getByRole("button", { name: "运行脚本", exact: true }).click()
    await expect(pane.locator(".ce-results")).toContainText("675", { timeout: 15000 })
    await expect(row.locator(".ce-summary")).toContainText("675")
    const reading = row.locator(".ce-reading")
    await expect(reading).toContainText("尚无可供比较的观测")
    await expect(reading.locator(".ce-byline")).toContainText("第 2 次执行")
    await expect(pane).not.toContainText("尚无可供比较的观测")
    expect(JSON.stringify(dawn.requests.at(-1))).toContain("675")
    expect(JSON.stringify(dawn.requests.at(-1))).not.toContain("target = 1000")
    await expect(page.locator(".turns-inner .cm-editor,.turns-inner .ce-results")).toHaveCount(0)
    await expect(composer).toBeInViewport()
    expect(readFileSync(file, "utf8").trim()).toBe("target = 675\nprint(target)")
    expect(existsSync(join(workspace, "results/reports/分析总报告.md"))).toBe(false)
  })
})
