import { expect, type Locator, type Page } from "@playwright/test"

/** 像用户一样展开回答的过程和阶段，保留对实际工具回执的断言。 */
export async function showProcessTools(scope: Page | Locator, complete = true) {
  // 纯文本回答也有计时容器，只有带执行记录的回答才提供展开按钮。
  const process = scope.locator(complete
    ? '.response-process[data-complete="true"]:has(.response-process-head)'
    : '.response-process[data-complete="false"]').last()
  if (complete) {
    const head = process.locator(".response-process-head")
    await expect(head).toBeVisible({ timeout: 30_000 })
    if (await head.getAttribute("aria-expanded") === "false") await head.click()
  }
  const phases = process.locator(".response-phase-head")
  await expect(phases.first()).toBeVisible()
  for (const phase of await phases.all()) {
    if (await phase.getAttribute("aria-expanded") === "false") await phase.click()
  }
  return process.locator(".tool")
}
