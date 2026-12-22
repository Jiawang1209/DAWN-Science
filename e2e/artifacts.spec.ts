/**
 * 产物（2026-08-26 · Task 13）。**跑真实构建产物。**
 *
 * 两条链路：
 *   1. 原生会话：假模型吐一个 `write` → pi 真的执行 → 工具包装器拍 git 快照 →
 *      agent 轮下面出现 GENERATED 条 → 点 chip 进坞「产物」格预览 → 回到清单。
 *   2. 外部 CLI 会话：文件操作不可见，**只能说「不知道」**，不列 agent 声称的文件
 *      （不变式 5：不知道不等于没改，也不等于改了）。
 */
import { writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { test, expect, 在项目里开会话, 开一段临时会话, 用某个agent开一段, 等进了对话 } from "./fixtures.js"

test.describe("产物：对话里的 GENERATED 条与坞的「产物」格", () => {
  test.use({
    dawnOptions: {
      gitInit: true,
      toolCall: {
        toolName: "write",
        args: { path: "outputs/volcano_data.csv", content: "gene,log2FC,padj\nTP53,2.1,0.001\n" },
        say: "我先把数据写出来。",
      },
    },
  })

  test("write 新建一个 csv → 产物条 → 点 chip 进坞预览 → 回到清单", async ({ dawn }) => {
    const { page } = dawn
    await 在项目里开会话(page)
    const 框 = page.getByPlaceholder(/输入问题/)
    await 框.fill("生成一份火山图数据")
    await 框.press("Enter")

    const 条 = page.getByRole("group", { name: "本轮生成的文件" })
    await expect(条).toBeVisible({ timeout: 60_000 })
    await expect(条.getByText("已生成 1 个文件")).toBeVisible()
    await 条.getByRole("button", { name: "打开产物 outputs/volcano_data.csv", exact: true }).click()

    await expect(page.getByRole("tab", { name: "分析结果", exact: true })).toHaveAttribute("aria-selected", "true")
    await expect(page.locator(".preview")).toBeVisible()
    await expect(page.locator(".artifacts-preview").getByRole("button", { name: "收起预览", exact: true })).toHaveCount(1)
    await page.locator(".artifacts-preview").getByRole("button", { name: "收起预览", exact: true }).click()
    // `exact`：对话里的工具行「✓ write outputs/volcano_data.csv」也含这个子串（按名字找东西是子串匹配）
    await expect(page.locator(".right-dock").getByText("outputs/", { exact: true })).toBeVisible()
    // 限在坞里、精确整条相对路径（清单行按钮的 aria-label 就是 a.path）：对话里的 chip 同名，不能靠 first() 蒙混
    await expect(
      page.locator(".right-dock").getByRole("button", { name: "outputs/volcano_data.csv", exact: true }),
    ).toBeVisible()
  })
})

/**
 * **临时会话也要有产物**（2026-08-26 首用回归——作者的原话场景）。
 *
 * 临时会话住在 `scratch/<ts>/`，不是 git 仓库。此前探针在非 git 一律不观察，
 * 于是作者第一次真用就撞上满屏「本轮产出未知」。现在非 git 走文件系统探针（前后各扫一遍）。
 * 这条**不 `gitInit`**，走的就是那条临时会话。
 */
test.describe("临时会话（非 git）：同样出 GENERATED 条", () => {
  test.use({
    dawnOptions: {
      toolCall: {
        toolName: "write",
        args: { path: "outputs/volcano_data.csv", content: "gene,log2FC,padj\nTP53,2.1,0.001\n" },
        say: "我先把数据写出来。",
      },
    },
  })

  test("临时会话里 write 新建一个 csv → 产物条 → 点 chip 进坞预览", async ({ dawn }) => {
    const { page } = dawn
    await 开一段临时会话(page)
    const 框 = page.getByPlaceholder(/输入问题/)
    await 框.fill("生成一份火山图数据")
    await 框.press("Enter")

    const 条 = page.getByRole("group", { name: "本轮生成的文件" })
    await expect(条).toBeVisible({ timeout: 60_000 })
    await expect(条.getByText("已生成 1 个文件")).toBeVisible()
    await expect(page.getByText("本轮产出未知")).toHaveCount(0)
    await 条.getByRole("button", { name: "打开产物 outputs/volcano_data.csv", exact: true }).click()

    await expect(page.getByRole("tab", { name: "分析结果", exact: true })).toHaveAttribute("aria-selected", "true")
    await expect(page.locator(".preview")).toBeVisible()
  })
})

/**
 * **只读的一轮不许标成「产出未知」**（2026-08-26，审查 A）。
 *
 * `read` 不在探针白名单里，此前从不发 `tool_files`——于是一段只 read 的普通对话
 * 在 git 工作区里被画成「本轮产出未知 · 远端会话或非 git 工作区，探针没跑」，主路径上的一句假话。
 * 现在只读内置工具按设计发空事实：确认没写，不画任何条。
 */
test.describe("只读的一轮：不画产物条，也不说「产出未知」", () => {
  test.use({
    dawnOptions: {
      gitInit: true,
      // 夹具工作区自带 README.md（fixtures.ts 里 seed 的），读它
      toolCall: { toolName: "read", args: { path: "README.md" }, say: "我先看一眼。" },
    },
  })

  test("read 一个文件 → 回复下面既没有 GENERATED 条，也没有「本轮产出未知」", async ({ dawn }) => {
    const { page } = dawn
    await 在项目里开会话(page)
    const 框 = page.getByPlaceholder(/输入问题/)
    await 框.fill("看看 README 写了什么")
    await 框.press("Enter")

    // 等这一轮真的跑完：先说的那句、工具行、再开口的最终回复（假模型工具轮之后回「假模型已应答…」）
    await expect(page.getByText("我先看一眼。")).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole("main").getByText(/README\.md/).first()).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText(/假模型已应答/).last()).toBeVisible({ timeout: 60_000 })
    // 再等一拍，让 tool_files → 账本 → listArtifacts 这条链走完；断言的是「没有」，等一拍才不是空等
    await page.waitForTimeout(1500)
    await expect(page.getByText("本轮产出未知")).toHaveCount(0)
    await expect(page.getByRole("group", { name: "本轮生成的文件" })).toHaveCount(0)
  })
})

