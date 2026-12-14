import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { createHash } from "node:crypto"
import JSZip from "jszip"
import { test, expect, 在项目里开会话, type DawnFixture } from "./fixtures.js"
import type { Page } from "@playwright/test"
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
async function send(page: Page, text: string) {
  await page.locator(".conversation .composer textarea").fill(text)
  await button(page, "发送").click()
}
async function prepare({ page }: DawnFixture, language: "python" | "R") {
  await 在项目里开会话(page)
  const path = language === "R" ? process.env.DAWN_E2E_R : process.env.DAWN_E2E_PYTHON
  test.skip(!path || !existsSync(path), "Set DAWN_E2E_R and DAWN_E2E_PYTHON or use npm run test:science")
  expect(
    (await page.evaluate((req) => window.dawn!.invoke("setInterpreter", req), { language, path: path! })).ok,
  ).toBe(true)
  await send(page, "用" + language + "输出 42")
}
for (const language of ["python", "R"] as const)
  test.describe(language, () => {
    test.use({ dawnOptions: { reply: "```" + language + "\nprint(42)\n```", realKernels: true } })
    test("chat block executes and links its own result without IDE", async ({ dawn }, info) => {
      const { page } = dawn
      await prepare(dawn, language)
      await button(page, "运行此代码块").click({ timeout: 8000 })
      await expect(page.locator(".conversation .kout-text").last()).toContainText("42", { timeout: 15000 })
      await expect(button(page, "重跑此代码块")).toBeVisible()
      await button(page, "查看第 1 次执行").click()
      await expect(page.locator(".code-editor-panel")).toHaveCount(0)
      await page.locator(".conversation .science-output").last().hover()
      await button(page, "结果操作").click({ timeout: 4000 })
      await page.getByRole("menuitem", { name: "核对本次输出" }).click()
      await page.getByLabel("期望数值").fill("999")
      await expect(page.getByText("数值超出预期")).toBeVisible()
      await page.getByLabel("期望数值").fill("42")
      await expect(page.getByText("数值符合预期")).toBeVisible()
      await page.screenshot({ path: info.outputPath("block.png") })
      await button(page, "关闭结果工具").click()
      await page.locator(".conversation .science-output").last().hover()
      await button(page, "结果操作").click({ timeout: 4000 })
      await page.getByRole("menuitem", { name: "打包本次执行" }).click()
      const archive = join(dawn.workspace, "run.zip")
      await dawn.app.evaluate(({ BrowserWindow }, path) => {
        BrowserWindow.getAllWindows()[0]!.webContents.session.once("will-download", (_event, item) =>
          item.setSavePath(path),
        )
      }, archive)
      await expect(button(page, "生成复现 ZIP")).toBeInViewport()
      await page.screenshot({ path: info.outputPath("pack.png") })
      await button(page, "生成复现 ZIP").click()
      await expect.poll(() => existsSync(archive)).toBe(true)
      const zip = await JSZip.loadAsync(readFileSync(archive))
      const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"))
      const record = JSON.parse(await zip.file(manifest.executions[0].record)!.async("string"))
      expect(record.status).toBe("ok")
      expect(JSON.stringify(record.outputs)).toContain("42")
      expect(await zip.file(manifest.script)!.async("string")).toContain("print(42)")
      for (const entry of (await zip.file("SHA256SUMS")!.async("string")).trim().split("\n")) {
        const [hash, path] = entry.split("  ")
        expect(
          createHash("sha256")
            .update(await zip.file(path!)!.async("nodebuffer"))
            .digest("hex"),
        ).toBe(hash)
      }
      await button(page, "关闭结果工具").click()
      await page.locator(".conversation .science-output").last().hover()
      await button(page, "结果操作").click({ timeout: 4000 })
      await page.getByRole("menuitem", { name: "解释本次输出" }).click()
      await expect(page.locator(".conversation .composer textarea")).toHaveValue(/42/)
      await expect(page.locator(".code-editor-panel")).toHaveCount(0)
    })
    test("repair after closing IDE and rerun in chat", async ({ dawn }, info) => {
      const { page } = dawn
      await prepare(dawn, language)
      await button(page, "在旁边编辑").click()
      await page.locator(".code-editor-panel .cm-content").fill("print(missing_name)")
      await button(page, "运行脚本").click()
      await expect(button(page, "AI 修复")).toBeVisible()
      await button(page, "收起代码编辑区").click()
      await expect(page.locator(".code-editor-panel")).toHaveCount(0)
      await button(page, "AI 修复").click({ timeout: 6000 })
      await page.getByText("查看修复片段", { exact: true }).click({ timeout: 7000 })
      await expect(page.locator(".repair-source pre")).toHaveText("print(42)")
      await button(page, "撤回本次修复").click()
      await button(page, "AI 修复").click({ timeout: 6000 })
      await button(page, "运行修复后的代码").click({ timeout: 7000 })
      await expect(page.locator(".conversation .kout-text").last()).toContainText("42")
      await expect(page.locator(".code-editor-panel")).toHaveCount(0)
      await page.screenshot({ path: info.outputPath("repaired.png") })
    })
    test("direct edits survive closed IDE", async ({ dawn }) => {
      const { page } = dawn
      await prepare(dawn, language)
      await button(page, "在旁边编辑").click()
      const editor = page.locator(".code-editor-panel .cm-content")
      await editor.fill("print(41)")
      await button(page, "收起代码编辑区").click()
      await send(page, "直接修改输出为42")
      await expect(button(page, "回到原脚本")).toBeVisible({ timeout: 7000 })
      await expect(editor).toHaveCount(0)
      await button(page, "回到原脚本").click()
      await expect(editor).toContainText("print(42)")
    })
  })
