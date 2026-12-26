import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { test, expect, 在项目里开会话, 进坞, 进设置 } from "./fixtures.js"

test("窄文件坞保留表头、完整数据、图片缩放及键盘焦点", async ({ dawn }, info) => {
  const { page, workspace } = dawn
  const file = "样地监测记录_2026.csv"
  const plot = "样地平均生物量_2026.svg"
  const rows = Array.from({ length: 80 }, (_, i) => [`S-${100 + i}`, 20 + i, i === 5 ? "" : i / 2, `2026-06-${String(i % 28 + 1).padStart(2, "0")}`].join(","))
  writeFileSync(join(workspace, file), ["样地,生物量,含水率,采样日期", ...rows].join("\n"))
  writeFileSync(join(workspace, plot), `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480">
    <rect width="800" height="480" fill="white"/>
    <path d="M72 50V414H750" fill="none" stroke="#38485b" stroke-width="2"/>
    <path d="M90 325L230 222L370 256L510 145L650 80" fill="none" stroke="#208a7b" stroke-width="6"/>
  </svg>`)
  await page.setViewportSize({ width: 970, height: 810 })
  await 在项目里开会话(page)
  await 进坞(page, "文件")
  const dock = page.locator(".right-dock")
  const csv = dock.locator('.tree-row').filter({ hasText: file })
  await csv.press("Shift+F10")
  const menu = page.locator(".tree-row-menu")
  await expect(menu.getByRole("menuitem").first()).toBeFocused()
  await page.keyboard.press("End")
  await expect(menu.getByRole("menuitem").last()).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(csv).toBeFocused()
  await csv.press("Enter")
  const scroll = dock.locator(".table-preview .table-scroll")
  await expect(scroll).toBeVisible()
  const actions = dock.locator(".script-preview-actions")
  expect(await actions.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  for (const button of await actions.getByRole("button").all()) await expect(button).toBeInViewport({ ratio: 0.99 })
  await expect(scroll.locator(".col-missing")).toHaveText("缺 1")
  await scroll.focus()
  await page.keyboard.press("PageDown")
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  expect(await scroll.evaluate(el => {
    const first = el.querySelector("th")!
    return Math.abs(first.getBoundingClientRect().top - el.getBoundingClientRect().top)
  })).toBeLessThanOrEqual(2)
  await scroll.evaluate(el => { el.scrollLeft = el.scrollWidth })
  await expect.poll(() => scroll.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
  expect(await dock.locator(".file-preview").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await dock.screenshot({ path: info.outputPath("narrow-data.png"), animations: "disabled", scale: "css" })

  await 进设置(page, "外观")
  await page.getByRole("radio", { name: "暗色", exact: true }).click()
  await page.getByRole("button", { name: "返回", exact: true }).click()
  await 进坞(page, "文件")
  await dock.locator(".tree-row").filter({ hasText: plot }).press("Enter")
  const trigger = dock.locator(".image-zoom")
  await expect(trigger.locator("img")).toBeVisible()
  await dock.screenshot({ path: info.outputPath("narrow-image-dark.png"), animations: "disabled", scale: "css" })
  await trigger.press("Enter")
  const dialog = page.getByRole("dialog", { name: plot, exact: true })
  await dialog.getByRole("button", { name: "实际尺寸", exact: true }).click()
  const scale = dialog.getByRole("slider")
  await scale.press("End")
  await expect(scale).toHaveAttribute("aria-valuetext", "400%")
  const stage = dialog.locator(".visual-preview-stage")
  await expect.poll(() => stage.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(500)
  await stage.press("0")
  await expect(scale).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("fit-image-dark.png"), animations: "disabled", scale: "css" })
  await page.keyboard.press("Escape")
  await expect(trigger).toBeFocused()
})
