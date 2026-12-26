import { writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Locator, Page } from "@playwright/test"
import { test, expect, 在项目里开会话, 进坞, 坞面板, 进设置 } from "./fixtures.js"

async function checkBounds(root: Locator, label: string) {
  const geometry = await root.evaluate(el => {
    const bounds = el.getBoundingClientRect()
    const overflow = [...el.querySelectorAll<HTMLElement>("button, input, select, textarea, h1, h2, h3, [role=tab]")].filter(n => {
      // 长文件名在文件树内部横向滚动。行操作的位置另由 files.spec.ts 验证。
      if (n.matches(".file-tree .tree-row")) return false
      const b = n.getBoundingClientRect()
      return b.width > 2 && b.height > 2 && (b.left < bounds.left - 2 || b.right > bounds.right + 2)
        && getComputedStyle(n).visibility !== "hidden" && n.tabIndex !== -1
    }).map(n => n.className + " " + (n.getAttribute("aria-label") ?? n.innerText).slice(0, 24))
    return { scroll: el.scrollWidth - el.clientWidth, overflow }
  })
  expect.soft(geometry.scroll, label).toBeLessThanOrEqual(1)
  expect.soft(geometry.overflow, label).toEqual([])
}

async function chooseTheme(page: Page, dark: boolean) {
  await 进设置(page, "外观")
  await page.getByRole("radio", { name: dark ? "暗色" : "亮色", exact: true }).click()
  await expect(page.locator("html")).toHaveClass(dark ? /dawn-dark/ : /dawn-light/)
}

for (const { width, height, dark } of [
  { width: 1440, height: 900, dark: false },
  { width: 970, height: 810, dark: false },
  { width: 970, height: 680, dark: true },
  { width: 1440, height: 900, dark: true },
]) {
  const prefix = dark ? `${width}-dark` : String(width)
  test(`逐个切换坞面板并检查可见范围 · ${prefix}`, async ({ dawn }, info) => {
    test.setTimeout(120_000)
    const page = dawn.page
    const errors: string[] = []
    page.on("pageerror", error => errors.push(error.message))
    await page.setViewportSize({ width, height })
    writeFileSync(join(dawn.workspace, "样地平均生物量_2026.R"), 'x <- c(24, 37, 52)\nmean(x)\n')
    writeFileSync(join(dawn.workspace, "长期监测样地_生物量及土壤含水量观测记录_2026.csv"), "site,value\nA,3\nB,4\n")
    await chooseTheme(page, dark)
    await page.getByRole("button", { name: "返回", exact: true }).click()
    await 在项目里开会话(page)
    const dock = page.locator(".right-dock")
    for (const key of Object.keys(坞面板) as (keyof typeof 坞面板)[]) {
      await 进坞(page, key)
      await expect(dock).toHaveAttribute("aria-label", key)
      await expect(dock.locator(".dock-body")).toBeVisible()
      await page.mouse.move(0, 0)
      await dock.screenshot({ path: info.outputPath(`${prefix}-${坞面板[key].id}.png`), scale: "css", animations: "disabled" })
      await checkBounds(dock.locator(".dock-body"), key)
    }
    expect(errors).toEqual([])
  })

  test(`逐个切换设置分类并检查可见范围 · ${prefix}`, async ({ dawn }, info) => {
    test.setTimeout(120_000)
    const page = dawn.page
    const errors: string[] = []
    page.on("pageerror", error => errors.push(error.message))
    await page.setViewportSize({ width, height })
    await chooseTheme(page, dark)
    const body = page.locator(".settings-body")
    const nav = page.locator(".settings-nav")
    await checkBounds(nav, "设置导航")
    for (const item of await nav.locator(".settings-nav-item").all()) {
      const label = await item.getAttribute("aria-label") ?? (await item.innerText()).split("\n")[0]!
      await item.click()
      await expect(item).toHaveClass(/current/)
      await expect(body.locator(".settings-body-title")).toBeVisible()
      await page.mouse.move(0, 0)
      await page.screenshot({ path: info.outputPath(`${prefix}-settings-${label}.png`), scale: "css", animations: "disabled" })
      await checkBounds(body, label)
      if (label === "子 Agent") {
        const first = body.locator(".skill-name-text").first()
        await expect(first).toBeVisible()
        expect(await first.evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(45)
      }
    }
    expect(errors).toEqual([])
  })
}
