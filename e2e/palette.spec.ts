/**
 * 命令面板（①-B″ · U1）。**跑真实构建产物。**
 *
 * 单元测试证明的是「组件在 jsdom 里按预期渲染」。它证明不了：
 *   - `⌘K` 在真实 Electron 窗口里会不会被别人先吃掉
 *   - 面板里点一条命令，应用**是否真的到达了那个状态**
 *
 * 最后一条是这个 Task 的要害。Hermes：
 * > *"One action, one home … they **invoke the same action and state**."*
 *
 * 所以这里有一条测试专门走两遍同一个动作——一遍从面板，一遍从按钮——
 * **断言它们落到同一个地方**。
 */
import { test, expect, 在项目里开会话 } from "./fixtures.js"

const K = "ControlOrMeta+k"

/**
 * 叫出面板。
 *
 * **必须先等应用挂完。** `⌘K` 的监听器是 React effect 装的；
 * 窗口一出现就按，那一刻还没有人在听——第一版就是这么红的，
 * 而且看着像「快捷键不管用」，实际是按早了。
 */
async function palette(page: import("@playwright/test").Page) {
  await expect(page.locator(".app-shell")).toBeVisible()
  /**
   * **只等 `.app-shell` 不够。**
   *
   * 那一刻壳画出来了，但项目还没加载完，装 `⌘K` 监听器的那个 effect
   * 也未必跑过。机器一忙就会撞上——症状是「快捷键不管用」，
   * 而页面看起来完全正常（2026-08-09 在 load≈8 时稳定复现）。
   *
   * 「新建会话」可用意味着项目已经到位，那时应用才真的可交互。
   * 与 `cli-agent.spec.ts` 学到的是同一条。
   */
  await expect(page.getByRole("button", { name: "新建任务" })).toBeEnabled()
  await page.keyboard.press(K)
  return page.getByRole("dialog", { name: "命令面板" })
}

/**
 * 面板的搜索框。
 *
 * **必须带名字**：原生 `<select>` 的隐含 role 也是 `combobox`，
 * 侧栏的项目选择器会先被选中。jsdom 里没渲染侧栏，所以那一层测试撞不到这个。
 */
const box = (page: import("@playwright/test").Page) =>
  page.getByRole("combobox", { name: "搜索命令" })

test("⌘K 在真实窗口里能叫出面板", async ({ dawn }) => {
  const { page } = dawn
  await expect(await palette(page)).toBeVisible()
  // 光标必须已经在输入框里，否则还得再点一下
  await expect(box(page)).toBeFocused()
})