for (const language of ["python", "R"] as const)
  test.describe("agent " + language, () => {
    test.use({
      dawnOptions: {
        reply: "```" + language + "\nprint(42)\n```",
        realKernels: true,
        toolCall: { toolName: "run_code", args: { language, code: "print(missing_name)" }, say: "计算结果" },
      },
    })
    test("agent error can retry once without manual code", async ({ dawn }, info) => {
      const { page } = dawn
      await prepare(dawn, language)
      await expect(page.locator(".conversation .kout-ename").last()).toContainText("missing_name", {
        timeout: 15000,
      })
      await expect(button(page, "AI 修复")).toBeVisible({ timeout: 5000 })
      await expect(button(page, "修复并重跑一次")).toBeInViewport({ ratio: 0.99 })
      await page.screenshot({ path: info.outputPath("failure.png") })
      await button(page, "修复并重跑一次").click()
      await expect(page.locator(".conversation .kout-text").last()).toContainText("42", { timeout: 10000 })
      await expect(button(page, "修复并重跑一次")).toHaveCount(0)
      await expect(page.locator(".code-editor-panel")).toHaveCount(0)
      await page.screenshot({ path: info.outputPath("success.png") })
    })
  })
test("project notes persist locally and require explicit insertion", async ({ dawn }, info) => {
  const { page } = dawn
  await 在项目里开会话(page)
  const open = async () => {
    await button(page, "添加内容").click()
    await page.getByRole("menuitem", { name: "项目研究笔记" }).click({ timeout: 4000 })
  }
  const chat = page.locator(".conversation .composer textarea")
  const notes = page.getByLabel("分析进度笔记")
  await open()
  await notes.fill("生物量单位为 g/m²，按站点分组。")
  await button(page, "记住本次进度").click()
  await button(page, "关闭项目笔记").click()
  await 在项目里开会话(page)
  await expect(chat).toHaveValue("")
  await open()
  await expect(notes).toHaveValue(/按站点/)
  await page.screenshot({ path: info.outputPath("notes.png") })
  await button(page, "带入分析笔记").click()
  await expect(chat).toHaveValue(/按站点/)
  await open()
  await button(page, "清除本机笔记").click()
  await button(page, "关闭项目笔记").click()
  await open()
  await expect(notes).not.toHaveValue(/按站点/)
})

for (const language of ["python", "R"] as const)
  test.describe("guard " + language, () => {
    test.use({
      dawnOptions: {
        reply: "```" + language + "\nprint(123456)\n```",
        realKernels: true,
        toolCall: {
          toolName: "run_code",
          args: { language, code: "print(abs(missing_name))" },
          say: "计算结果",
        },
      },
    })
    test("does not auto retry arbitrary calls", async ({ dawn }) => {
      await prepare(dawn, language)
      await expect(button(dawn.page, "AI 修复")).toBeVisible({ timeout: 15000 })
      await expect(button(dawn.page, "修复并重跑一次")).toHaveCount(0)
      await expect(dawn.page.locator(".code-editor-panel")).toHaveCount(0)
    })
  })

