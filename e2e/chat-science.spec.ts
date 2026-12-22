import { fileAction } from "./file-action.js"
import { applyLayout } from "../src/project/science-layout.js"
import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { createHash } from "node:crypto"
import JSZip from "jszip"
import { test, expect, 在项目里开会话, 进坞, type DawnFixture } from "./fixtures.js"
import type { Page } from "@playwright/test"
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
async function send(page: Page, text: string) {
  await page.locator(".conversation .composer textarea").fill(text)
  await button(page, "发送").click()
}
async function prepare({ page }: DawnFixture, language: "python" | "R", prompt?: string) {
  await 在项目里开会话(page)
  const path = language === "R" ? process.env.DAWN_E2E_R : process.env.DAWN_E2E_PYTHON
  test.skip(!path || !existsSync(path), "Set DAWN_E2E_R and DAWN_E2E_PYTHON or use npm run test:science")
  expect(
    (await page.evaluate((req) => window.dawn!.invoke("setInterpreter", req), { language, path: path! })).ok,
  ).toBe(true)
  await send(page, prompt ?? "用" + language + "输出 42")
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
      await expect(page.getByRole("menuitem", { name: "核对本次输出" })).toHaveCount(0)
      await expect(page.locator(".conversation .result-inspector")).toHaveCount(0)
      await page.getByRole("menuitem", { name: "打包本次执行" }).click()
      const archive = join(dawn.workspace, "run.zip")
      await dawn.app.evaluate(({ BrowserWindow }, path) => {
        BrowserWindow.getAllWindows()[0]!.webContents.session.once("will-download", (_event, item) =>
          item.setSavePath(path),
        )
      }, archive)
      await expect(page.getByRole("dialog", { name: "打包本次执行" })).toBeVisible()
      await expect(page.locator(".conversation .result-inspector")).toHaveCount(0)
      await expect(button(page, "生成复现 ZIP")).toBeInViewport()
      await page.screenshot({ path: info.outputPath("pack.png") })
      await button(page, "生成复现 ZIP").click()
      // 下载刚创建目标文件时可能还是空的。等到 ZIP 目录可读，再逐项核对内容和校验值。
      let zip!: JSZip
      await expect(async () => {
        zip = await JSZip.loadAsync(readFileSync(archive))
      }).toPass({ timeout: 25_000 })
      const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"))
      const record = JSON.parse(await zip.file(manifest.executions[0].record)!.async("string"))
      expect(record.status).toBe("ok")
      expect(await zip.file(manifest.report)!.async("string")).toContain("42")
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
test.describe("内核文本与执行过程", () => {
  test.use({ dawnOptions: {
    realKernels: true,
    toolCall: { toolName: "run_code", args: {
      language: "python",
      code: [
        'print("样地    样本数    均值    标准差")',
        'for i in range(12): print(f"S{i+1:02}       10    {18+i:.1f}       2.5")',
        'raise AttributeError("Legend has no attribute set_fontsize")',
      ].join("\n"),
      description: "汇总样地数据并绘图",
    } },
    reply: "已汇总 12 个样地的数据。设置图例字号时出错，图还没有生成。",
  } })
  test("表格随代码收起，错误、修复与最终回复保留在外", async ({ dawn }, info) => {
    await prepare(dawn, "python", "用 Python 汇总各样地数据并绘图")
    const chat = dawn.page.locator(".conversation")
    await expect(chat.locator(".kout-ename")).toContainText("set_fontsize")
    await expect(chat.getByText(/已汇总 12 个样地的数据/)).toBeVisible()
    await chat.screenshot({ path: info.outputPath("chat.png") })
    await expect(chat.locator(".kout-text")).toHaveCount(0)
    await expect(button(dawn.page, "AI 修复")).toBeVisible()
    await chat.locator(".response-process-head").click()
    await chat.locator(".response-phase-head").click()
    const tool = chat.locator('[data-tool-name="run_code"]')
    await tool.locator(".tool-head").click()
    const text = tool.locator(".kout-text").last()
    await expect(text).toContainText("S12")
    await text.hover()
    await expect(tool.getByRole("button", { name: "打开执行快照" }).last()).toBeVisible()
    await chat.screenshot({ path: info.outputPath("expanded.png") })
    await tool.getByRole("button", { name: "结果操作" }).last().click()
    await expect(dawn.page.getByRole("menuitem", { name: "导出当前输出" })).toBeVisible()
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
    test("prints raw kernel results without a manual checklist", async ({ dawn }, info) => {
      const { page } = dawn
      await prepare(dawn, language, "用 " + language + " 输出各站点的温度记录")
      await button(page, "运行此代码块").click({ timeout: 8000 })
      const out = page.locator(".conversation .science-output").last()
      await expect(out).toContainText("c,Inf", { timeout: 15000 })
      await expect(out.locator(".kout-text")).toHaveText("site,temp\na,-2.5\nb,NA\nc,Inf")
      await expect(out.locator("input,table,.result-inspector")).toHaveCount(0)
      await page.mouse.move(2, 2)
      await page.screenshot({ path: info.outputPath("output.png") })
      await out.hover()
      await button(page, "结果操作").click()
      await expect(page.getByRole("menuitem", { name: "导出当前输出" })).toBeVisible()
      await expect(page.getByRole("menuitem", { name: "核对本次输出" })).toHaveCount(0)
    })
  })

test("confirmed project rules accompany new conversations until disabled", async ({ dawn }, info) => {
  const { page } = dawn
  await 在项目里开会话(page)
  const open = async () => {
    await button(page, "添加内容").click()
    await page.getByRole("menuitem", { name: "项目研究笔记" }).click({ timeout: 5000 })
    await button(page, "项目研究规则").click()
  }
  const close = () => button(page, "关闭项目笔记").click()
  await open()
  await page.getByRole("button", { name: /新增约定/ }).click()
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
  await expect.poll(() => JSON.stringify(dawn.requests).includes(rule), { timeout: 7000 }).toBe(true)
  await expect(last.locator(".text")).toHaveText("整理本项目的分组方式")
  await expect(last).not.toContainText("project-rules")
  await open()
  await button(page, "调整此规则").click()
  await page.getByRole("checkbox", { name: /自动附带此规则/ }).uncheck()
  await button(page, "更新研究规则").click()
  await close()
  await send(page, "只核对单位")
  await expect.poll(() => JSON.stringify(dawn.requests).includes("只核对单位")).toBe(true)
  const nextRequest = dawn.requests.find(req => JSON.stringify(req).includes("只核对单位"))
  expect(JSON.stringify(nextRequest)).not.toContain(rule)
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
        reply: "## 分析方法\n准备样本并复核。\n## 结果解读\n修复后得到计算结果。\n## 主要结论\n复核值为 42。\n## 局限性\n仅作运行验证。",
        toolCall: steps.map((code,i) => ({ toolName: "run_code", args: { language, code, analysisStep:i===0?{number:1,plan:["准备样本","计算","复核结果"]}:{number:i===4?3:2} } })),
      },
    })
    test("feeds quality back, blocks duplicate side effects and continues after correction", async ({
      dawn,
    }) => {
      applyLayout(dawn.workspace)
      await prepare(dawn, language)
      await expect
        .poll(() => JSON.stringify(dawn.requests).includes("缺失标记 1"), { timeout: 18000 })
        .toBe(true)
      await expect
        .poll(() => JSON.stringify(dawn.requests).includes("未重复执行"), { timeout: 15000 })
        .toBe(true)
      await expect.poll(()=>JSON.stringify(dawn.requests).includes("计划步骤已执行完毕"), { timeout: 15000 }).toBe(true)
      const process = dawn.page.locator(".conversation .response-process").last()
      await process.locator(".response-process-head").click()
      await process.locator(".response-phase-head").last().click()
      const lastRun = process.locator('[data-tool-name="run_code"]').last()
      await lastRun.locator(".tool-head").click()
      await expect(lastRun.locator(".kout-text").last()).toContainText("42")
      const read = (path: string) => readFileSync(join(dawn.workspace, path), "utf8")
      const report = "results/reports/分析总报告.md"
      expect(existsSync(join(dawn.workspace, report))).toBe(false)
      await 进坞(dawn.page,"文件")
      await (await fileAction(dawn.page.locator(".right-dock"), "生成报告")).click()
      await expect.poll(()=>existsSync(join(dawn.workspace, report))).toBe(true)
      const overview = read(report)
      expect(overview).toContain("3 步已运行")
      expect(overview).toContain("42")
      expect(overview).not.toContain("待执行")
      expect(read("README.md")).toContain("查看分析总报告")
      const retry = read("results/reports/02_计算.md")
      expect(retry).toContain("第 1 次执行 · 失败")
      expect(retry).toContain("第 2 次执行 · 已运行")
      expect(retry).not.toContain("第 3 次执行")
      await expect(dawn.page.locator(".code-editor-panel")).toHaveCount(0)
    })
  })