test("Esc 关得掉", async ({ dawn }) => {
  const { page } = dawn
  await expect(await palette(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog", { name: "命令面板" })).toBeHidden()
})

test("筛选后选中首个可用结果，取消后可继续编辑原草稿", async ({ dawn }) => {
  const { page } = dawn
  await 在项目里开会话(page)
  const composer = page.locator("main.main textarea.composer-field")
  await composer.fill("继续分析")
  const dialog = await palette(page)
  await page.keyboard.press("ArrowDown")
  await box(page).fill("概览")
  const current = dialog.getByRole("option", { selected: true })
  await expect(current).toHaveText(/概览/)
  await expect(box(page)).toHaveAttribute("aria-activedescendant", (await current.getAttribute("id"))!)
  await page.keyboard.press("Tab")
  await expect(box(page)).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(composer).toBeFocused()
  await expect(composer).toHaveValue("继续分析")
})

test("打字能过滤", async ({ dawn }) => {
  const { page } = dawn
  await palette(page)
  // 原来搜的是「终端」。**那条命令 2026-08-09 删了**——它的对象
  // （可折叠的终端 dock）不存在了，而没有对象的动作不该留在面板里。
  // 换一条同样无条件存在的来验过滤，**验的是过滤本身，与是哪条命令无关**
  await box(page).fill("概览")
  await expect(page.getByRole("option", { name: /概览/ })).toBeVisible()
  await expect(page.getByRole("option", { name: /打开设置/ })).toBeHidden()
})

test("**关键词也能搜到** —— 人记得的往往不是我们起的名字", async ({ dawn }) => {
  const { page } = dawn
  await palette(page)
  await box(page).fill("凭证")
  await expect(page.getByRole("option", { name: /打开设置/ })).toBeVisible()
})

test("**面板与按钮到达同一个状态** —— 一个动作一个家", async ({ dawn }) => {
  const { page } = dawn

  /**
   * **等到那一屏真的画完再取快照。**
   *
   * 2026-08-11 修的一个真 flake：设置页里的内核列表是**异步到达**的
   * （`listKernels` 要扫盘）。只等 radiogroup 出现的话，两次取到的 DOM
   * 可能一次带着内核列表、一次还没有——于是这条用例随机红，
   * 而它红的时候看起来像「两条路真的分叉了」，**指向一个根本不存在的缺陷**。
   */
  const 画完了 = async () => {
    /**
     * **2026-08-12：等的东西少了，而且是好事。**
     *
     * 设置改成「左分类 / 右内容」之后，默认只画「外观」那一块——
     * 内核列表**根本不在这一屏上**，那个异步到达的 flake 源随之消失了。
     *
     * **2026-09-16：两条路开的都是右边那一栏**，不再是整页，所以等的东西
     * 跟着换成那一栏与它停在名单上的样子。**比的也从 `.main` 换成那一栏**——
     * 这一条要证的始终是「两个入口落在同一处」，而那一处此刻就是它。
     * 两样都是同步渲染的，没有「等它落定」这回事。
     */
    await expect(page.locator(".settings-column")).toBeVisible()
    await expect(page.locator(".settings-column-list")).toBeVisible()
  }

  // ① 从命令面板走
  await palette(page)
  await box(page).fill("打开设置")
  await page.keyboard.press("Enter")
  await 画完了()
  const viaPalette = await page.locator(".settings-column").innerHTML()

  // 那颗「返回」只在整页上才有；窄栏这边收场的是它自己那颗 ✕
  await page.locator(".settings-column .dock-close").click()

  // ② 从按钮走
  await page.getByRole("button", { name: "设置", exact: true }).click()
  await 画完了()
  const viaButton = await page.locator(".settings-column").innerHTML()

  // 两条路必须落在同一处。不同 = 行为按入口分叉了
  expect(viaPalette).toBe(viaButton)
})

test("命令真的会执行 —— 主题命令改的是真的主题", async ({ dawn }) => {
  const { page } = dawn
  await expect(page.locator("html.dawn-light")).toHaveCount(1)
  await palette(page)
  await box(page).fill("暗色")
  await page.keyboard.press("Enter")
  await expect(page.locator("html.dawn-dark")).toHaveCount(1)
})

test("**不可用的命令留在列表里并说明原因** —— 缺失不等于不支持", async ({ dawn }) => {
  const { page } = dawn
  // 还没有会话，「中止」用不了。但它不该消失——消失的话，
  // 搜不到的人分不清「没这个功能」和「现在用不了」
  await palette(page)
  await box(page).fill("中止")
  const row = page.getByRole("option", { name: /中止当前回合/ })
  await expect(row).toBeVisible()
  await expect(row).toContainText("还没有会话")
  await expect(row).toHaveAttribute("aria-disabled", "true")
})

test("搜不到时说明情况，不是留白", async ({ dawn }) => {
  const { page } = dawn
  await palette(page)
  await box(page).fill("不存在的命令")
  await expect(page.getByText(/没有匹配/)).toBeVisible()
})

test("顶部快捷键速查：分组、只读、退出与命令面板各自可用", async ({ dawn }) => {
  const { page } = dawn
  const trigger = page.getByRole("button", { name: "快捷键速查", exact: true })
  const search = page.getByRole("button", { name: "搜索", exact: true })
  const neighbor = page.locator(".topbar .side-toggle")
  await expect(trigger).toBeVisible()
  const a = (await neighbor.boundingBox())!, b = (await trigger.boundingBox())!
  expect(b.x).toBeGreaterThan(a.x + a.width)
  expect(b.x - a.x - a.width).toBeLessThanOrEqual(16)
  expect(b.height).toBe(a.height)
  await page.getByPlaceholder(/输入问题/).fill("速查不会发送这段草稿")
  await trigger.click()
  const dialog = page.getByRole("dialog", { name: "快捷键速查", exact: true })
  await expect(dialog.getByText("通用导航", { exact: true })).toBeVisible()
  await expect(dialog.getByText("对话输入", { exact: true })).toBeVisible()
  await expect(dialog.locator("button")).toHaveCount(1)
  const mac = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent))
  const mod = mac ? "⌘" : "Ctrl"
  // 现行速查包含当前对话查找；核对具体键位，避免只改总数而漏掉错误内容。
  const expectedKeys = [
    `${mod} K`, mac ? "⌘ ⇧ L" : "Ctrl Shift L", `${mod} P`, mac ? "⌃ ⇧ G" : "Ctrl Shift G", `${mod} F`,
    "Enter", "Shift Enter", `${mod} Enter`, mac ? "⌘⇧E" : "Ctrl+Shift+E",
    "Esc", "Tab", "↑ ↓", `${mod} Enter`, "Ctrl C",
  ]
  await expect(dialog.locator(".shortcut-keys")).toHaveCount(expectedKeys.length)
  await expect(dialog.locator(".shortcut-row").filter({ hasText: "切换 IDE" }).locator(".shortcut-keys")).toHaveAttribute("aria-label", mac ? "⌘ ⇧ L" : "Ctrl Shift L")
  for (const [index, keys] of expectedKeys.entries()) await expect(dialog.locator(".shortcut-keys").nth(index)).toHaveAttribute("aria-label", keys)
  await expect(dialog.locator(".shortcut-row").filter({ hasText: "查找当前对话" }).locator(".shortcut-keys")).toHaveAttribute("aria-label", `${mod} F`)
  await page.keyboard.press("Tab")
  await expect(dialog.getByRole("button")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(page.getByPlaceholder(/输入问题/)).toHaveValue("速查不会发送这段草稿")
  await trigger.click()
  await page.locator(".search-backdrop").click({ position: { x: 5, y: 5 } })
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await trigger.click()
  await page.keyboard.press(K)
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole("dialog", { name: "命令面板", exact: true })).toBeVisible()
  await expect(page.getByRole("combobox")).toBeFocused()
  await page.keyboard.press("Escape")
  await search.click()
  await expect(page.getByRole("dialog", { name: "搜索", exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await trigger.click()
  await expect(page.getByRole("dialog")).toHaveCount(1)
  const { mkdirSync } = await import("node:fs")
  mkdirSync("tmp/ui-refresh-verification/shortcuts", { recursive: true })
  for (const width of [1080,1440]) {
    await page.setViewportSize({ width, height: 900 })
    const bounds = (await page.locator(".shortcut-panel").boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(16)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 16)
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(900)
    await page.screenshot({ path: `tmp/ui-refresh-verification/shortcuts/light-${width}.png`, animations: "disabled", caret: "hide" })
  }
  await page.keyboard.press("Escape")
  await palette(page)
  await box(page).fill("暗色")
  await page.keyboard.press("Enter")
  await expect(page.locator("html.dawn-dark")).toHaveCount(1)
  await trigger.click()
  await expect(dialog).toBeVisible()
  await page.screenshot({ path: "tmp/ui-refresh-verification/shortcuts/dark-1440.png", animations: "disabled", caret: "hide" })
  await dialog.locator(".shortcut-panel-note").scrollIntoViewIfNeeded()
  await expect(dialog.getByText("焦点在终端时，命令面板和文件快捷键交给终端。", { exact: true })).toBeVisible()
  await page.screenshot({ path: "tmp/ui-refresh-verification/shortcuts/dark-bottom-1440.png", animations: "disabled", caret: "hide" })
})
