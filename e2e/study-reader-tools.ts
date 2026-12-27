import type { Locator } from '@playwright/test'

// The extra row folds into the menu below a 520px reader width, including
// when the desktop test window is constrained by the available display.
export async function readerTool(reader: Locator, name: string) {
  const button = (label: string) =>
    reader.getByRole('button', { name: label, exact: true }).filter({ visible: true }).first()
  const more = button('更多阅读工具')
  await more.waitFor()
  if (await button(name).isVisible()) return button(name)
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click()
  return button(name === '解析文本与 OCR' ? 'OCR' : name)
}
