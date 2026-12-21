import type { Page, Locator, TestInfo } from "@playwright/test"
import type { ResponseOf, SessionSummary } from "../src/protocol/index.js"
import { test, expect } from "./fixtures.js"
import { SIDEBAR_WIDTH_KEY, SIDEBAR_MIN } from "../src/ui/state/sidebar.js"
import { RIGHT_DOCK_WIDTH_KEY, RIGHT_DOCK_MIN } from "../src/ui/state/right-dock.js"
import { ACCENT_STORAGE_KEY } from "../src/ui/state/accent.js"

test.use({ dawnOptions: { fakeSsh: true } })

async function call(page: Page, operation: string, input: unknown = {}) {
  return page.evaluate(async ({ operation, input }) => {
    const result = await window.dawn!.invoke(operation, input)
    if (!result.ok) throw new Error(result.error?.message)
    return result.data
  }, { operation, input })
}
const button = (root: Page | Locator, name: string) => root.getByRole("button", { name, exact: true })
const item = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true })
const sessions = (page: Page) => call(page, "listTemporarySessions") as Promise<SessionSummary[]>
const home = "/home/dawn"
async function add(page: Page, label: string) {
  const { id } = await call(page, "saveConnection", { label, host: label.toLowerCase() + ".example", username: "dawn", secret: "dawn" }) as ResponseOf<"saveConnection">
  await call(page, "connectRemote", { id })
  return id
}
async function folder(page: Page, connectionId: string, name: string, titles: string[], existing = false) {
  if (name && !existing) await call(page, "createBrowserDirectory", { connectionId, path: home, name })
  const providers = await call(page, "getProviders") as ResponseOf<"getProviders">
  const agentId = providers.agents.find(agent => agent.kind === "native")!.agentId
  for (const title of titles) {
    const { sessionId } = await call(page, "createTask", {
      connectionId, agentId, ...(name ? { remoteProjectPath: home + "/" + name } : {}),
    }) as ResponseOf<"createTask">
    await call(page, "renameSession", { sessionId, title })
  }
}
async function shot(page: Page, info: TestInfo, name: string, root: Locator) {
  await page.mouse.move(850, 30)
  await root.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled", caret: "hide" })
}

async function configureInterpreter(page: Page, language: "R" | "Python", server: string) {
  await page.locator(".app-statusbar").getByRole("button", { name: new RegExp("^" + language + "：") }).click()
  const status = page.getByRole("dialog", { name: language + " 解释器状态" })
  await expect(status).toContainText(server, { timeout: 3000 })
  await button(status, "配置解释器").click()
  await expect(page.getByRole("dialog", { name: "编辑服务器" })).toHaveCount(0, { timeout: 3000 })
  const panel = page.locator(".settings-column")
  await expect(panel).toContainText(server)
  await expect(panel.locator(".local-tools, .kernel-ref")).toHaveCount(0)
  return panel
}

test("离线重连发现目录丢失时不新建会话，重新定位从服务器家目录开始", async ({ dawn }) => {
  const { page } = dawn
  const connectionId = await add(page, "Compute-01")
  await folder(page, connectionId, "数据", ["历史对话"], true)
  const [original] = await sessions(page)
  // The fake SSH filesystem infers its seeded directories from their files.
  await call(page, "createBrowserDirectory", { connectionId, path: home, name: "新目录" })
  for (const file of ["样本.csv", "大文件.bin"]) await call(page, "manageBrowserEntry", {
    connectionId, remoteRoot: home,
    command: { action: "move", source: home + "/数据/" + file, directory: home + "/新目录" },
  })
  await call(page, "disconnectRemote", { id: connectionId })
  await page.reload()
  const project = page.locator(".server-project")
  await expect(project).toContainText("服务器离线")
  const create = project.locator(".project-new")
  await create.click()
  await expect(project).toContainText("目录丢失")
  await expect(create).toBeDisabled()
  expect(await sessions(page)).toHaveLength(1)
  await button(project, "项目操作：数据").click()
  await item(page, "重新定位").click()
  const picker = page.locator(".remote-project-dialog")
  await expect(picker.getByLabel("服务器目录路径")).toHaveValue(home, { timeout: 5000 })
  await picker.getByText("新目录", { exact: true }).click()
  await button(picker, "重新定位").click()
  await expect(picker).toHaveCount(0)
  await expect(create).toBeEnabled()
  expect(await sessions(page)).toMatchObject([{
    sessionId: original!.sessionId, remote: { connectionId, projectPath: home + "/新目录" },
  }])
})

