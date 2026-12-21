import type { Locator } from "@playwright/test"

/** File commands move between the toolbar and its overflow menu as the dock changes width. */
export async function fileAction(files: Locator, name: string, more = "更多文件操作") {
  const direct = files.locator(".files-command-row").getByRole("button", { name, exact: true })
  const trigger = files.getByRole("button", { name: more, exact: true })
  await direct.or(trigger).first().waitFor({ state: "visible" })
  // Returning from settings can still be animating the dock when the trigger first appears.
  await files.evaluate(async el => {
    await Promise.all((el.closest(".body")?.getAnimations() ?? []).map(a => a.finished.catch(() => {})))
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })
  if (await direct.isVisible()) return direct
  await trigger.click()
  return files.page().getByRole("menu", { name: more, exact: true }).getByRole("menuitem", { name, exact: true })
}