/** 与 e2e/cli-agent.spec.ts 同一份假 CLI */
const FAKE = resolve(import.meta.dirname, "fixtures/claude")
const PROVIDERS = `agents:
  ds-chat:
    kind: native
    provider: deepseek
    model: deepseek-flash
    capabilities: [chat, exec]
  claude:
    kind: cli
    command: "${FAKE}"
    args: []
    models: [opus, sonnet, haiku]
    capabilities: [chat, exec]
`

test.describe("外部 CLI 会话：本轮产出未知，不列 agent 声称的文件", () => {
  test.use({ dawnOptions: { providersYaml: PROVIDERS, gitInit: true } })

  test("cli 会话的 agent 轮画「本轮产出未知」", async ({ dawn }) => {
    const { page } = dawn
    await 用某个agent开一段(page, /claude/)
    await 等进了对话(page)
    await page.getByPlaceholder(/输入问题/).fill("把结果写到 outputs/fake.csv")
    await page.getByRole("button", { name: "发送", exact: true }).click()
    await expect(page.getByText(/假 CLI 已应答/)).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText("本轮产出未知")).toBeVisible()
    await expect(page.getByText("外部 CLI 的文件操作不可见")).toBeVisible()
    // 限在主区：侧栏的会话标题是用户那句话本身，按钮名里天然带着 fake.csv；要验的是**对话里没有一枚 chip**
    await expect(page.getByRole("main").getByRole("button", { name: /fake\.csv/ })).toHaveCount(0)
  })
})

