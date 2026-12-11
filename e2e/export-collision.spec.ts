import { readFileSync, writeFileSync } from 'node:fs'
import { test, expect, 在项目里开会话 } from './fixtures.js'

test('同一会话重复并发导出保留已编辑的文件，返回各自可读取的路径', async ({ dawn }) => {
  const { page } = dawn
  await 在项目里开会话(page)
  await page.locator('.composer-box textarea').first().fill('导出覆盖回归')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByText(/假模型已应答/).last()).toBeVisible()
  const first = await page.evaluate(async () => {
    const tasks = await window.dawn!.invoke('listTasks', {})
    if (!tasks.ok) throw Error(JSON.stringify(tasks.error))
    const sessionId = (tasks.data as { sessionId: string }[])[0]!.sessionId
    const result = await window.dawn!.invoke('exportSession', { sessionId })
    if (!result.ok) throw Error(JSON.stringify(result.error))
    return { ...(result.data as { path: string }), sessionId }
  })
  writeFileSync(first.path, '用户修改：必须保留')
  const paths = await page.evaluate(async sessionId => Promise.all(Array.from({ length: 6 }, async () => {
    const result = await window.dawn!.invoke('exportSession', { sessionId })
    if (!result.ok) throw Error(JSON.stringify(result.error))
    return (result.data as { path: string }).path
  })), first.sessionId)
  expect(readFileSync(first.path, 'utf8')).toBe('用户修改：必须保留')
  expect(new Set([first.path, ...paths]).size).toBe(7)
  for (const path of paths) expect(readFileSync(path, 'utf8')).toContain('导出覆盖回归')
})
