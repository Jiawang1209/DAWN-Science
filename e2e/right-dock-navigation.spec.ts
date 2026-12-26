import { test, expect, 在项目里开会话, 坞面板, 进坞 } from "./fixtures.js"

test("全部面板按用途分组，切换后高亮对应图标，关闭重开保留当前面板", async ({ dawn }) => {
  const { page } = dawn
  await 在项目里开会话(page)
  await 进坞(page, "文件")
  const tabs = page.locator(".dock-tabs-row")
  for (const label of ["文件", "对话", "笔记本"]) await expect(tabs.getByRole("tab", { name: label, exact: true })).toBeVisible()
  const trigger = page.getByRole("button", { name: "全部面板", exact: true })
  const menu = page.getByRole("menu", { name: "全部面板", exact: true })
  await tabs.getByRole("tab", { name: "团队", exact: true }).hover()
  await expect(page.getByRole("tooltip").filter({ hasText: "团队协作" })).toBeVisible()
  await expect(trigger).toHaveAttribute("aria-haspopup", "menu")
  await trigger.click()
  await expect(trigger).toHaveAttribute("aria-expanded", "true")
  await expect(page.getByRole("tooltip").filter({ hasText: "团队协作" })).toHaveCount(0)
  await expect(menu.getByRole("group")).toHaveCount(3)
  await expect(menu.getByRole("menuitem")).toHaveCount(11)
  const groups = {
    研究工作: ["文件", "笔记本", "路线", "分析结果"],
    对话与协作: ["对话", "团队", "子 agent", "Bot"],
    项目与参考: ["概览", "审阅", "网页"],
  } as const
  for (const [name, labels] of Object.entries(groups)) {
    const group = menu.getByRole("group", { name, exact: true })
    await expect(group.getByRole("menuitem")).toHaveCount(labels.length)
    for (const label of labels) {
      const entry = 坞面板[label]
      const item = group.getByRole("menuitem", { name: entry.name, exact: true })
      await expect(item).toHaveAttribute("data-dock-entry", entry.id)
      await expect(item).toHaveAccessibleDescription(/\S/)
    }
  }
  await page.keyboard.press("Escape")
  await expect(menu).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAttribute("aria-expanded", "false")
  for (const label of ["分析结果", "审阅", "概览", "网页", "子 agent", "团队", "对话"] as const) {
    await trigger.click()
    await menu.getByRole("menuitem", { name: 坞面板[label].name, exact: true }).click()
    await expect(menu).toHaveCount(0)
    await expect(tabs.getByRole("tab", { name: label, exact: true })).toHaveAttribute("aria-selected", "true")
  }
  await page.getByRole("button", { name: "关闭面板", exact: true }).click()
  await expect(page.locator(".right-dock")).toHaveCount(0)
  await page.getByRole("button", { name: /^面板/ }).click()
  await expect(page.getByRole("tab", { name: "对话", exact: true })).toHaveAttribute("aria-selected", "true")
})