test.describe("页面迭代：长结果清单", () => {
  test.use({ dawnOptions: { toolCall: { toolName: "bash", args: { command: "mkdir -p outputs; for n in {1..60}; do printf 'UI fixture\\n' > outputs/result_$n.txt; done" } } } })
  test("完整清单可以滚到末尾，回到清单后仍可打开文件", async ({ dawn }, info) => {
    const { page } = dawn
    await page.setViewportSize({ width: 1280, height: 800 })
    await 在项目里开会话(page)
    await page.locator("main.main textarea").fill("生成长结果清单")
    await page.locator("main.main textarea").press("Enter")
    const card = page.getByRole("group", { name: "本轮生成的文件" }).last()
    await expect(card).toContainText("已生成 60 个文件", { timeout: 60_000 })
    await expect(card.getByRole("listitem")).toHaveCount(4)
    await card.getByRole("button", { name: "展开文件列表" }).click()
    await expect(card.getByRole("listitem")).toHaveCount(60)
    await card.getByRole("listitem").last().getByRole("button", { name: /^打开产物 / }).click()
    await expect(page.locator(".preview")).toContainText("UI fixture")
    await page.getByRole("button", { name: "回到清单", exact: true }).click()
    await card.getByRole("button", { name: "收起文件列表" }).click()
    await expect(card.getByRole("listitem")).toHaveCount(4)
    const { 进坞 } = await import("./fixtures.js")
    await 进坞(page, "分析结果")
    const last = page.locator(".artifacts-list .artifact-open").last()
    await page.locator(".dock-body").hover()
    await page.mouse.wheel(0, 5000)
    await expect(last).toBeInViewport()
    await last.click()
    await expect(page.locator(".preview")).toContainText("UI fixture")
    await page.getByRole("button", { name: "回到清单", exact: true }).click()
    await page.locator(".dock-body").hover()
    await page.mouse.wheel(0, 5000)
    await expect(last).toBeInViewport()
    await page.screenshot({ path: info.outputPath("long-result-list.png"), animations: "disabled", caret: "hide" })
  })
})

test.describe("本轮修改", () => {
  test.use({ dawnOptions: { toolCall: [
    { toolName: "write", args: { path: "README.md", content: "中间稿\n" } },
    { toolName: "write", args: { path: "README.md", content: "更新后的说明\n附录\n" } },
  ] } })
  test("非 Git 工作区连续覆盖同一文件，仅显示本轮净变化，点开看历史差异", async ({ dawn }) => {
    const { page } = dawn
    await 在项目里开会话(page)
    const input = page.getByPlaceholder(/输入问题/)
    await input.fill("更新说明")
    await input.press("Enter")
    const edits = page.getByRole("group", { name: "本轮修改的文件" })
    await expect(edits).toContainText("已修改 1 个文件", { timeout: 60_000 })
    await expect(page.getByRole("group", { name: "本轮生成的文件" })).toHaveCount(0)
    const row = edits.getByRole("button", { name: "查看本轮差异 README.md" })
    await expect(row).toContainText("+2")
    await expect(row).toContainText("−1")
    writeFileSync(resolve(dawn.workspace, "README.md"), "后续编辑")
    await row.click()
    const dialog = page.getByRole("dialog", { name: /本轮修改/ })
    await expect(dialog).toContainText("# e2e 工作区")
    await expect(dialog).toContainText("更新后的说明")
    await expect(dialog).not.toContainText(/中间稿|后续编辑/)
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)

    const reopened = await dawn.重开()
    const project = reopened.locator(".proj-list .proj-item").first()
    await expect(project.locator(".row").first()).toBeVisible()
    if (!await project.locator(".proj-session-list").count()) await project.locator(".row").first().click()
    await project.locator(".proj-session-list .sess-item .row").first().click()
    await reopened.getByRole("button", { name: "查看本轮差异 README.md" }).click({ timeout: 12000 })
    const saved = reopened.getByRole("dialog", { name: /本轮修改/ })
    await expect(saved).toContainText("更新后的说明")
    await expect(saved).not.toContainText("后续编辑")
  })
})

