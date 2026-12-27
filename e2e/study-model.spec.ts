import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { CANNED_REPLY, expect, test, 开一段临时会话, 进设置, type DawnFixture } from './fixtures.js'

const flash = { provider: 'deepseek', model: 'deepseek-flash' }
const deep = { provider: 'deepseek', model: 'deepseek-v4-deep' }
const route = ({ provider, model }: typeof flash) => provider + '/' + model
const sentModels = (requests: unknown[]) => requests.map((request) => (request as { body: { model: string } }).body.model)
const models = (study: Page) => study.evaluate(() => window.literature!.models())
const selector = (study: Page) => study.getByRole('button', { name: '文献模型', exact: true })

async function openStudy({ page, app }: DawnFixture) {
  const launch = app.waitForEvent('window')
  await page.evaluate(() => window.literatureHost!.open())
  const study = await launch
  await expect(selector(study)).toBeVisible()
  return study
}

async function choose(study: Page, choice: typeof flash | null) {
  await selector(study).click()
  const dialog = study.getByRole('dialog', { name: '文献模型', exact: true })
  await dialog.getByRole('button', { name: choice ? route(choice) : '跟随当前会话', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(async () => (await models(study)).selected).toEqual(choice)
}

async function chatModel(page: Page, model: string) {
  const pill = page.locator('.composer .model-pill')
  await pill.getByRole('button').click()
  await page.getByRole('menuitem', { name: new RegExp(model) }).click()
  await expect(pill).toContainText(model)
}

test('literature follows live session and model changes, refuses stale approval and keeps both drafts', async ({ dawn }) => {
  const { page, requests } = dawn
  // Create both sessions before opening study: the fixture reloads the host on creation.
  await 开一段临时会话(page)
  await 开一段临时会话(page)
  const sessions = page.locator('.session-list .row')
  await expect(sessions).toHaveCount(2)
  const chat = page.locator('.conversation .composer textarea')
  await chat.fill('保持未发送的分析草稿')
  const study = await openStudy(dawn)
  await expect.poll(() => models(study)).toMatchObject({ source: 'session', selected: null, effective: flash })
  const before = await models(study)
  expect(before.choices).toEqual(expect.arrayContaining([flash, deep]))
  await study.getByTestId('study-import').setInputFiles(resolve('website/examples/biomass/Grassland-biomass.pdf'))
  const question = study.getByLabel('文献提问')
  await question.fill('Which grassland plots were measured?')
  await chatModel(page, deep.model)
  await expect(selector(study)).toHaveAttribute('data-tooltip', new RegExp(route(deep)))
  await expect.poll(() => models(study)).toMatchObject({ follow: deep, effective: deep, selected: null })
  await expect(study.evaluate(({ label, revision }) =>
    window.literature!.ask('Do not send after changing model', label, revision),
    { label: route(flash), revision: before.revision },
  )).rejects.toThrow(/模型/)
  await expect(question).toHaveValue('Which grassland plots were measured?')
  await study.getByRole('button', { name: '发送问题', exact: true }).click()
  const approval = study.getByRole('dialog', { name: '确认文献模型', exact: true })
  await expect(approval).toContainText(route(deep))
  expect(requests).toHaveLength(0)
  await approval.getByRole('button', { name: '同意并继续', exact: true }).click()
  await expect(study.locator('.study-messages')).toContainText(CANNED_REPLY)
  await expect(study.locator('.study-messages article .study-caption')).toContainText(route(deep))
  expect(sentModels(requests)).toEqual([deep.model])
  expect(JSON.stringify(requests)).not.toContain('保持未发送的分析草稿')

  await question.fill('未发送的精读草稿')
  await sessions.nth(1).click()
  await expect(chat).toHaveValue('')
  await expect.poll(() => models(study)).toMatchObject({ source: 'session', effective: flash })
  // Same provider/model as the initial approval, but a different active session.
  // A name-only check would incorrectly let the old request through here.
  await expect(study.evaluate(({ label, revision }) =>
    window.literature!.ask('Do not send across sessions', label, revision),
    { label: route(flash), revision: before.revision },
  )).rejects.toThrow(/模型/)
  await sessions.first().click()
  await expect(chat).toHaveValue('保持未发送的分析草稿')
  await expect.poll(() => models(study)).toMatchObject({ source: 'session', effective: deep })
  await expect(question).toHaveValue('未发送的精读草稿')
  expect(requests).toHaveLength(1)
})

test('independent literature provider survives reopening, does not change chat and can return to follow', async ({ dawn }) => {
  const { page, requests, mockUrl } = dawn
  const other = { provider: 'other', model: 'other-9b' }
  await 进设置(page, '模型服务')
  await page.getByRole('button', { name: /添加模型服务/ }).click()
  await page.getByRole('radio', { name: '自定义端点' }).click()
  await page.getByLabel('新服务的名字').fill(other.provider)
  await page.getByLabel('新服务的端点地址').fill(mockUrl)
  await page.getByLabel('新服务的模型清单').fill(other.model)
  await page.getByLabel('新服务的 API key').fill('local')
  await page.getByRole('button', { name: '加进来' }).click()
  await expect(page.locator('.svc').filter({ hasText: other.provider })).toHaveCount(1)
  await page.getByRole('button', { name: '返回' }).click()
  await 开一段临时会话(page)
  await chatModel(page, flash.model)
  const chat = page.locator('.conversation .composer textarea')
  await chat.fill('分析仍使用当前会话的模型')
  const study = await openStudy(dawn)
  await expect.poll(() => models(study)).toMatchObject({ source: 'session', selected: null, effective: flash })
  await choose(study, other)
  await expect.poll(() => models(study)).toMatchObject({ follow: flash, effective: other })
  await expect(study.evaluate(() =>
    window.literature!.selectModel({ provider: 'unconfigured', model: 'not-in-catalog' }),
  )).rejects.toThrow()
  await study.close()

  const reopened = await openStudy(dawn)
  await expect.poll(() => models(reopened)).toMatchObject({ follow: flash, selected: other, effective: other })
  await chatModel(page, deep.model)
  await expect.poll(() => models(reopened)).toMatchObject({ follow: deep, selected: other, effective: other })
  await expect(chat).toHaveValue('分析仍使用当前会话的模型')
  const { revision } = await models(reopened)
  expect(requests).toHaveLength(0)
  const response = await reopened.evaluate(({ label, revision }) =>
    window.literature!.ask('Describe only the study excerpt', label, revision),
    { label: route(other), revision },
  )
  expect(response).toContain(CANNED_REPLY)
  expect(sentModels(requests)).toEqual([other.model])
  expect(JSON.stringify(requests)).not.toContain('分析仍使用当前会话的模型')

  await chat.press('Enter')
  await expect(page.locator('.turns')).toContainText(CANNED_REPLY)
  expect(sentModels(requests)).toEqual([other.model, deep.model])
  expect(JSON.stringify(requests[1])).not.toContain('Describe only the study excerpt')
  await choose(reopened, null)
  await expect.poll(() => models(reopened)).toMatchObject({ follow: deep, selected: null, effective: deep })
  await expect(page.locator('.composer .model-pill')).toContainText(deep.model)
  expect(requests).toHaveLength(2)
})