test("新建服务器项目还没发消息时，状态栏就能配置该服务器的 Python", async ({ dawn }) => {
  const { page } = dawn
  const id = await add(page, "Compute-01")
  await page.reload()
  await button(page, "管理服务器：Compute-01").click()
  await item(page, "新建项目").click()
  const create = page.getByRole("dialog", { name: "新建项目", exact: true })
  await create.getByLabel("项目名称", { exact: true }).fill("站点调查")
  await button(create, "创建项目").click()
  await expect(page.locator(".empty-conv .composer-environment")).toContainText("Compute-01")
  const panel = await configureInterpreter(page, "Python", "Compute-01")
  const python = panel.getByRole("group", { name: "Python 解释器", exact: true })
  await python.getByRole("textbox").fill("/srv/venv/bin/python")
  await button(python, "保存").click()
  await expect(button(python, "保存")).toBeDisabled()
  expect(await call(page, "listConnections")).toMatchObject([{ id, interpreters: { python: "/srv/venv/bin/python" } }])
  expect(await call(page, "getInterpreters")).toEqual({})
  expect(await sessions(page)).toHaveLength(0)
  await button(panel, "关闭面板").click()
  const welcome = page.locator(".empty-conv")
  await welcome.locator("textarea").first().fill("检查工作目录")
  await button(welcome, "发送").click()
  await expect(page.locator(".conv-remote-host")).toHaveText("Compute-01")
  await configureInterpreter(page, "Python", "Compute-01")
  await button(panel, "展开").click()
  const full = page.locator(".settings-page").getByRole("group", { name: "Python 解释器", exact: true })
  await expect(full.getByRole("textbox")).toHaveValue("/srv/venv/bin/python")
  await full.getByRole("textbox").fill("")
  await button(full, "保存").click()
  await expect(full).toContainText("还没配置")
  const [server] = await call(page, "listConnections") as ResponseOf<"listConnections">
  expect(server?.id).toBe(id)
  expect(server?.interpreters?.python).toBeUndefined()
})