test.describe("Git 工作区的本轮修改", () => {
  test.use({ dawnOptions: { gitInit: true, toolCall: [
    { toolName: "write", args: { path: "README.md", content: "保留手工编辑\n本轮补充\n" } },
    { toolName: "write", args: { path: "data.csv", content: "sample,value\nA,1\n" } },
  ] } })
  test("提问前未提交的内容仅作上下文，不计入增删", async ({ dawn }) => {
    const { page } = dawn
    writeFileSync(resolve(dawn.workspace, "README.md"), "保留手工编辑\n")
    await 在项目里开会话(page)
    const input = page.getByPlaceholder(/输入问题/)
    await input.fill("补充说明")
    await input.press("Enter")
    const card = page.getByRole("group", { name: "本轮文件" })
    await expect(card).toContainText("本轮 2 个文件")
    await expect(card).toContainText("新建 1 · 修改 1")
    await expect(page.locator(".generated-card")).toHaveCount(1)
    await expect(card.getByRole("button", { name: "打开产物 data.csv" })).toBeVisible()
    const row = card.getByRole("button", { name: "查看本轮差异 README.md" })
    await expect(row).toContainText("+1 −0")
    await row.click()
    const dialog = page.getByRole("dialog", { name: /本轮修改/ })
    await expect(dialog).toContainText("保留手工编辑")
    await expect(dialog).toContainText("+本轮补充")
    await expect(dialog).not.toContainText("# e2e 工作区")
  })
})

test.describe("分轮查看产物", () => {
  test.use({ dawnOptions: { toolCall: [
    { when: "准备数据", toolName: "write", args: { path: "data/input.csv", content: "id,value\n1,5\n" } },
    { when: "比较模型", toolName: "bash", args: { command: [
      "mkdir -p analysis/scripts results/tables results/figures",
      "echo 'print(42)' > analysis/scripts/03_nested_cv_model_comparison.py",
      "for n in {1..8}; do printf 'model,score\\nA,0.82\\n' > results/tables/model_$n.csv; done",
      "for n in {1..3}; do cp chart.svg results/figures/comparison_$n.svg; done",
    ].join("; ") } },
  ], reply: "已生成示例文件。"} })
  test("查看产物只列本轮 12 个文件，预览后可返回或切换全部产物", async ({ dawn }, info) => {
    const { page, workspace } = dawn
    writeFileSync(resolve(workspace, "chart.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><path d="M10 60L40 30L80 45L110 10" fill="none" stroke="teal"/></svg>')
    await page.setViewportSize({ width: 1480, height: 1000 })
    await 在项目里开会话(page)
    const input = page.locator("main textarea.composer-field")
    const cards = page.locator(".generated-card")
    await input.fill("准备数据，生成输入表")
    await input.press("Enter")
    await expect(cards.first()).toContainText("已生成 1 个文件")
    await input.fill("比较模型，生成脚本、图和统计表")
    await input.press("Enter")
    await expect(cards.last()).toContainText("已生成 12 个文件")
    const openList = (i: number) => cards.nth(i).getByRole("button", {name:"查看产物", exact:true}).click()
    const dock = page.locator(".right-dock")
    const rows = dock.locator(".turn-artifacts .artifact-open")
    await openList(1)
    await expect(rows).toHaveCount(12)
    await expect(dock.locator(".artifacts-preview")).toHaveCount(0)
    await expect(dock.getByText("本轮产物 · 12")).toBeVisible()
    await expect(dock.getByText("input.csv")).toHaveCount(0)
    await page.mouse.move(10,10)
    await page.screenshot({path:info.outputPath("turn-list.png"), scale:"css", animations:"disabled"})
    const script = dock.getByRole("button",{name:"analysis/scripts/03_nested_cv_model_comparison.py",exact:true})
    await script.click()
    await expect(dock.locator(".preview-code")).toContainText("print(42)")
    await expect(dock.getByRole("button",{name:"保存当前版本",exact:true})).toBeEnabled()
    await page.screenshot({path:info.outputPath("turn-preview.png"), scale:"css", animations:"disabled"})
    await dock.getByRole("button",{name:"回到清单",exact:true}).click()
    await expect(script).toBeFocused()
    await expect(rows).toHaveCount(12)
    await script.click()
    await openList(0)
    await expect(rows).toHaveCount(1)
    await expect(rows).toHaveAttribute("aria-label","data/input.csv")
    await expect(dock.locator(".artifacts-preview")).toHaveCount(0)
    await dock.getByRole("button",{name:"全部产物",exact:true}).click()
    await expect(dock.getByRole("button",{name:"按分析步骤"})).toBeVisible()
    await dock.getByRole("button",{name:"详细列表"}).click()
    await expect(dock.locator(".result-files-open")).toHaveCount(13)
    await openList(1)
    await expect(rows).toHaveCount(12)
    await expect(dock.locator(".artifacts-preview")).toHaveCount(0)
  })
})