test.describe("ordinary comparison in chat", () => {
  const code = `import matplotlib.pyplot as plt
a, b = [12, 15, 17, 21, 24], [12, 14, 15, 14, 13]
fig, axes = plt.subplots(1, 2, figsize=(8, 3), sharey=True, layout="constrained")
for ax, series, name, color in zip(axes, (a, b), ("Site A", "Site B"), ("#147d73", "#b45c27")):
    ax.plot(range(1, 6), series, "o-", color=color, linewidth=2)
    ax.set(title=name, xlabel="Day", xticks=range(1, 6), ylim=(10,26))
    ax.spines[["right","top"]].set_visible(False)
    ax.grid(axis="y", alpha=.2)
axes[0].set_ylabel("Temperature (°C)")
plt.show()`
  const reply = "A 站从 12°C 持续升到 24°C。B 站第 3 天升到 15°C，随后回落到 13°C。最后一天两站相差 11°C。"
  test.use({
    dawnOptions: {
      realKernels: true,
      reply,
      toolCall: { toolName: "run_code", args: { language: "python", code } },
    },
  })
  test("shows the requested figures and answer without verification or comparison UI", async ({
    dawn,
  }, info) => {
    const page = dawn.page
    await page.setViewportSize({ width: 1280, height: 1320 })
    await prepare(
      dawn,
      "python",
      "帮我画两张图，看看两个站点这五天的气温有什么差别。A 站 12、15、17、21、24，B 站 12、14、15、14、13，单位是 °C。",
    )
    const figure = page.locator(".conversation .kout-img").last()
    await expect(figure).toBeVisible({ timeout: 25000 })
    await expect(page.getByText(reply, { exact: false }).last()).toBeVisible({ timeout: 10000 })
    await expect(page.locator(".code-editor-panel, .result-inspector, .redraw-pair, dialog[open]")).toHaveCount(
      0,
    )
    await page.mouse.move(1, 1)
    await expect(page.getByText(reply, { exact: false }).last()).toBeInViewport({ ratio: 0.99 })
    await expect(figure).toBeInViewport({ ratio: 0.95 })
    await expect(page.locator(".conversation .turn-usage").last()).toBeInViewport({ ratio: 0.99 })
    await page.screenshot({ path: info.outputPath("chat.png") })
    await figure.click({ button: "right" })
    await expect(page.getByRole("menuitem", { name: "添加到对话" })).toBeVisible()
    await expect(page.getByRole("menuitem", { name: /核对本次输出|对照重绘版本/ })).toHaveCount(0)
  })
})