test("远端会话从 R 状态进入内核设置，保存和切换服务器时路径及草稿隔离", async ({ dawn }, info) => {
  const { page } = dawn
  const second = "environmentalmodelinglaboratory.compute.example"
  const a = await add(page, "Compute-01"), b = await add(page, second)
  await folder(page, a, "", ["实验一"])
  await folder(page, b, "", ["实验二"])
  await call(page, "setRemoteInterpreter", { connectionId: a, language: "R", path: "/pub/R/bin/R" })
  await page.evaluate(([key, width]) => localStorage.setItem(key, width), [RIGHT_DOCK_WIDTH_KEY, String(RIGHT_DOCK_MIN)] as const)
  await page.reload()
  const open = (title: string) => page.locator(".server-navigation .sess-item").filter({ hasText: title }).locator(".row").click()
  await open("实验一")
  await expect(page.locator(".conv-remote")).toBeVisible()
  const panel = await configureInterpreter(page, "R", "Compute-01")
  const r = panel.getByRole("group", { name: "R 解释器", exact: true })
  await expect(r.getByRole("textbox")).toHaveValue("/pub/R/bin/R")
  await shot(page, info, "remote-interpreters", panel)
  await button(panel, "检测 R 解释器").click()
  await expect(panel.getByRole("radiogroup", { name: "Python 解释器候选" })).toContainText("/usr/bin/python3")
  await r.getByRole("textbox").fill("/opt/R/bin/R")
  await button(r, "保存").click()
  await expect(button(r, "保存")).toBeDisabled()
  await r.getByRole("textbox").fill("/unsaved/R")
  await open("实验二")
  await expect(page.locator(".conv-remote-host")).toHaveText(second)
  await configureInterpreter(page, "Python", second)
  await expect(r.getByRole("textbox")).toHaveValue("")
  await expect(panel.getByRole("radiogroup")).toHaveCount(0)
  expect(await panel.locator(".set-section-title").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await shot(page, info, "remote-long-name", panel)
  await open("实验一")
  await expect(page.locator(".conv-remote-host")).toHaveText("Compute-01")
  await configureInterpreter(page, "R", "Compute-01")
  await expect(r.getByRole("textbox")).toHaveValue("/opt/R/bin/R")
  expect(await call(page, "getInterpreters")).toEqual({})
  await button(page, "新建任务").click()
  await button(page, "开始对话").click()
  await expect(page.locator(".empty-conv textarea").first()).toBeVisible()
  await page.locator(".app-statusbar").getByRole("button", { name: /^R：/ }).click()
  const local = page.getByRole("dialog", { name: "R 解释器状态" })
  await expect(local).toContainText("本机")
  await button(local, "配置解释器").click()
  await expect(r.getByRole("textbox")).toHaveValue("")
  await expect(panel.locator(".local-tools")).toBeVisible()
})

for (const theme of ["light", "dark"]) {
  test(`服务器和项目文件夹随断开与重连一起变色，其他服务器保持原色（${theme}）`, async ({ dawn }, info) => {
    const { page } = dawn
    const first = await add(page, "Compute-01"), second = await add(page, "Compute-02")
    await folder(page, first, "样地调查", ["核对数据"])
    await folder(page, first, "气象分析", ["统计月降水量"])
    await folder(page, second, "样地调查", ["绘制分布图"], true)
    await page.evaluate(({ key, theme }) => {
      localStorage.setItem(key, "366")
      localStorage.setItem("dawn.global.theme", theme)
    }, { key: SIDEBAR_WIDTH_KEY, theme })
    await page.reload()
    await expect(page.locator("html")).toHaveClass(new RegExp("dawn-" + theme))
    const nav = page.locator(".server-navigation")
    const a = nav.locator('[data-connection-id="' + first + '"]')
    const b = nav.locator('[data-connection-id="' + second + '"]')
    for (const server of [a, b]) {
      const head = server.locator('[data-project-path="/home/dawn/样地调查"] .proj-head > .row')
      if (await head.getAttribute("aria-expanded") !== "true") await head.click()
    }
    const palette = await nav.evaluate(el => {
      const probe = document.createElement("span")
      el.appendChild(probe)
      const color = (token: string) => {
        probe.style.color = "var(--dawn-" + token + ")"
        return getComputedStyle(probe).color
      }
      const colors = { accent: color("accent"), muted: color("text-2"), icon: color("text-3"), active: color("row-active") }
      probe.remove()
      return colors
    })
    const colors = (server: Locator) => server.evaluate(el => {
      const read = (selector: string) => Array.from(el.querySelectorAll(selector), node => getComputedStyle(node).color)
      return {
        icons: read(".side-subhead > svg:not(.twisty), .proj-head .row-icon"),
        names: read(".remote-label, .proj-head .sess-title"),
        selected: getComputedStyle(el.querySelector(".proj-head:has(.row.active)")!).backgroundColor,
      }
    })
    await page.mouse.move(850, 30)
    const online = await colors(a), other = await colors(b)
    expect(online.icons).toEqual(Array(3).fill(palette.accent))
    await call(page, "disconnectRemote", { id: first })
    await expect(a).toHaveAttribute("data-state", "idle")
    const offline = {
      icons: Array(3).fill(palette.icon), names: Array(3).fill(palette.muted), selected: palette.active,
    }
    expect(await colors(a)).toEqual(offline)
    await a.locator(".proj-head > .row.active").first().hover()
    expect(await colors(a)).toEqual(offline)
    expect(await colors(b)).toEqual(other)
    await shot(page, info, "disconnected", nav)
    await call(page, "connectRemote", { id: first })
    await expect(a).toHaveAttribute("data-state", "ready")
    expect(await colors(a)).toEqual(online)
    expect(new Set(online.names).size).toBe(1)
    expect(online.names).not.toContain(palette.muted)
    expect(await colors(b)).toEqual(other)
    await shot(page, info, "reconnected", nav)

    // 灰色主题下，同一服务器及其文件夹仍应能靠颜色区分在线与离线。
    await page.evaluate(key => localStorage.setItem(key, "#5d5d5d"), ACCENT_STORAGE_KEY)
    await page.reload()
    await expect(a).toHaveAttribute("data-state", "ready")
    const connected = await a.locator(".server-dot.ready").evaluate(el => getComputedStyle(el).backgroundColor)
    expect((await colors(a)).icons).toEqual(Array(3).fill(connected))
    await call(page, "disconnectRemote", { id: first })
    await expect(a).toHaveAttribute("data-state", "idle")
    expect(await colors(a)).toEqual(offline)
    await shot(page, info, "gray-accent", nav)
  })
}

test("不同服务器的同名项目独立，目录、普通会话、菜单与离线历史均可用", async ({ dawn }, info) => {
  const { page, app } = dawn
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1330, 1010))
  const first = await add(page, "Compute-01"), second = await add(page, "Heitudi")
  await folder(page, first, "样地调查", ["样点数据核对", "绘制分布图"])
  await folder(page, first, "气象数据", ["月降水统计"])
  await folder(page, first, "", ["检查服务器磁盘空间"])
  // The test SSH adapter shares a filesystem across independently saved connections.
  await folder(page, second, "样地调查", ["数据下载进度"], true)
  await folder(page, second, "土壤分析", ["整理监测记录"])
  await call(page, "disconnectRemote", { id: second })
  await page.evaluate(key => localStorage.setItem(key, "366"), SIDEBAR_WIDTH_KEY)
  await page.reload()
  const nav = page.locator(".server-navigation")
  const a = nav.locator('[data-connection-id="' + first + '"]')
  const b = nav.locator('[data-connection-id="' + second + '"]')
  const group = (parent: Locator) => parent.locator('[data-project-path="/home/dawn/样地调查"]')
  await expect(a.locator(".server-project")).toHaveCount(2)
  await expect(b.locator(".server-project")).toHaveCount(2)
  await expect(b).not.toHaveAttribute("data-state", "ready")
  for (const server of [a, b]) {
    const head = group(server).locator(".proj-head > .row")
    if (await head.getAttribute("aria-expanded") !== "true") await head.click()
  }
  await expect(group(a).locator(".sess-item")).toHaveCount(2)
  await expect(group(b).locator(".sess-item")).toHaveCount(1)
  await expect(group(a)).not.toContainText("数据下载进度")
  await expect(a.locator(":scope > .server-session-list .sess-item")).toHaveCount(1)
  await expect(a.locator(":scope > .server-session-list")).toContainText("检查服务器磁盘空间")
  await shot(page, info, "server-folders", nav)
  await group(b).locator(".proj-head > .row").click()
  await page.reload()
  await expect(group(b).locator(".proj-head > .row")).toHaveAttribute("aria-expanded", "false")
  await expect(group(a).locator(".sess-item")).toHaveCount(2)
  await button(nav, "多选服务器").click()
  await group(a).getByRole("checkbox", { name: "选择项目：样地调查" }).check()
  await expect(nav.locator(".side-bulk-count")).toContainText("2")
  await expect(b.locator("input:checked")).toHaveCount(0)
  await button(nav, "结束多选服务器").click()

  const more = button(group(a), "项目操作：样地调查")
  await more.click()
  await expect(item(page, "项目文件夹")).toBeVisible()
  await page.screenshot({ path: info.outputPath("project-menu.png"), clip: { x: 0, y: (await nav.boundingBox())!.y, width: 346, height: 335 }, animations: "disabled" })
  await item(page, "项目信息").click()
  const card = page.getByRole("dialog", { name: "项目信息：样地调查" })
  await expect(card).toContainText(home + "/样地调查")
  await expect(card).toContainText("2 段对话")
  await expect(card).not.toContainText("数据下载进度")
  await page.keyboard.press("Escape")
  await more.click()
  await item(page, "项目文件夹").click()
  const layout = page.getByRole("dialog", { name: "项目文件夹", exact: true })
  await expect(layout).toContainText("Compute-01 · /home/dawn/样地调查")
  await button(layout, "取消").click()
  await button(group(a), "在「样地调查」里开一段新对话").click()
  await expect(page.locator(".conv-remote-cwd")).toHaveText("~/样地调查")
  await expect(group(a).locator(".sess-item")).toHaveCount(3)
  await expect.poll(async () => (await sessions(page)).filter(s => s.remote?.connectionId === first && s.remote.projectPath === home + "/样地调查").length).toBe(3)
  await more.click()
  await item(page, "项目设置：样地调查").click()
  const edit = page.getByRole("dialog", { name: "项目设置" })
  await edit.getByLabel("项目名称", { exact: true }).fill("样地调查二期")
  await edit.getByLabel("项目说明（可选）", { exact: true }).fill("春季样地复测与制图")
  await button(edit, "保存设置").click()
  await expect(group(a)).toContainText("样地调查二期")
  await expect(group(b)).not.toContainText("样地调查二期")
  await expect(page.locator(".conv-remote-cwd")).toHaveText("~/样地调查")
  await button(group(a), "项目操作：样地调查二期").click()
  await item(page, "项目信息").click()
  await expect(page.getByRole("dialog", { name: "项目信息：样地调查二期" })).toContainText("春季样地复测与制图")
  await page.keyboard.press("Escape")
  await button(group(a), "项目操作：样地调查二期").click()
  await item(page, "删除项目：样地调查二期").click()
  const confirm = page.getByRole("dialog").filter({ hasText: "服务器上的文件夹和文件不会被删除" })
  await button(confirm, "移除项目").click()
  await expect(group(a)).toHaveCount(0)
  await expect(a.locator(":scope > .server-session-list .sess-item")).toHaveCount(4)
  await expect(group(b)).toHaveCount(1)
  const dir = await call(page, "browseDirectory", { connectionId: first, initialPath: home + "/样地调查" })
  expect(dir).toMatchObject({ path: home + "/样地调查" })
})

