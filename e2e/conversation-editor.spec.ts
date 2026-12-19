import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test, expect, 在项目里开会话 } from "./fixtures.js"

test.use({ dawnOptions: { reply: "```python\nprint(42)\n```", realKernels: true } })
test("在回答中编辑、拒绝建议、接受并运行，后续对话带上最新脚本", async ({dawn}) => {
  const path = process.env.DAWN_E2E_PYTHON
  test.skip(!path || !existsSync(path), "需设置 DAWN_E2E_PYTHON")
  const {page, workspace} = dawn
  await 在项目里开会话(page)
  await page.evaluate(path => window.dawn!.invoke("setInterpreter",{language:"python",path}),path!)
  const composer=page.locator("main.main textarea.composer-field")
  await composer.fill("给出打印数字的示例")
  await composer.press("Enter")
  const editor=page.locator(".conversation-editor").first()
  await page.getByRole("button",{name:"打开脚本",exact:true}).click()
  const line=editor.locator(".cm-lineNumbers").getByText("1",{exact:true})
  await line.click()
  await page.keyboard.type("print(17)")
  const click=(name:string)=>editor.getByRole("button",{name,exact:true}).click()
  await click("保存")
  const file=join(workspace,"analysis.py")
  await expect.poll(()=>existsSync(file) ? readFileSync(file,"utf8").trim() : "").toBe("print(17)")
  const propose=async()=>{
    await line.click()
    await click("AI 重写")
    await editor.getByPlaceholder("描述希望如何修改选中代码").fill("改为 42")
    await click("生成建议")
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
  await expect(page.locator(".code-editor-panel")).toHaveCount(0)
  await composer.fill("继续")
  await composer.press("Enter")
  await expect.poll(()=>JSON.stringify(dawn.requests.at(-1)).includes("当前脚本")).toBe(true)
  expect(JSON.stringify(dawn.requests.at(-1))).not.toContain("尚未重跑")
  expect(JSON.stringify(dawn.requests.at(-1))).toContain("analysis.py")
})
