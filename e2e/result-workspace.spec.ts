import { progressCalls, checkProgress } from "./result-progress-fixture.js"
import { applyLayout } from "../src/project/science-layout.js"
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page, TestInfo } from '@playwright/test'
import { test, expect, 在项目里开会话, 进坞 } from './fixtures.js'

async function capture(page: Page, info: TestInfo, name: string) {
  await page.mouse.move(30, 30)
  await page.screenshot({
    path: info.outputPath(name + '.png'),
    animations: 'disabled',
    scale: 'css',
    caret: 'hide',
  })
}

const svg = `<svg width="600" height="360" xmlns="http://www.w3.org/2000/svg">
  <ellipse cx="300" cy="292" rx="212" ry="13" fill="#deeee5"/>
  <path d="M142 204L81 184Q90 210 148 226M162 209Q142 292 173 292H202Q224 292 225 211M316 210Q306 292 331 292H365Q384 292 370 209" fill="#669d65"/>
  <path d="M355 207Q420 203 435 154" fill="none" stroke="#8ebf71" stroke-width="53"/>
  <circle cx="452" cy="148" r="56" fill="#8ebf71"/>
  <circle cx="464" cy="132" r="8" fill="#18362d"/><circle cx="466" cy="129" r="3" fill="white"/>
  <path d="M465 163Q477 177 496 162" stroke="#18362d" fill="none" stroke-width="4" stroke-linecap="round"/>
  <path d="M122 216C136 13 379 12 397 216Q269 270 122 216Z" fill="#24856b"/>
  <path d="M125 206Q258 253 395 206M258 67V102L310 141L288 202H222L198 141L258 102M198 141L159 116M310 141L356 116M222 202L194 224M288 202L319 224" fill="none" stroke="#acd990" stroke-width="8"/>
</svg>`
test.use({
  dawnOptions: {
    toolCall: { toolName: 'write', args: { path: 'turtle.svg', content: svg } },
    reply: '已保存。\n\n![小乌龟](./turtle.svg)',
  },
})
test('单图按会话读取，切换分析结果时收起和恢复聊天预览', async ({ dawn }, info) => {
  const { page } = dawn
  await 在项目里开会话(page)
  const input = page.locator('main textarea.composer-field')
  await input.fill('画一只小乌龟')
  await input.press('Enter')
  const thumb = page.locator('.result-strip img')
  const loaded = () => thumb.evaluate((el: HTMLImageElement) => el.naturalWidth > 0)
  await expect(thumb).toBeVisible()
  await expect.poll(loaded).toBe(true)
  await expect(page.locator('.turn.agent .md')).not.toContainText(/Image not available|Image blocked|未关联/)
  await expect(thumb).toBeInViewport({ratio:0.98})
  await capture(page, info, 'single')
  await page.getByRole("button", { name: "预览图片 turtle.svg" }).click()
  await expect(thumb).toHaveCount(0)
  await expect(page.locator('.artifacts-preview img.preview-img')).toBeVisible()
  await capture(page, info, 'preview')
  const preview = page.locator('.artifacts-preview img.preview-img')
  const add = page.getByRole('menuitem', {name:'添加到对话', exact:true})
  await expect(page.locator('.artifacts-preview').getByRole('button', {name:'添加到对话'})).toHaveCount(0)
  await preview.click({button:'right'})
  await expect(add).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(add).toHaveCount(0)
  await preview.click()
  await page.locator('dialog[open] .preview-img').click({button:'right'})
  await add.click()
  await expect(page.locator('dialog[open] .preview-img')).toHaveCount(0)
  await expect(page.locator('.plot-attachment')).toContainText('turtle.svg')
  await page.getByRole('button', { name: '回到清单', exact: true }).click()
  await expect(page.locator('.turn-artifacts .artifact-open')).toHaveAttribute('aria-label', 'turtle.svg')
  await page.getByRole('button', { name: '全部产物', exact: true }).click()
  await expect(page.locator('.artifact-thumb-grid img')).toBeVisible()
  await 进坞(page, '文件')
  await expect(thumb).toBeVisible()
  await 进坞(page, '分析结果')
  await expect(thumb).toHaveCount(0)
  await page.locator('.dock-close').click()
  await expect(thumb).toBeVisible()
  await expect.poll(loaded).toBe(true)
})