test("窄栏离线归类和取消归类，不挪动会话的工作目录，保留空项目", async ({ dawn }, info) => {
  const { page } = dawn
  const id = await add(page, "Heitudi")
  await folder(page, id, "气象数据", ["气象站汇总"])
  await folder(page, id, "", ["核对历史数据"])
  await call(page, "disconnectRemote", { id })
  await page.evaluate(({ key, width }) => localStorage.setItem(key, String(width)), { key: SIDEBAR_WIDTH_KEY, width: SIDEBAR_MIN })
  await page.reload()
  const server = page.locator(".remote-row").filter({ hasText: "Heitudi" })
  const project = server.locator(".server-project")
  await expect(project).toHaveCount(1)
  const open = async (title: string) => {
    await server.locator(".sess-item").filter({ hasText: title }).click({ button: "right" })
    await item(page, "归入项目文件夹…").click()
    return page.getByRole("dialog", { name: "归入项目文件夹", exact: true })
  }
  const dialog = await open("核对历史数据")
  await dialog.getByRole("combobox").selectOption(home + "/气象数据")
  await shot(page, info, "move-session", dialog)
  await button(dialog, "确认归类").click()
  await expect(dialog).toHaveCount(0)
  const head = project.locator(".proj-head > .row")
  if (await head.getAttribute("aria-expanded") !== "true") await head.click()
  await expect(project.locator(".sess-item")).toHaveCount(2)
  await expect(server).not.toHaveAttribute("data-state", "ready")
  const moved = (await sessions(page)).find(s => s.title === "核对历史数据")
  expect(moved?.remote).toMatchObject({ connectionId: id, cwd: home, projectPath: home + "/气象数据" })
  await shot(page, info, "narrow", page.locator(".server-navigation"))
  for (const title of ["核对历史数据", "气象站汇总"]) {
    const move = await open(title)
    await move.getByRole("combobox").selectOption({ value: "" })
    await button(move, "确认归类").click()
    await expect(move).toHaveCount(0)
  }
  await page.reload()
  await expect(project).toHaveCount(1)
  await expect(project.locator(".sess-item")).toHaveCount(0)
  await expect(server.locator(":scope > .server-session-list .sess-item")).toHaveCount(2)
  // The old folder remains available without a conversation. Pick a new folder
  // explicitly for the other session, even when its cwd is still the home folder.
  const refile = await open("核对历史数据")
  await button(refile, "选择文件夹").click()
  const picker = page.getByRole("dialog", { name: "选择项目文件夹", exact: true })
  await button(picker, "数据").click()
  await button(picker, "选择此文件夹").click()
  await button(refile, "确认归类").click()
  await expect(refile).toHaveCount(0)
  await expect(project).toHaveCount(2)
  expect((await sessions(page)).find(s => s.title === "核对历史数据")?.remote)
    .toMatchObject({ connectionId: id, cwd: home, projectPath: home + "/数据" })
})

