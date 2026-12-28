import type { Locator } from '@playwright/test'

// The dock and standalone reader use the same PDF menu, portalled outside
// the pane so long command lists fit even in a short or split window.
export async function readerTool(reader: Locator, name: string | RegExp) {
  const toolbar = reader.getByRole('toolbar', { name: 'PDF 阅读工具', exact: true }).first()
  const direct = toolbar.getByRole('button', { name, exact: true })
  const more = toolbar.getByRole('button', { name: '更多阅读工具', exact: true })
  await more.waitFor()
  if (await direct.isVisible()) return direct
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click()
  const menu = reader.page().getByRole('menu', { name: '更多阅读工具', exact: true })
  const item = menu.getByRole('menuitem', { name, exact: true })
  const page = menu.getByRole('menuitem', { name: '页面工具', exact: true })
  await menu.waitFor()
  if (!(await item.isVisible()) && await page.isVisible()) await page.click()
  return item
}