// Synthetic charts keep the gallery exercise independent of scientific runtimes.
function sampleChart(name: string) {
  const points = Array.from({ length: 120 }, (_, i) => {
    const x = 50 + ((i * 19) % 320)
    const y = 210 - ((i * 83) % 60) - Math.round(Math.abs(x - 210) * 0.7)
    const color = y > 125 ? '#acb6c2' : x < 210 ? '#4277b3' : '#d35452'
    return name === 'GO'
      ? i < 8
        ? '<rect x="45" y="' + (36 + i * 22) + '" width="' + (290 - i * 27) + '" height="14" fill="#229b87"/>'
        : ''
      : name === 'PCA'
        ? '<circle cx="' +
          (x / 2 + (i % 2) * 140 + 20) +
          '" cy="' +
          (80 + ((i * 97) % 80) + (i % 2) * 40) +
          '" r="4" fill="' +
          (i % 2 ? '#4277b3' : '#db8555') +
          '"/>'
        : '<circle cx="' + x + '" cy="' + y + '" r="3.5" fill="' + color + '"/>'
  }).join('')
  return (
    '<svg width="400" height="240" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="240" fill="white"/><text x="40" y="23" font-family="sans-serif" font-size="17">' +
    name +
    '</text><path stroke="#59646d" fill="none" d="M40 35V215H380"/>' +
    points +
    '</svg>'
  )
}

test.describe('批量图表', () => {
  test.use({
    dawnOptions: {
      toolCall: {
        toolName: 'bash',
        args: {
          command:
            "mkdir -p figures; for plot in PCA volcano GO; do for n in {01..16}; do cp $plot.svg figures/${plot}_$n.svg; done; done; printf 'group,value\\nA,1\\n' > summary.csv",
        },
      },
      reply: '示例结果已保存。可以按阶段查看样本质控、差异表达和功能富集图。',
    },
  })
  test('48 张图只在对话显示三个代表，右侧按阶段浏览，切换表格和列表', async ({ dawn }, info) => {
    const { page, workspace } = dawn
    for (const name of ['PCA', 'volcano', 'GO']) writeFileSync(join(workspace, name + '.svg'), sampleChart(name))
    await page.setViewportSize({ width: 1480, height: 940 })
    await 在项目里开会话(page)
    const input = page.locator('main textarea.composer-field')
    await input.fill('请整理这批转录组分析的示例图表')
    await input.press('Enter')
    const card = page.locator('.generated-card').last()
    await expect(card).toContainText('已生成 49 个文件', { timeout: 30000 })
    const strip = card.locator('.result-strip img')
    await expect(strip).toHaveCount(3)
    await expect
      .poll(() => strip.evaluateAll((els) => els.every((e) => (e as HTMLImageElement).naturalWidth > 0)))
      .toBe(true)
    await capture(page, info, 'batch-chat')
    await card.getByText('查看产物').click()
    const panel = page.locator('.artifacts-pane')
    await expect(panel.locator('.artifact-row')).toHaveCount(49)
    await expect(panel.locator('.preview')).toHaveCount(0)
    await page.getByRole('button', { name: '全部产物', exact: true }).click()
    await expect(strip).toHaveCount(0)
    await expect(panel.getByRole('button',{name:'按分析步骤'})).toHaveAttribute('aria-pressed','true')
    await expect(panel.locator('.result-steps')).toContainText('样本质控')
    await expect(panel.locator('.result-steps')).toContainText('summary.csv')
    await capture(page, info, 'steps')
    const beforeSwitch = dawn.requests.length
    await panel.getByRole('button',{name:'分析报告'}).click()
    await expect(panel.locator('.result-report-cover img')).toBeVisible()
    await expect(panel.locator('.result-report')).toContainText('48 张图')
    await panel.getByRole('button',{name:'下一章'}).click()
    await expect(panel.locator('.result-report h4')).toContainText('差异表达')
    await panel.locator('.result-report-cover .result-file-more').click()
    await expect(page.getByRole('menuitem',{name:'重命名',exact:true})).toBeVisible()
    await page.keyboard.press('Escape')
    await capture(page, info, 'report')
    await panel.locator('.result-report-cover .artifact-thumb-open').click()
    await expect(panel.locator('.preview-img')).toBeVisible()
    await panel.getByRole('button',{name:'回到清单',exact:true}).click()
    await expect(panel.locator('.result-report h4')).toContainText('差异表达')
    await panel.getByRole('button',{name:'按文件类型'}).click()
    await expect(panel.locator('.artifacts-group')).toHaveCount(3)
    await expect(panel.locator('.artifact-thumb-grid img')).toHaveCount(6)
    await capture(page, info, 'batch')
    expect(dawn.requests.length).toBe(beforeSwitch)
    const tile = panel.locator('.artifact-thumb-open').first()
    const name = await tile.locator('.name').innerText()
    await tile.click({button:'right'})
    await page.getByRole('menuitem', {name:'添加到对话'}).click()
    await expect(page.locator('.plot-attachment')).toContainText(name)
    await expect(panel.locator('.preview-img')).toHaveCount(0)
    await page.getByRole('button', {name:'移除绘图附件'}).click()
    await panel.locator('.artifacts-group').filter({ hasText: '差异表达' }).getByText('查看全部').click()
    await expect(panel.locator('.artifact-thumb')).toHaveCount(16)
    await panel.getByText('列表视图').click()
    await expect(panel.locator('.artifact-row')).toHaveCount(16)
    await panel.getByText('网格').click()
    await panel.locator('.artifact-thumb-open').first().click()
    await expect(panel.locator('.preview-img')).toBeVisible()
    await panel.getByText('下一张图').click()
    await expect(panel.locator('.result-nav').first()).toContainText('2 / 16')
    await expect(panel.locator('.preview-img')).toBeVisible()
    await expect(panel.locator('.visual-preview-head .name')).toHaveText(/volcano_0?2.svg/)
    await capture(page, info, 'batch-detail')
    await panel.locator('.preview-img').click({button:'right'})
    const add = page.getByRole('menuitem', {name:'添加到对话'})
    await expect(add).toBeVisible()
    await capture(page, info, 'figure-menu')
    await add.click()
    await expect(page.locator('.plot-attachment')).toContainText(/volcano_0?2.svg/)
    await panel.getByRole('button', { name: /表格/ }).click()
    await expect(panel.locator('.artifact-row')).toHaveCount(1)
    await expect(panel.locator('.artifact-row')).toContainText('summary.csv')
    await panel.locator('.artifact-open').click({button:'right'})
    await expect(page.getByRole('menuitem',{name:'另存为…',exact:true})).toBeVisible()
    await page.keyboard.press('Escape')
    await page.locator('.dock-close').click()
    await expect(strip).toHaveCount(3)
  })
})