test("从服务器菜单新建项目，断线后从文件夹重连并在原目录继续", async ({ dawn }, info) => {
  const { page } = dawn
  await add(page, "Compute-01")
  const id = await add(page, "Heitudi")
  await page.reload()
  const server = page.locator('[data-connection-id="' + id + '"]')
  await button(server, "管理服务器：Heitudi").click()
  await item(page, "新建项目").click()
  const create = page.getByRole("dialog", { name: "新建项目", exact: true })
  await expect(button(create, "服务器项目")).toHaveAttribute("aria-pressed", "true")
  await expect(create.getByLabel("服务器", { exact: true })).toHaveValue(id)
  await create.getByLabel("项目名称", { exact: true }).fill("站点监测")
  await create.getByLabel("项目说明（可选）", { exact: true }).fill("月度数据质控和年报")
  await shot(page, info, "new-project", create)
  await button(create, "创建项目").click()
  const project = server.locator('[data-project-path="/home/dawn/站点监测"]')
  await expect(create).toHaveCount(0)
  await expect(project).toBeVisible()
  await expect(project.locator(".sess-item")).toHaveCount(0)
  expect(await sessions(page)).toHaveLength(0)
  const welcome = page.locator(".empty-conv")
  await expect(welcome.locator(".composer-environment")).toContainText("Heitudi")
  await welcome.locator("textarea").first().fill("检查工作目录")
  await button(welcome,"发送").click()
  await expect(project.locator(".sess-item")).toHaveCount(1)
  await expect(page.locator(".conv-remote-cwd")).toHaveText("~/站点监测")
  await button(project, "项目操作：站点监测").click()
  await item(page, "项目信息").click()
  const card = page.getByRole("dialog", { name: "项目信息：站点监测" })
  await expect(card).toContainText("月度数据质控和年报")
  await shot(page, info, "project-info", card)
  await page.keyboard.press("Escape")
  await call(page, "disconnectRemote", { id })
  await expect(server).not.toHaveAttribute("data-state", "ready")
  await button(project, "项目操作：站点监测").click()
  await item(page, "项目文件夹").click()
  const layout = page.getByRole("dialog", { name: "项目文件夹", exact: true })
  await expect(layout).toContainText("Heitudi · /home/dawn/站点监测")
  await expect(server).toHaveAttribute("data-state", "ready")
  await button(layout, "确认添加").click()
  await expect(layout).toContainText("已补齐分析目录，原文件保持不变。")
  await button(layout, "知道了").click()
  expect(await call(page, "previewScienceLayout", { connectionId: id, path: home + "/站点监测" }))
    .toMatchObject({ root: home + "/站点监测", missing: [], conflicts: [], instructions: "ready" })
  await call(page, "disconnectRemote", { id })
  await expect(server).not.toHaveAttribute("data-state", "ready")
  await button(project, "在「站点监测」里开一段新对话").click()
  await expect(project.locator(".sess-item")).toHaveCount(2)
  await expect(server).toHaveAttribute("data-state", "ready")
  expect((await sessions(page)).map(s => [s.remote?.connectionId, s.remote?.projectPath, s.remote?.cwd]))
    .toEqual(Array(2).fill([id, home + "/站点监测", home + "/站点监测"]))
})