for (const language of ["R", "python"] as const)
  test.describe("column checks " + language, () => {
    const rows = "site,temp\\na,-2.5\\nb,NA\\nc,Inf"
    const code = (language === "R" ? "cat" : "print") + '("' + rows + '")'
    test.use({ dawnOptions: { reply: "```" + language + "\n" + code + "\n```", realKernels: true } })
    test("checks row counts and column anomalies from the kernel", async ({ dawn }, info) => {
      const { page } = dawn
      await prepare(dawn, language)
      await button(page, "运行此代码块").click({ timeout: 8000 })
      const out = page.locator(".conversation .science-output").last()
      await expect(out).toContainText("c,Inf", { timeout: 15000 })
      await out.hover()
      await button(page, "结果操作").click()
      await page.getByRole("menuitem", { name: "核对本次输出" }).click()
      const rows = page.getByLabel("期望行数")
      await rows.fill("4")
      await expect(page.getByText("行数差异 -1")).toBeVisible()
      await rows.fill("3")
      await expect(page.getByText("行数符合预期")).toBeVisible()
      await page.getByText("逐列检查").click()
      await expect(page.locator(".research-columns tbody tr").last().locator("td")).toHaveText([
        "temp",
        "1",
        "1",
        "-2.5 … -2.5",
      ])
      await page.locator(".research-columns").scrollIntoViewIfNeeded()
      await page.screenshot({ path: info.outputPath("quality.png") })
    })
  })

test("confirmed project rules accompany new conversations until disabled", async ({ dawn }, info) => {
  const { page } = dawn
  await 在项目里开会话(page)
  const open = async () => {
    await button(page, "添加内容").click()
    await page.getByRole("menuitem", { name: "项目研究笔记" }).click({ timeout: 5000 })
    await page.getByText(/项目研究规则 ·/).click()
  }
  const close = () => button(page, "关闭项目笔记").click()
  await open()
  const rule = "生物量使用 g/m²，按样地分组"
  await page.getByLabel("分组、单位或分析约定").fill(rule)
  await page.getByLabel("规则来源（可选）").fill("取样方案")
  await page.getByRole("checkbox", { name: /自动附带此规则/ }).check()
  await button(page, "记录研究规则").click()
  await expect(page.getByText(rule)).toBeVisible()
  await page.screenshot({ path: info.outputPath("rules.png") })
  await close()
  await 在项目里开会话(page)
  await send(page, "整理本项目的分组方式")
  const last = page.locator(".conversation .turn.user").last()
  await expect(last).toContainText(rule, { timeout: 7000 })
  await open()
  await button(page, "调整此规则").click()
  await page.getByRole("checkbox", { name: /自动附带此规则/ }).uncheck()
  await button(page, "更新研究规则").click()
  await close()
  await send(page, "只核对单位")
  await expect(last).toContainText("只核对单位")
  await expect(last).not.toContainText(rule)
  await open()
  await button(page, "移除此规则").click()
  await close()
  await open()
  await expect(page.getByText(rule, { exact: true })).toHaveCount(0)
})

// The model is scripted, but the variable and side effect live in a real kernel.
// If the failed call were replayed, the final value would be 43.
for (const language of ["R", "python"] as const)
  test.describe("sequential research " + language, () => {
    const fail =
      language === "R"
        ? "attempts <- attempts + 1\nprint(missing_input)"
        : "attempts += 1\nprint(missing_input)"
    const steps = [
      language === "R"
        ? 'attempts <- 0\ncat("site,x\\na,NA\\nb,2")'
        : 'attempts = 0\nprint("site,x\\na,NA\\nb,2")',
      fail,
      fail,
      language === "R" ? "fixed <- 41" : "fixed = 41",
      "print(fixed + attempts)",
    ]
    test.use({
      dawnOptions: {
        realKernels: true,
        reply: "已完成连续计算",
        toolCall: steps.map((code) => ({ toolName: "run_code", args: { language, code } })),
      },
    })
    test("feeds quality back, blocks duplicate side effects and continues after correction", async ({
      dawn,
    }) => {
      await prepare(dawn, language)
      await expect
        .poll(() => JSON.stringify(dawn.requests).includes("缺失标记 1"), { timeout: 18000 })
        .toBe(true)
      await expect
        .poll(() => JSON.stringify(dawn.requests).includes("未重复执行"), { timeout: 15000 })
        .toBe(true)
      await expect(dawn.page.locator(".conversation .kout-text").last()).toContainText("42", { timeout: 15000 })
      await expect(dawn.page.locator(".code-editor-panel")).toHaveCount(0)
    })
  })