test.describe('服务器项目', () => {
  test.use({ dawnOptions: { fakeSsh: true } })
  test('按会话项目读取服务器缩略图，断开连接后不能回退读取本地同名文件', async ({ dawn }) => {
    const { page, workspace } = dawn
    writeFileSync(join(workspace, 'chart.svg'), 'not the server image')
    const data = await page.evaluate(async (svg) => {
      async function call(op: string, input: unknown = {}) {
        const r = await window.dawn!.invoke(op, input)
        if (!r.ok) throw Error(op + ' ' + r.error?.message)
        return r.data
      }
      const { id: connectionId } = (await call('saveConnection', {
        label: 'Demo',
        host: 'demo.example',
        username: 'dawn',
        secret: 'dawn',
      })) as { id: string }
      await call('connectRemote', { id: connectionId })
      await call('createBrowserDirectory', { connectionId, path: '/home/dawn', name: 'demo' })
      const root = '/home/dawn/demo'
      const providers = (await call('getProviders')) as { agents: { kind: string; agentId: string }[] }
      const agentId = providers.agents.find((a) => a.kind === 'native')!.agentId
      const { sessionId } = (await call('createTask', { connectionId, agentId, remoteProjectPath: root })) as {
        sessionId: string
      }
      await call('saveCodeDocument', { connectionId, path: root + '/chart.svg', text: svg, expectedVersion: null })
      const req = { sessionId, resultThumbnail: true, path: 'chart.svg' }
      const online = await call('readFile', req)
      const directory = await call('browseDirectory', {connectionId, path:root, initialPath:root})
      await call('disconnectRemote', { id: connectionId })
      const offline = await window.dawn!.invoke('readFile', req)
      const catalog = await call('listArtifacts', { sessionId })
      return { online, directory, offline: offline.ok, catalog }
    }, svg)
    expect(data.online).toMatchObject({ kind: 'image', base64: Buffer.from(svg).toString('base64') })
    expect(data.directory).toMatchObject({projectPath:'/home/dawn/demo', entries:expect.arrayContaining([
      expect.objectContaining({name:'chart.svg', size:Buffer.byteLength(svg), modifiedAt:expect.any(String)})
    ])})
    expect(data.offline).toBe(false)
    expect(data.catalog).toMatchObject({ offlineResults: [] })
  })
})


