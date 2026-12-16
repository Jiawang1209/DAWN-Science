import type { Locator } from "@playwright/test"
import { test, expect, 在项目里开会话 } from "./fixtures.js"

// Resolve visible glyph boundaries in the real textarea, including soft wraps.
async function point(input: Locator, offset: number) {
  return input.evaluate((el, offset) => {
    const box = el.getBoundingClientRect()
    for (let y = box.top + 5; y < box.bottom; y += 8) {
      for (let x = box.left + 2; x < box.right; x += 3) {
        const caret = document.caretPositionFromPoint(x, y)
        if (caret?.offsetNode !== el || caret.offset !== offset) continue
        const rect = caret.getClientRect()
        if (rect && rect.height) return { x: Math.round(rect.left), y: Math.round(rect.top + rect.height / 2) }
      }
    }
    throw new Error("Offset not visible: " + offset)
  }, offset)
}

test("选中中文立即拖到前面，标点不动，可一步撤销", async ({ dawn }) => {
  const { page } = dawn
  await 在项目里开会话(page)
  const input = page.locator("main.main .composer-box textarea")
  const before = "我要进行一个调整，通过鼠标选取并拖拽，实现文字的移动。"
  const after = "我要进行一个调整，实现文字的移动通过鼠标选取并拖拽，。"
  await input.fill(before)
  const start = await point(input, before.indexOf("实现"))
  const end = await point(input, before.indexOf("。"))
  const target = await point(input, before.indexOf("通过"))
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 8 })
  await page.mouse.up()
  await expect(input).toHaveJSProperty("selectionStart", before.indexOf("实现"))
  await expect(input).toHaveJSProperty("selectionEnd", before.indexOf("。"))
  await page.mouse.move(start.x + 6, start.y)
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 6 })
  await expect(page.locator(".composer-drop-caret")).toBeVisible({ timeout: 2000 })
  await page.mouse.up()
  await expect(input).toHaveValue(after)
  await expect(input).toHaveJSProperty("selectionStart", after.indexOf("通过"))
  await input.press(process.platform === "darwin" ? "Meta+z" : "Control+z")
  await expect(input).toHaveValue(before)
})

test("开场草稿跨行后移，原地、取消和框外松手均保留原文", async ({ dawn }) => {
  const { page } = dawn
  const input = page.locator(".composer-box textarea").first()
  const text = "甲乙丙丁\n第二行末尾"
  await input.fill(text)
  const start = await point(input, 2)
  const target = await point(input, text.length)
  for (const mode of ["inside", "escape", "outside", "move"]) {
    await input.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(1, 3))
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(target.x, target.y, { steps: 5 })
    if (mode === "inside") await page.mouse.move(start.x, start.y)
    if (mode === "escape") await page.keyboard.press("Escape")
    if (mode === "outside") await page.mouse.move(1, 1)
    await page.mouse.up()
    await expect(page.locator(".composer-drop-caret")).toHaveCount(0)
    await expect(input).toHaveValue(mode === "move" ? "甲丁\n第二行末尾乙丙" : text, { timeout: 2000 })
  }
})

test("长草稿拖到下沿自动滚动，移动后高亮与草稿一致", async ({ dawn }) => {
  const { page } = dawn
  const input = page.locator(".composer-box textarea").first()
  const selected = "选中🙂"
  const rest = Array.from({ length: 9 }, (_, i) => "第" + i + "行").join("\n")
  await input.fill("`R`" + selected + rest)
  const mirror = page.locator(".composer-hl").first()
  await expect(mirror).toHaveAttribute("data-highlighted", "true")
  await input.evaluate((el: HTMLTextAreaElement, size) => {
    el.setSelectionRange(3, 3 + size)
    el.scrollTop = 0
  }, selected.length)
  const start = await point(input, 4)
  const box = (await input.boundingBox())!
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 5, { steps: 8 })
  await expect.poll(() => input.evaluate(el => el.scrollTop + el.clientHeight >= el.scrollHeight - 1),
    { timeout: 4000 }).toBe(true)
  const end = await point(input, 3 + selected.length + rest.length)
  await page.mouse.move(end.x, end.y)
  await page.mouse.up()
  const after = "`R`" + rest + selected
  await expect(input).toHaveValue(after, { timeout: 2000 })
  await expect(mirror).toHaveText(after, { useInnerText: false, timeout: 2000 })
})

test("跨行选择后从行尾空白拖动只重新选择，不移动原文", async ({ dawn }) => {
  const { page } = dawn
  const input = page.locator(".composer-box textarea").first()
  const text = "甲乙丙丁\n第二行末尾"
  await input.fill(text)
  await input.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(1, 7))
  const first = await point(input, 4)
  const end = await point(input, text.length)
  const box = (await input.boundingBox())!
  await page.mouse.move(box.x + box.width - 40, first.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 8 })
  await page.mouse.up()
  await expect(input).toHaveValue(text, { timeout: 2000 })
  await expect(input).toHaveJSProperty("selectionStart", 4)
  await expect(input).toHaveJSProperty("selectionEnd", text.length)
})
