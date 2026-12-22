import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect, 在项目里开会话 } from './fixtures.js'

for (const screen of ['welcome', 'conversation']) {
  test(`含替换符的附件名原样发送并展开引用 · ${screen}`, async ({ dawn }) => {
    const { page } = dawn
    if (screen === 'conversation') await 在项目里开会话(page)
    await page.evaluate(() => {
      const data = new DataTransfer()
      data.items.add(new File(['id,value\n1,2\n'], 'report$&.csv', { type: 'text/csv' }))
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    const input = page.locator('.composer-box textarea').first()
    await expect(input).toHaveValue('@report$&.csv ')
    await input.fill((await input.inputValue()) + '检查这份附件')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByText(/假模型已应答/).last()).toBeVisible()
    expect(JSON.stringify(dawn.requests).includes('report$&amp;.csv')).toBe(true)
    await expect(page.locator('.turn').first()).toContainText('report$&.csv')
  })
}

test('特殊标点与大小写碰撞的外部附件均能发送，内容各自保留', async ({ dawn }) => {
  const { page, workspace } = dawn
  await 在项目里开会话(page)
  const inputs = [
    { name: 'DATA.csv', text: 'first' }, { name: 'data.csv', text: 'second' },
    { name: '数据（复核）@v2.csv', text: 'punctuation' },
  ]
  await page.evaluate(inputs => {
    const data = new DataTransfer()
    inputs.forEach(input => data.items.add(new File([input.text], input.name, { type: 'text/csv' })))
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, inputs)
  await expect(page.locator('.at-rail-row')).toHaveCount(3)
  const input = page.locator('.composer-box textarea').first()
  await input.fill((await input.inputValue()) + '逐一检查附件')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await expect(page.getByText(/假模型已应答/).last()).toBeVisible()
  const root = join(workspace, '.dawn', 'attachments')
  const session = join(root, readdirSync(root)[0]!)
  const batch = join(session, readdirSync(session)[0]!)
  const marker = JSON.parse(readFileSync(join(batch, '.dawn-attachments.json'), 'utf8')) as { files: { 名: string; 原名: string }[] }
  expect(marker.files.map(file => readFileSync(join(batch, file.名), 'utf8'))).toEqual(inputs.map(input => input.text))
  expect(marker.files.map(file => file.原名)).toEqual(inputs.map(input => input.name))
  expect(JSON.stringify(dawn.requests)).toContain('数据_复核__v2.csv')
})

for (const screen of ['welcome', 'conversation']) {
  test(`移除同名附件中的一项，只保存实际引用的文件 · ${screen}`, async ({ dawn }) => {
    const { page } = dawn
    if (screen === 'conversation') await 在项目里开会话(page)
    await page.evaluate(() => {
      const data = new DataTransfer()
      for (const [name, content] of [['a.csv', 'removed'], ['a.csv.bak', 'backup'], ['a.csv', 'kept']] as const)
        data.items.add(new File([content], name, { type: 'text/csv' }))
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    await expect(page.locator('.at-rail-row')).toHaveCount(3)
    await page.getByRole('button', { name: '不引用 a.csv', exact: true }).click()
    await expect(page.locator('.at-rail-row')).toHaveCount(2)
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByText(/假模型已应答/).last()).toBeVisible()
    const request = JSON.stringify(dawn.requests)
    expect(request).toContain('/a.csv.bak')
    expect(request).toContain('/a.csv')
    expect(request).not.toContain('/a-2.csv')
    if (screen === 'conversation') {
      const root = join(dawn.workspace, '.dawn', 'attachments')
      const session = join(root, readdirSync(root)[0]!)
      const batch = join(session, readdirSync(session)[0]!)
      expect(readFileSync(join(batch, 'a.csv'), 'utf8')).toBe('kept')
      expect(readFileSync(join(batch, 'a.csv.bak'), 'utf8')).toBe('backup')
      expect(readdirSync(batch).filter(name => !name.startsWith('.')).sort()).toEqual(['a.csv', 'a.csv.bak'])
    }
  })
}