test.describe("本地分析进度", () => {
  test.use({ dawnOptions: { realKernels: true, toolCall: progressCalls, reply: "核对完成。" } })
  test.beforeEach(async ({ dawn }) => {
    const path = process.env.DAWN_E2E_PYTHON
    test.skip(!path)
    applyLayout(dawn.workspace)
    const { page } = dawn
    await 在项目里开会话(page)
    expect(
      (await page.evaluate((path) => window.dawn!.invoke("setInterpreter", { language: "python", path }), path!))
        .ok,
    ).toBe(true)
  })
  test("真实内核逐步更新三种视图", async ({ dawn }, info) => {
    await checkProgress(dawn.page, info, "本机")
  })
  test.describe("部分执行", () => {
    const calls = [
      progressCalls[0]!,
      {
        toolName: "run_code",
        args: { language: "python", code: "print(undefined_sample)", analysisStep: { number: 2 } },
      },
      progressCalls[1]!,
    ]
    test.use({ dawnOptions: { realKernels: true, toolCall: calls, reply: "只执行前两步。" } })
    test("第二步报错修复后只计算一次，不把后两步当作已完成", async ({ dawn }, info) => {
      const { page } = dawn
      await page.setViewportSize({ width: 1480, height: 960 })
      await 进坞(page, "分析结果")
      const input = page.locator("main.main textarea.composer-field")
      await input.fill("用 Python 查看样本分组")
      await input.press("Enter")
      await expect(page.locator(".turn.agent .md").last()).toContainText("只执行前两步", { timeout: 20000 })
      await expect(page.locator(".result-progress-head")).toContainText("已完成 2 / 4")
      await expect(page.locator(".result-progress-head")).toContainText("未完成")
      await expect(page.locator(".result-clock")).toHaveCount(0)
      await expect(page.locator(".result-step")).toHaveCount(4)
      await expect(page.locator(".result-step[data-state=waiting]")).toHaveCount(2)
      await expect(page.locator(".result-step[data-state=done] img.kout-img")).toBeVisible()
      const scripts=page.locator(".conversation-script-head")
      await expect(scripts).toHaveCount(2)
      await expect(scripts.last()).toContainText("已运行")
      await capture(page, info, "partial")
    })
  })
})

