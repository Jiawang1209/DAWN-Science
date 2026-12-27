import { test, expect, CANNED_REPLY, 进坞 } from './fixtures.js'
import { basename, join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import Database from 'better-sqlite3'

test.describe('App homepage', () => {
  test.use({ dawnOptions: { showHome: true } })

  test('从首页移除项目只清除该项目的侧边对话，取消时保留挂载', async ({ dawn }) => {
    const { page } = dawn
    const home = page.locator('.app-home')
    await home.locator('.app-home-project').first().click()
    await page.locator('main.main .composer textarea').fill('建立项目会话')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByText(CANNED_REPLY, { exact: false }).last()).toBeVisible()
    await 进坞(page, '对话')
    const dock = page.locator('aside.right-dock')
    await dock.getByRole('button', { name: '另开一段', exact: true }).click()
    await expect(dock.locator('.side-chat-head')).toBeVisible()
    const readDock = () => page.evaluate(() => JSON.parse(localStorage.getItem('dawn.project.side-session') ?? '{}'))
    const keys = Object.keys(await readDock())
    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatch(/^p:/)
    await page.evaluate(() => {
      const key = 'dawn.project.side-session'
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), 'p:other': 'keep' }))
    })
    const before = await readDock()
    await page.getByRole('button', { name: '首页', exact: true }).click()
    const remove = async () => {
      await home.getByRole('button', { name: /项目操作：/ }).click()
      await page.getByRole('menuitem', { name: /删除项目：/ }).click()
    }
    await remove()
    const dialog = page.getByRole('dialog', { name: /从工作台移除项目/ })
    await dialog.getByRole('button', { name: '取消' }).click()
    expect(await readDock()).toEqual(before)
    await remove()
    await dialog.getByRole('button', { name: '移除项目' }).click()
    await expect(home).toContainText('还没有项目')
    expect(await readDock()).toEqual({ 'p:other': 'keep' })
  })

  test('首页移除已经选中但尚未发言的项目，不把下一句发到旧目录', async ({ dawn }) => {
    const { page, workspace } = dawn
    const home = page.locator('.app-home')
    await home.locator('.app-home-project').first().click()
    await expect(page.locator('main.main .composer textarea')).toBeVisible()
    await page.getByRole('button', { name: '首页', exact: true }).click()
    await home.getByRole('button', { name: /项目操作：/ }).click()
    await page.getByRole('menuitem', { name: /删除项目：/ }).click()
    await page.getByRole('dialog', { name: /从工作台移除项目/ }).getByRole('button', { name: '移除项目' }).click()
    await expect(home).toContainText('还没有项目')
    await home.getByRole('button', { name: '进入工作台' }).click()
    await page.locator('main.main .composer textarea').fill('移除后的新消息')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByText(CANNED_REPLY, { exact: false }).last()).toBeVisible()
    const tasks = await page.evaluate(async () => (await window.dawn!.invoke('listTasks', {})).data) as { workspace?: string; title?: string }[]
    const created = tasks.find(task => task.title === '移除后的新消息')
    expect(created).toBeDefined()
    expect(created?.workspace).not.toBe(workspace)
  })

  test('首页移除本地项目保留磁盘文件和正在编辑的普通对话', async ({ dawn }) => {
    const { page, workspace } = dawn
    const home = page.locator('.app-home')
    const file = join(workspace, 'keep.py')
    writeFileSync(file, 'print(42)\n')
    await home.getByRole('button', { name: '新建对话', exact: true }).click()
    const field = page.locator('main.main .composer textarea')
    await field.fill('未关联项目的会话')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByText(CANNED_REPLY, { exact: false }).last()).toBeVisible()
    await field.fill('不要清空这份草稿')
    await page.getByRole('button', { name: '首页', exact: true }).click()
    await home.getByRole('button', { name: /项目操作：/ }).click()
    await page.getByRole('menuitem', { name: /删除项目：/ }).click()
    const dialog = page.getByRole('dialog', { name: /从工作台移除项目/ })
    await expect(dialog).toContainText('0 个会话')
    await dialog.getByRole('button', { name: '移除项目', exact: true }).click()
    await expect(home).toContainText('还没有项目')
    await expect(home.getByRole('region', { name: '最近会话' })).toContainText('未关联项目的会话')
    expect(readFileSync(file, 'utf8')).toBe('print(42)\n')
    await home.getByRole('button', { name: '进入工作台' }).click()
    await expect(field).toHaveValue('不要清空这份草稿')
  })

  test('首页可直接移除目录丢失的当前项目，先确认影响，取消和移除都留在首页', async ({ dawn }, info) => {
    const { page, dir } = dawn
    const home = page.locator('.app-home')
    await expect(home.locator('.app-home-project')).toBeVisible()
    const path = await page.evaluate(async parentDirectory => {
      const created = await window.dawn!.invoke('createProject', { parentDirectory, name: '草地调查', scienceLayout: false })
      if (!created.ok) throw new Error(JSON.stringify(created.error))
      return (created.data as { workspace: string }).workspace
    }, dir)
    writeFileSync(join(path, '样地.csv'), 'plot,cover\n1,65\n')
    await page.reload()
    const project = home.locator('.app-home-project-card').filter({ hasText: '草地调查' })
    await project.locator('.app-home-project').click()
    await page.locator('.composer textarea').fill('整理样地记录')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByText(CANNED_REPLY, { exact: false }).last()).toBeVisible()
    await page.getByRole('button', { name: '首页', exact: true }).click()
    const history = home.getByRole('region', { name: '最近会话' })
    await expect(history).toContainText('整理样地记录')

    // Simulate a folder moved in Finder, without deleting any test data.
    const moved = join(dir, '已转移的草地调查')
    renameSync(path, moved)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(project).toContainText('目录丢失')
    const more = project.getByRole('button', { name: '项目操作：草地调查' })
    const remove = page.getByRole('menuitem', { name: '删除项目：草地调查' })
    await more.click()
    await expect(remove).toHaveText('移除项目')
    await expect(remove).toBeInViewport()
    await page.screenshot({ path: info.outputPath('home-remove-missing.png'), animations: 'disabled' })
    await remove.click()
    const dialog = page.getByRole('dialog', { name: '从工作台移除项目「草地调查」？' })
    await expect(dialog).toContainText('1 个会话')
    await expect(dialog).toContainText('磁盘上的文件夹不会被删除')
    await expect(dialog).toContainText(path)
    await expect(dialog.getByRole('button', { name: '取消' })).toBeFocused()
    await page.screenshot({ path: info.outputPath('home-remove-confirm.png'), animations: 'disabled' })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(history).toContainText('整理样地记录')
    await more.click()
    await remove.click()
    await dialog.getByRole('button', { name: '移除项目', exact: true }).click()
    await expect(project).toHaveCount(0)
    await expect(home).toBeVisible()
    await expect(history).toContainText('还没有会话')
    await expect(home.locator('.app-home-project-card')).toHaveCount(1)
    expect(existsSync(path)).toBe(false)
    expect(readFileSync(join(moved, '样地.csv'), 'utf8')).toBe('plot,cover\n1,65\n')
    await page.reload()
    await expect(home.locator('.app-home-project-card')).toHaveCount(1)
    await expect(project).toHaveCount(0)
    await expect(history).toContainText('还没有会话')
  })

  test('groups recent work by local date and keeps long titles and timestamps usable', async ({ dawn }, info) => {
    const { page } = dawn
    const titles = [
      '核对草地利用强度分级面积', '调整网络图的节点颜色与图例', '整理外业样点与遥感像元对应表',
      '筛选土壤碳循环的长期观测文献', '比较不同样本的网络拓扑指标',
      '补充结题报告中的数据来源，核对各年度外业记录与遥感影像的时间范围', '导出样地分布图',
    ]
    const ids = await page.evaluate(async ({ dir, titles }) => {
      const { invoke } = window.dawn!
      const original = (await invoke('listProjects', {})).data as { projectId: string; temporary?: boolean; workspace: string }[]
      const first = original.find(row => !row.temporary)!
      const updated = await invoke('updateProject', { projectId: first.projectId, name: '草地利用强度', favorite: true })
      if (!updated.ok) throw new Error(JSON.stringify(updated.error))
      const workspaces = [first.workspace]
      for (const name of ['样地监测', '文献整理', '微生物共现网络']) {
        const project = await invoke('createProject', { parentDirectory: dir, name, scienceLayout: false })
        if (!project.ok) throw new Error(JSON.stringify(project.error))
        workspaces.push((project.data as { workspace: string }).workspace)
      }
      const providers = (await invoke('getProviders', {})).data as { agents: { agentId: string }[] }
      const sessions = []
      for (const [index, title] of titles.entries()) {
        const workspace = workspaces[[0, 3, 0, 2, 3, 0, 0][index]!]!
        const task = await invoke('createTask', { agentId: providers.agents[0]!.agentId, workspace })
        if (!task.ok) throw new Error(JSON.stringify(task.error))
        const { sessionId } = task.data as { sessionId: string }
        const renamed = await invoke('renameSession', { sessionId, title })
        if (!renamed.ok) throw new Error(JSON.stringify(renamed.error))
        sessions.push(sessionId)
      }
      localStorage.setItem('dawn.global.theme', 'light')
      return sessions
    }, { dir: dawn.dir, titles })
    // Only the fixture database contains these empty conversations (no runs).
    const now = new Date(2026, 11, 16, 14, 56)
    const db = new Database(dawn.dbPath, { fileMustExist: true })
    try {
      const stamp = db.prepare('UPDATE sessions SET created_at = ? WHERE id = ?')
      ids.forEach((id, i) => {
        const minutes = [8, 42, 130, 1310, 1590, 3230, 370 * 1440][i]!
        expect(stamp.run(new Date(now.getTime() - minutes * 60_000).toISOString(), id).changes).toBe(1)
      })
    } finally { db.close() }
    await page.clock.setFixedTime(now)
    await page.setViewportSize({ width: 1180, height: 900 })
    await page.reload()
    const history = page.locator('.app-home-history')
    await expect(history.locator('.app-home-resume')).toContainText(titles[0]!)
    await expect(history.locator('h3')).toHaveText(['今天', '昨天', '更早'])
    await expect(history.locator('.app-home-history-row')).toHaveCount(6)
    const topics = await history.locator('.app-home-context').evaluateAll(nodes =>
      nodes.map(el => ({ x: el.getBoundingClientRect().left, color: getComputedStyle(el, '::before').filter })))
    expect(new Set(topics.map(item => item.x)).size).toBe(1)
    expect(new Set(topics.map(item => item.color)).size).toBe(3)
    const projects = page.locator('.app-home-list')
    const card = (name: string) => projects.locator('article').filter({ hasText: name })
    await expect(card('样地监测')).toContainText('暂无会话')
    await expect(card('草地利用强度').locator('time')).toHaveText('8分钟前')
    await expect(card('文献整理').locator('time')).toHaveText('昨天')
    for (const name of ['草地利用强度', '微生物共现网络', '文献整理']) {
      const color = await history.locator('.app-home-context').filter({ hasText: name }).first().evaluate(el => getComputedStyle(el, '::before').filter)
      expect(await card(name).locator('.app-home-folder').evaluate(el => getComputedStyle(el).filter)).toBe(color)
    }
    await expect(history.locator('time').last()).toContainText('2025')
    expect(await history.locator('time').last().evaluate(el => el.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right)).toBe(true)
    const long = history.getByText(titles[5]!, { exact: true })
    await expect(long).toHaveAttribute('title', titles[5]!)
    expect(await long.evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis')).toBe(true)
    await page.screenshot({ animations: 'disabled', path: info.outputPath('recent-light.png') })
    const open = card('草地利用强度').locator('.app-home-project')
    await open.hover()
    await expect(page.getByRole('tooltip')).toHaveText(/[/\\]workspace$/)
    expect(await open.innerText()).not.toContain(dawn.workspace)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    const more = card('草地利用强度').getByRole('button', { name: '项目操作：草地利用强度' })
    await more.click()
    await expect(page.getByRole('menuitem', { name: '重新定位', exact: true })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('menuitem', { name: '项目设置：草地利用强度' })).toBeFocused()
    await page.screenshot({ animations: 'disabled', path: info.outputPath('project-more.png') })
    await page.keyboard.press('Escape')
    await expect(more).toBeFocused()
    await page.evaluate(() => localStorage.setItem('dawn.global.theme', 'dark'))
    await page.reload()
    await expect(page.locator('html')).toHaveClass(/dawn-dark/)
    await expect(history.locator('.app-home-resume')).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: info.outputPath('recent-dark.png') })
    for (const width of [900, 390, 320]) {
      await page.setViewportSize({ width, height: 780 })
      expect(await projects.locator('article, .app-home-project').evaluateAll(nodes => nodes.every(el => el.scrollWidth <= el.clientWidth + 1))).toBe(true)
      if (width <= 390) await projects.screenshot({ animations: 'disabled', path: info.outputPath(`projects-${width}.png`) })
      await history.locator('.app-home-resume').scrollIntoViewIfNeeded()
      expect(await history.locator('.app-home-session, time').evaluateAll(nodes => nodes.every(el => el.scrollWidth <= el.clientWidth + 1))).toBe(true)
      const target = width > 700 ? page : history
      await target.screenshot({ animations: 'disabled', path: info.outputPath(`recent-${width}.png`) })
    }
    await page.addInitScript(() => localStorage.setItem('dawn.global.lang', 'en'))
    await page.reload()
    await expect(history.locator('h3')).toHaveText(['Today', 'Yesterday', 'Earlier'])
    await expect(history.locator('.app-home-resume')).toContainText('8 minutes ago')
    await expect(card('文献整理')).toContainText('1 session')
    await projects.screenshot({ animations: 'disabled', path: info.outputPath('projects-english-320.png') })
    await history.screenshot({ animations: 'disabled', path: info.outputPath('recent-english-320.png') })
  })

  test('shows one brand, larger actions on one row, and persistent favorite groups', async ({ dawn }, info) => {
    const { page } = dawn
    await expect(page.locator('.app-home-project-card').first()).toBeVisible()
    await expect(page.locator('.app-home-shell > header')).toHaveCount(0)
    const actions = await page.locator('.app-home-actions button').evaluateAll(buttons => buttons.map(button => ({ y: button.getBoundingClientRect().y, height: button.getBoundingClientRect().height, icon: button.querySelector('svg')!.getBoundingClientRect().width })))
    expect(actions).toHaveLength(4)
    expect(new Set(actions.map(action => action.y)).size).toBe(1)
    expect(actions.every(action => action.height >= 40 && action.icon >= 20)).toBe(true)
    const star = page.locator('.app-home-project-card').first().getByRole('button', { name: /^收藏项目：/ })
    await star.click()
    const favorites = page.getByRole('group', { name: '已收藏', exact: true })
    await expect(favorites.getByRole('button', { name: /^取消收藏项目：/ })).toHaveAttribute('aria-pressed', 'true')
    await page.reload()
    await expect(favorites).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: info.outputPath('home-favorites-light.png') })
    await favorites.getByRole('button', { name: /^取消收藏项目：/ }).click()
    await expect(favorites).toHaveCount(0)
    await expect(page.getByRole('group', { name: '本地项目', exact: true })).toBeVisible()
    await page.setViewportSize({ width: 390, height: 760 })
    expect(await page.locator('.app-home').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.screenshot({ animations: 'disabled', path: info.outputPath('home-mobile-light.png') })
  })

  test('enters a terminal directly, selects empty projects and runs shell and natural language in place', async ({ dawn }, info) => {
    const { page } = dawn
    const created = await page.evaluate(async parentDirectory => {
      const response = await window.dawn!.invoke('createProject', { parentDirectory, name: '第二个项目', scienceLayout: false })
      if (!response.ok) throw new Error(JSON.stringify(response.error))
      return response.data as { workspace: string }
    }, dawn.dir)
    await page.reload()
    await expect(page.locator('.app-home-project-card')).toHaveCount(2)
    await expect(page.getByRole('button', { name: '会话模式', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '终端模式', exact: true }).click()
    const dock = page.locator('.main .terminal-workspace')
    await expect(dock.locator('.xterm-helper-textarea')).toBeAttached()
    await expect(page.locator('.sidebar .proj-item')).toHaveCount(2)
    expect(await page.evaluate(async () => (await window.dawn!.invoke('listTasks', {})).data)).toEqual([])
    await page.locator('.sidebar .proj-item').filter({ hasText: basename(created.workspace) }).locator('.row').first().click()
    await expect(dock.locator('.dock-cwd')).toHaveAttribute('title', created.workspace)
    await dock.locator('.xterm-helper-textarea').focus()
    await page.keyboard.type('printf "%s" "$PWD" > terminal-project-proof.txt')
    await page.keyboard.press('Enter')
    await expect.poll(() => existsSync(join(created.workspace, 'terminal-project-proof.txt'))).toBe(true)
    expect(readFileSync(join(created.workspace, 'terminal-project-proof.txt'), 'utf8')).toBe(created.workspace)
    await page.screenshot({ animations: 'disabled', path: info.outputPath('home-terminal-project-light.png') })
    await dock.getByRole('button', { name: 'DAWN 模式', exact: true }).click()
    await expect(dock.getByRole('button', { name: 'DAWN 模式', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await dock.locator('.xterm-helper-textarea').focus()
    await page.keyboard.type('首页终端自然语言入口验证')
    await page.keyboard.press('Enter')
    await expect.poll(() => dawn.requests.length).toBeGreaterThan(0)
    await page.getByRole('button', { name: '首页', exact: true }).click()
    await expect(page.getByRole('button', { name: '终端模式', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '会话模式', exact: true }).click()
    await expect(page.locator('.main .composer textarea')).toBeVisible()
    await expect(page.locator('.dock')).toHaveCount(0)
    await expect(page.locator('.main .turns')).toContainText('首页终端自然语言入口验证')
    await expect(page.locator('.main .turns')).toContainText(CANNED_REPLY)
  })

  test('opens the workbench without a new task and keeps mode entries usable in narrow English dark windows', async ({ dawn }, info) => {
    const { page } = dawn
    await expect(page.getByRole('button', { name: '进入工作台', exact: true })).toBeEnabled()
    await page.screenshot({ animations: 'disabled', path: info.outputPath('home-modes-light.png') })
    await page.getByRole('button', { name: '进入工作台', exact: true }).click()
    await expect(page.locator('.main .composer textarea')).toBeVisible()
    await expect(page.locator('.sidebar .proj-item')).toHaveCount(1)
    expect(await page.evaluate(async () => (await window.dawn!.invoke('listTasks', {})).data)).toEqual([])
    await page.getByRole('button', { name: '首页', exact: true }).click()
    await page.addInitScript(() => {
      localStorage.setItem('dawn.global.lang', 'en')
      localStorage.setItem('dawn.global.theme', 'dark')
    })
    await page.reload()
    await page.setViewportSize({ width: 390, height: 760 })
    const home = page.locator('.app-home')
    await expect(home.getByRole('button', { name: 'Conversation mode', exact: true })).toHaveAttribute('aria-pressed', 'true')
    for (const name of ['Conversation mode', 'Terminal mode', 'New chat', 'Open project', 'New project', 'Open workbench']) {
      const button = home.getByRole('button', { name, exact: true })
      await expect(button).toBeInViewport()
      const bounds = (await button.boundingBox())!
      expect(bounds.x).toBeGreaterThanOrEqual(0)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(390)
    }
    expect(await home.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.screenshot({ animations: 'disabled', path: info.outputPath('home-modes-english-dark-390.png') })
    await home.getByRole('button', { name: 'Terminal mode', exact: true }).click()
    await expect(page.locator('.main .terminal-workspace')).toBeVisible()
    await expect(page.locator('.main .dock .term-host')).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: info.outputPath('home-terminal-english-dark-390.png') })
    // The existing <=768px layout hides navigation; desktop terminal mode retains it.
    await page.setViewportSize({ width: 900, height: 760 })
    await expect(page.locator('.sidebar')).toBeVisible()
    await expect(page.locator('.sidebar .proj-item')).toHaveCount(1)
    await page.screenshot({ animations: 'disabled', path: info.outputPath('home-terminal-english-dark-900.png') })
  })

  test('choosing a different empty project in the workbench routes the first message to that directory', async ({ dawn }) => {
    const { page } = dawn
    const created = await page.evaluate(async parentDirectory => {
      const response = await window.dawn!.invoke('createProject', { parentDirectory, name: '会话选择项目', scienceLayout: false })
      if (!response.ok) throw new Error(JSON.stringify(response.error))
      return response.data as { workspace: string }
    }, dawn.dir)
    await page.reload()
    await page.locator('.app-home-project').filter({ hasText: basename(dawn.workspace) }).first().click()
    await page.getByRole('button', { name: '首页', exact: true }).click()
    await page.getByRole('button', { name: '进入工作台', exact: true }).click()
    await page.locator('.sidebar .proj-item').filter({ hasText: basename(created.workspace) }).locator('.row').first().click()
    await page.locator('.main .composer textarea').fill('这是在新选择项目中的第一条消息')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.locator('.main .turns')).toContainText(CANNED_REPLY)
    const tasks = await page.evaluate(async () => (await window.dawn!.invoke('listTasks', {})).data) as { workspace?: string }[]
    expect(tasks).toHaveLength(1)
    expect(tasks[0]!.workspace).toBe(created.workspace)
  })

  test('scrolls project and conversation lists independently and keeps narrow windows usable', async ({ dawn }, info) => {
    const { page } = dawn
    await expect(page.locator('.app-home-project-card').first()).toBeVisible()
    await page.evaluate(async parentDirectory => {
      const original = (await window.dawn!.invoke('listProjects', {})).data as { temporary?: boolean; workspace: string }[]
      for (let i = 1; i <= 12; i++) {
        const created = await window.dawn!.invoke('createProject', { parentDirectory, name: `滚动示例项目${String(i).padStart(2, '0')}`, scienceLayout: false })
        if (!created.ok) throw new Error(JSON.stringify(created.error))
        if (i <= 3) {
          const saved = await window.dawn!.invoke('updateProject', { projectId: (created.data as { projectId: string }).projectId, favorite: true })
          if (!saved.ok) throw new Error(JSON.stringify(saved.error))
        }
      }
      const providers = (await window.dawn!.invoke('getProviders', {})).data as { agents: { agentId: string }[] }
      for (let i = 1; i <= 14; i++) {
        const task = await window.dawn!.invoke('createTask', { agentId: providers.agents[0]!.agentId, workspace: original.find(row => !row.temporary)!.workspace })
        if (!task.ok) throw new Error(JSON.stringify(task.error))
        const renamed = await window.dawn!.invoke('renameSession', { sessionId: (task.data as { sessionId: string }).sessionId, title: `滚动示例会话${String(i).padStart(2, '0')}` })
        if (!renamed.ok) throw new Error(JSON.stringify(renamed.error))
      }
    }, dawn.dir)
    await page.reload()
    await page.setViewportSize({ width: 1440, height: 800 })
    const projects = page.locator('section[aria-labelledby="app-home-projects"]')
    await expect(projects.locator('article')).toHaveCount(13)
    const metrics = await projects.evaluate(el => ({ overflow: getComputedStyle(el).overflowY, content: el.scrollHeight, height: el.clientHeight }))
    expect(metrics.overflow).toBe('auto')
    expect(metrics.content).toBeGreaterThan(metrics.height)
    const projectHeadingY = (await page.locator('#app-home-projects').boundingBox())!.y
    const heroY = (await page.locator('.app-home-hero').boundingBox())!.y
    const recentY = (await page.locator('#app-home-sessions').boundingBox())!.y
    await page.screenshot({ animations: 'disabled', path: info.outputPath('home-many-projects-top.png') })
    await projects.hover()
    await page.mouse.wheel(0, 700)
    await expect.poll(() => projects.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
    expect((await page.locator('.app-home-hero').boundingBox())!.y).toBe(heroY)
    expect((await page.locator('#app-home-sessions').boundingBox())!.y).toBe(recentY)
    expect((await page.locator('#app-home-projects').boundingBox())!.y).toBe(projectHeadingY)
    expect(await page.locator('.app-home').evaluate(el => el.scrollTop)).toBe(0)
    await projects.evaluate(el => { el.scrollTop = el.scrollHeight })
    const end = await projects.locator('article').last().boundingBox()
    const bounds = (await projects.boundingBox())!
    expect(end!.y + end!.height).toBeLessThanOrEqual(bounds.y + bounds.height + 1)
    await page.screenshot({ animations: 'disabled', path: info.outputPath('home-many-projects-scrolled.png') })
    const conversations = page.locator('section[aria-labelledby="app-home-sessions"]')
    await expect(conversations.locator('.app-home-session')).toHaveCount(14)
    const leftScrollTop = await projects.evaluate(el => el.scrollTop)
    await conversations.hover()
    await page.mouse.wheel(0, 700)
    await expect.poll(() => conversations.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
    expect(await projects.evaluate(el => el.scrollTop)).toBe(leftScrollTop)
    expect((await page.locator('#app-home-sessions').boundingBox())!.y).toBe(recentY)
    expect((await page.locator('.app-home-hero').boundingBox())!.y).toBe(heroY)
    expect(await page.locator('.app-home').evaluate(el => el.scrollTop)).toBe(0)
    const lastConversation = conversations.locator('.app-home-session').last()
    await lastConversation.scrollIntoViewIfNeeded()
    await expect(lastConversation).toBeInViewport()
    await page.screenshot({ animations: 'disabled', path: info.outputPath('home-many-conversations-scrolled.png') })
    await page.setViewportSize({ width: 390, height: 760 })
    expect(await projects.evaluate(el => getComputedStyle(el).overflowY)).toBe('visible')
    expect(await page.locator('.app-home').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await projects.locator('article').last().scrollIntoViewIfNeeded()
    await expect(projects.locator('article').last()).toBeInViewport()
    await page.locator('#app-home-sessions').scrollIntoViewIfNeeded()
    await expect(page.locator('#app-home-sessions')).toBeInViewport()
    expect(await conversations.evaluate(el => getComputedStyle(el).overflowY)).toBe('visible')
    await lastConversation.scrollIntoViewIfNeeded()
    await expect(lastConversation).toBeInViewport()
    await page.setViewportSize({ width: 1440, height: 500 })
    expect(await projects.evaluate(el => getComputedStyle(el).overflowY)).toBe('visible')
    await projects.locator('article').last().scrollIntoViewIfNeeded()
    await expect(projects.locator('article').last()).toBeInViewport()
    await lastConversation.scrollIntoViewIfNeeded()
    await expect(lastConversation).toBeInViewport()
    const title = await lastConversation.locator('strong').innerText()
    await lastConversation.click()
    await expect(page.locator('.conv-title')).toHaveText(title)
    await expect(page.locator('.composer textarea')).toBeVisible()
  })

  test('launches at home, preserves chat drafts and returns from the four-step guide', async ({ dawn }, info) => {
    const { page } = dawn
    await expect(page.getByRole('heading', { name: 'DAWN Science', exact: true })).toBeVisible()
    await page.locator('.app-home').getByRole('button', { name: '新建对话', exact: true }).click()
    const field = page.locator('.composer textarea')
    await field.fill('只测试首页入口')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByText(CANNED_REPLY, { exact: false }).last()).toBeVisible()
    await field.fill('保留这份尚未发送的草稿')
    await page.getByRole('button', { name: '首页', exact: true }).click()
    const recent = page.locator('.app-home').getByRole('button', { name: /继续上次会话/ })
    await expect(recent).toContainText('只测试首页入口')
    await page.screenshot({ animations: 'disabled', path: info.outputPath('homepage-light.png') })
    await recent.click()
    await expect(field).toHaveValue('保留这份尚未发送的草稿')
    await page.locator('.app-statusbar').getByRole('button', { name: '导航栏', exact: true }).click()
    const wizard = page.locator('.setup-wizard')
    await expect(wizard.getByRole('heading', { name: '欢迎使用 DAWN Science', exact: true })).toBeVisible()
    await wizard.getByRole('button', { name: '先跳过', exact: true }).click()
    await expect(field).toHaveValue('保留这份尚未发送的草稿')
    await page.getByRole('button', { name: '首页', exact: true }).click()
    await page.locator('.app-home-status').getByRole('button', { name: '导航栏', exact: true }).click()
    await wizard.getByRole('button', { name: '先跳过', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'DAWN Science', exact: true })).toBeVisible()
    await page.setViewportSize({ width: 700, height: 700 })
    expect(await page.locator('.app-home').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.evaluate(() => document.documentElement.classList.add('dawn-dark'))
    await page.screenshot({ animations: 'disabled', path: info.outputPath('homepage-dark-narrow.png') })
  })

  test('opens a recent conversation from a different project', async ({ dawn }) => {
    const other = join(dawn.dir, 'another-project'); mkdirSync(other)
    await dawn.page.evaluate(async workspace => {
      const providers = (await window.dawn!.invoke('getProviders', {})).data as { agents: { agentId: string }[] }
      const created = await window.dawn!.invoke('createTask', { agentId: providers.agents[0]!.agentId, workspace })
      if (!created.ok) throw new Error(JSON.stringify(created.error))
      const task = created.data as { sessionId: string }
      await window.dawn!.invoke('renameSession', { sessionId: task.sessionId, title: '另一个项目的研究' })
    }, other)
    await dawn.page.reload()
    await dawn.page.locator('.app-home').getByRole('button', { name: /另一个项目的研究/ }).click()
    await expect(dawn.page.locator('.composer textarea')).toBeVisible()
    await dawn.page.locator('.composer textarea').fill('项目归属测试')
    await dawn.page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(dawn.page.getByText(CANNED_REPLY, { exact: false }).last()).toBeVisible()
    const tasks = await dawn.page.evaluate(async () => (await window.dawn!.invoke('listTasks', {})).data) as { workspace?: string; title?: string }[]
    expect(tasks.some(task => task.workspace === other && task.title === '另一个项目的研究')).toBe(true)
  })

  test('a project card starts the first conversation in that directory, and new chat resets it', async ({ dawn }) => {
    const { page } = dawn
    await page.locator('.app-home-project').first().click()
    await page.locator('.composer textarea').fill('这个项目的第一句')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByText(CANNED_REPLY, { exact: false }).last()).toBeVisible()
    const tasks = await page.evaluate(async () => (await window.dawn!.invoke('listTasks', {})).data) as { workspace?: string; title?: string }[]
    expect(tasks.some(task => task.workspace === dawn.workspace && task.title === '这个项目的第一句')).toBe(true)
    await page.getByRole('button', { name: '首页', exact: true }).click()
    await page.locator('.app-home').getByRole('button', { name: '新建对话', exact: true }).click()
    await page.locator('.composer textarea').fill('不关联项目的新对话')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByText(CANNED_REPLY, { exact: false }).last()).toBeVisible()
    const after = await page.evaluate(async () => (await window.dawn!.invoke('listTasks', {})).data) as { workspace?: string; title?: string }[]
    expect(after.find(task => task.title === '不关联项目的新对话')?.workspace).toBeUndefined()
  })
})

test.describe('home directory chooser', () => {
  test.use({ dawnOptions: { showHome: true, pickDirectory: '/tmp' } })
  test('opens the native directory choice and uses it for the first message', async ({ dawn }) => {
    const { page } = dawn
    await page.locator('.app-home').getByRole('button', { name: '打开项目', exact: true }).click()
    await page.locator('.composer textarea').fill('使用刚选择的项目目录')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByText(CANNED_REPLY, { exact: false }).last()).toBeVisible()
    const tasks = await page.evaluate(async () => (await window.dawn!.invoke('listTasks', {})).data) as { workspace?: string; title?: string }[]
    expect(tasks.find(task => task.title === '使用刚选择的项目目录')?.workspace).toMatch(/\/(?:private\/)?tmp$/)
  })
})