test("侧边会话改归属时解除配对，页签切到对应项目且工作目录不变", async ({ dawn }, info) => {
  const { page } = dawn
  const id = await add(page, "Compute-01")
  await folder(page, id, "样地调查", ["样点数据核对", "绘制分布图"])
  await folder(page, id, "气象数据", ["月降水统计"])
  await folder(page, id, "", ["检查磁盘空间"])
  await page.reload()
  const server = page.locator('[data-connection-id="' + id + '"]')
  const project = (name: string) => server.locator('[data-project-path="/home/dawn/' + name + '"]')
  const expand = async (name: string) => {
    const head = project(name).locator(".proj-head > .row")
    await expect(head).toBeVisible()
    if (await head.getAttribute("aria-expanded") !== "true") await head.click()
  }
  await expand("样地调查")
  const row = (name: string, title: string) => project(name).locator(".sess-item").filter({ hasText: title })
  await row("样地调查", "样点数据核对").locator(".row").click()
  const tabs = page.getByRole("tablist", { name: "同一处的会话" })
  await expect(tabs.getByRole("tab")).toHaveCount(2)
  const target = row("样地调查", "绘制分布图")
  await target.click({ button: "right" })
  await item(page, "放进坞里").click()
  await expect(page.locator(".side-chat-title")).toBeVisible()
  await expect(page.locator(".side-chat-title")).toHaveText("绘制分布图")
  await shot(page, info, "side-project-header", page.locator(".side-chat .conv-head"))
  await target.click({ button: "right" })
  await item(page, "归入项目文件夹…").click()
  const dialog = page.getByRole("dialog", { name: "归入项目文件夹", exact: true })
  await dialog.getByRole("combobox").selectOption(home + "/气象数据")
  await button(dialog, "确认归类").click()
  await expect(target).toHaveCount(0)
  await expect(page.locator(".side-chat-head")).toHaveCount(0)
  await expect(tabs.getByRole("tab")).toHaveCount(1)
  await expand("气象数据")
  await row("气象数据", "绘制分布图").locator(".row").click()
  await expect(tabs.getByRole("tab")).toHaveCount(2)
  await expect(tabs).toContainText("月降水统计")
  await expect(page.locator(".conv-remote-cwd")).toHaveText("~/样地调查")
  await button(tabs, "在这里再开一段").click()
  await expect(tabs.getByRole("tab")).toHaveCount(3)
  await expect(page.locator(".conv-remote-cwd")).toHaveText("~/气象数据")
})