test("结果文件菜单操作同一份源文件，只有文件坞接受拖放", async ({dawn},info)=>{
  const {page,workspace,app,dir}=dawn
  const {existsSync,readFileSync}=await import("node:fs")
  await 在项目里开会话(page)
  const input=page.locator("main textarea.composer-field")
  await input.fill("画一只小乌龟")
  await input.press("Enter")
  await expect(page.locator(".result-strip img")).toBeVisible()
  await 进坞(page,"分析结果")
  const panel=page.locator(".analysis-delivery")
  const thumb=panel.locator(".artifact-thumb-open")
  const menu=(name:string)=>page.getByRole("menuitem",{name,exact:true})
  await expect(thumb).toHaveAttribute("aria-label","turtle.svg")
  const blocked=await thumb.evaluate(el=>{
    const dt=new DataTransfer()
    dt.items.add(new File(["data"],"unexpected.csv"))
    const fire=(type:string)=>!el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt}))
    return [fire("dragstart"),fire("dragover"),fire("drop")]
  })
  expect(blocked).toEqual([true,true,true])
  expect(existsSync(join(workspace,"unexpected.csv"))).toBe(false)
  await expect(page.locator(".file-drop-layer")).toHaveCount(0)
  await thumb.click({button:"right"})
  await expect(menu("另存为…")).toBeVisible()
  await expect(menu("剪切")).toHaveCount(0)
  await expect(menu("粘贴")).toHaveCount(0)
  await expect(menu("删除")).toBeVisible()
  await capture(page,info,"result-file-menu")
  await menu("重命名").click()
  await page.getByRole("textbox",{name:"新名称"}).fill("新结果.svg")
  await page.getByRole("button",{name:"确认重命名"}).click()
  await expect(thumb).toHaveAttribute("aria-label","新结果.svg",{timeout:5000})
  expect(existsSync(join(workspace,"turtle.svg"))).toBe(false)
  expect(readFileSync(join(workspace,"新结果.svg"),"utf8")).toContain("<svg")
  await panel.getByRole("button",{name:"文件操作：新结果.svg",exact:true}).click()
  await menu("复制").click()
  await 进坞(page,"文件")
  const files=page.locator(".files-view")
  const strip = page.locator(".result-strip")
  await expect(strip.getByRole("button", {name:"预览图片 新结果.svg"})).toBeVisible({timeout:4000})
  await expect(strip.locator("img")).toBeVisible()
  await expect(page.locator(".turn.agent .md")).not.toContainText("未关联")
  await files.getByRole("button",{name:"粘贴到此处"}).click()
  await expect(files.locator('.tree-row[data-dock-path$="/新结果 (2).svg"]')).toBeVisible()
  await files.locator('.tree-row[data-dock-path$="/新结果.svg"]').click({button:"right"})
  await menu("重命名").click()
  await page.getByRole("textbox",{name:"新名称"}).fill("最终图.svg")
  await page.getByRole("button",{name:"确认重命名"}).click()
  await expect(files.locator('.tree-row[data-dock-path$="/最终图.svg"]')).toBeVisible()
  await 进坞(page,"分析结果")
  await expect(thumb).toHaveAttribute("aria-label","最终图.svg")
  await 进坞(page,"文件")
  await strip.getByRole("button", {name:"预览图片 最终图.svg"}).click({timeout:4000})
  await expect(panel.locator("img.preview-img")).toBeVisible()
  await panel.getByRole("button",{name:"文件操作",exact:true}).click()
  await menu("删除").click()
  await expect(page.getByText("把这个文件移到废纸篓？",{exact:true})).toBeVisible()
  await page.getByRole("button",{name:"取消",exact:true}).click()
  expect(existsSync(join(workspace,"最终图.svg"))).toBe(true)
  // Keep the test entirely within its temporary workspace, including the trash destination.
  const trashed=join(dir,"trashed.svg")
  await app.evaluate(({shell},dest)=>{
    shell.trashItem=async path=>process.getBuiltinModule("fs").promises.rename(path,dest)
  },trashed)
  await panel.locator("img.preview-img").click({button:"right"})
  await menu("删除").click()
  await page.getByRole("dialog").getByRole("button",{name:"移到废纸篓",exact:true}).click()
  await expect(panel.locator(".turn-artifacts").getByRole("button", {name:"最终图.svg", exact:true})).toBeDisabled()
  await panel.getByRole("button", {name:"全部产物", exact:true}).click()
  await expect(thumb).toBeDisabled()
  expect(existsSync(trashed)).toBe(true)
  await 进坞(page,"文件")
  await expect(files.locator('.tree-row[data-dock-path$="/新结果 (2).svg"]')).toBeVisible()
  await expect(files.locator('.tree-row[data-dock-path$="/最终图.svg"]')).toHaveCount(0)
  await expect(strip).toHaveCount(0)
  await expect(page.getByRole("button", {name:"打开产物 最终图.svg"})).toBeDisabled()
})