test.describe('first-run home', () => {
  test.use({ dawnOptions: { showSetup: true, showHome: true } })
  test('four steps finish at home before opening the workbench', async ({ dawn }) => {
    const { page } = dawn, wizard = page.locator('.setup-wizard')
    await expect(wizard.getByRole('heading', { name: '欢迎使用 DAWN Science', exact: true })).toBeVisible()
    await wizard.getByRole('button', { name: '下一页', exact: true }).click()
    await wizard.getByRole('button', { name: '下一页', exact: true }).click()
    await wizard.getByRole('button', { name: '稍后配置', exact: true }).click()
    await wizard.getByRole('button', { name: /开始使用|跳过，进入首页/ }).click()
    await expect(wizard).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'DAWN Science', exact: true })).toBeVisible()
    await page.locator('.app-home').getByRole('button', { name: '新建对话', exact: true }).click()
    await expect(page.locator('.composer textarea')).toBeVisible()
  })
})


test.describe('home remote workspace entry', () => {
  test.use({ dawnOptions: { showHome: true, fakeSsh: true } })
  test('shows a saved remote directory and restores that remote session', async ({ dawn }, info) => {
    const { page } = dawn
    const remote = await page.evaluate(async () => {
      const call = async (op: string, req: unknown) => {
        const result = await window.dawn!.invoke(op, req)
        if (!result.ok) throw new Error(JSON.stringify(result.error))
        return result.data as any
      }
      const providers = await call('getProviders', {})
      const connection = await call('saveConnection', { label: '科研服务器', host: 'fake.example', username: 'dawn', secret: 'dawn' })
      const session = await call('createRemoteSession', { connectionId: connection.id, agentId: providers.agents[0].agentId })
      await call('renameSession', { sessionId: session.sessionId, title: '远程研究进度' })
      return session
    })
    await page.reload()
    const workspaces = page.getByRole('group', { name: '远程工作区', exact: true })
    await expect(workspaces).toContainText(`dawn@fake.example:${remote.remote.cwd}`)
    await expect(workspaces.locator('strong')).toHaveText('dawn')
    await expect(workspaces).toContainText(remote.remote.cwd)
    await page.locator('.app-home-project-card').first().getByRole('button', { name: /^收藏项目：/ }).click()
    await expect(page.getByRole('group', { name: '已收藏', exact: true })).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: info.outputPath('home-remote-light.png') })
    await page.evaluate(() => document.documentElement.classList.add('dawn-dark'))
    await page.screenshot({ animations: 'disabled', path: info.outputPath('home-remote-dark.png') })
    await workspaces.getByRole('button').click()
    await expect(page.locator('.composer textarea')).toBeVisible()
    await expect(page.locator('.app-home')).toHaveCount(0)
    // The visible conversation heading confirms the existing remote session was restored.
    await expect(page.locator('.conv-title')).toContainText('远程研究进度')
  })
})