test.describe('结果文件布局', () => {
  test.use({
    dawnOptions: {
      toolCall: {
        toolName: 'bash',
        args: {
          command: [
            'mkdir -p figures tables scripts',
            'cp PCA.svg figures/PCA.svg',
            'cp volcano.svg figures/volcano.svg',
            'cp GO.svg figures/GO.svg',
            "printf 'group,value\\nA,1\\n' > tables/summary.csv",
            "printf 'id\\tcount\\n' > tables/counts.tsv",
            "printf '# Summary' > report.md",
            "printf '# Example' > scripts/plot.py",
            "printf '{}' > config.json",
            "printf 'sample' > reads.fastq",
          ].join('; '),
        },
      },
      reply: '示例图表、数据和脚本已保存。',
    },
  })
  test('图标视图和详细列表展现混合文件，保留预览、菜单和筛选', async ({ dawn }, info) => {
    const { page, workspace } = dawn
    for (const name of ['PCA', 'volcano', 'GO']) writeFileSync(join(workspace, name + '.svg'), sampleChart(name))
    await page.setViewportSize({ width: 1480, height: 940 })
    await 在项目里开会话(page)
    const input = page.locator('main textarea.composer-field')
    await input.fill('整理这批转录组示例的图表、数据和脚本')
    await input.press('Enter')
    await expect(page.locator('.generated-card').last()).toContainText('已生成 9 个文件')
    await 进坞(page, '分析结果')
    const panel = page.locator('.artifacts-pane')
    const rows = panel.locator('.result-files-open')
    const views = panel.getByRole('navigation', { name: '结果视图' })
    await expect(views.locator('button svg')).toHaveCount(5)
    for (const name of ['按分析步骤', '按文件类型', '分析报告', '图标视图', '详细列表']) {
      await views.getByRole('button', { name }).hover()
      await expect(page.getByRole('tooltip').filter({ hasText: name })).toBeVisible({ timeout: 2500 })
    }
    const icons = panel.getByRole('button', { name: '图标视图' })
    const details = panel.getByRole('button', { name: '详细列表' })
    await icons.click()
    await expect(rows).toHaveCount(9)
    await expect(rows.locator('img')).toHaveCount(3)
    await capture(page, info, 'icons')
    await panel.getByRole('button', { name: 'reads.fastq', exact: true }).click({ button: 'right' })
    await expect(page.getByRole('menuitem', { name: '重命名', exact: true })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /剪切|粘贴/ })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await details.click()
    await expect(rows).toHaveCount(9)
    await expect(rows.first()).toContainText('2 字节', { timeout: 5000 })
    const checkDates = async () => {
      const dates = rows.locator('> span:last-child')
      await expect(dates.first()).toHaveText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
      expect(await dates.evaluateAll(cells => cells.every(el =>
        getComputedStyle(el).whiteSpace === 'nowrap' && el.scrollWidth <= el.clientWidth + 1
      ))).toBe(true)
    }
    await checkDates()
    await expect(views.locator('.result-view-name')).toHaveText('详细列表')
    await capture(page, info, 'details')
    await views.screenshot({ path: info.outputPath('view-buttons.png'), scale: 'device' })
    await panel.getByRole('button', { name: '大小' }).click()
    await expect(rows.first()).toHaveAttribute('aria-label', /\.svg$/)
    await panel.getByRole('combobox', { name: '格式' }).selectOption('SVG')
    await expect(rows).toHaveCount(3)
    await rows.first().click()
    await expect(page.locator('.preview-img').first()).toBeVisible()
    await page.getByRole('button', { name: '回到清单', exact: true }).click()
    await expect(rows).toHaveCount(3)
    await icons.click()
    await expect(rows).toHaveCount(3)
    await 进坞(page, '文件')
    await 进坞(page, '分析结果')
    await expect(icons).toHaveAttribute('aria-pressed', 'true')
    await page.setViewportSize({ width: 900, height: 850 })
    await expect.poll(() => panel.evaluate((el) => el.clientWidth)).toBeLessThan(320)
    for (const [button, name] of [
      [icons, 'icons-narrow'],
      [details, 'details-narrow'],
    ] as const) {
      await button.click()
      await expect(rows).toHaveCount(9)
      await expect.poll(() => panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
      if (button === details) {
        await expect(rows.first()).toContainText('2 字节')
        await checkDates()
        expect(
          await rows
            .locator('> span:nth-child(3)')
            .evaluateAll((cells) => cells.every((el) => el.scrollWidth <= el.clientWidth + 1)),
        ).toBe(true)
      }
      await capture(page, info, name)
    }
  })
})
