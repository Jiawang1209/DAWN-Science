import { observeElectronExit } from "./electron-exit-diagnostics.js"
import { startFakeScienceServer } from "../scripts/fake-science-server.mjs"
/**
 * e2e 的启动夹具。
 *
 * **每个用例一套全新的配置目录、数据库、工作区。** 测试之间不许有暗管道——
 * 那正是 3.3 里模块级 atom 咬过我们一次的地方（一个用例留下的
 * `activeProjectId` 让下一个用例的按钮一直禁用，表现为「点了没反应」）。
 *
 * **假推理服务器与 `npm run dev:mock` 是同一个模块。**
 * Hermes 在 `dev-mock.mjs` 的文件头明确写下这条理由：
 * 两套 mock 会各自漂移，那时「本地是好的」就不再意味着什么。
 */
import { test as base, expect, _electron, type ElectronApplication, type Page } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { DEFAULT_CONFIG_YAML } from "../src/config/loader.js"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
// @ts-expect-error shared isolated batch fixture
import {scienceBatchScenario} from '../scripts/mock-science-batch.mjs'
// @ts-expect-error shared isolated pipeline fixture
import {sciencePipelineScenario} from '../scripts/mock-science-pipeline.mjs'
// @ts-expect-error shared isolated PDF source fixture
import {pdfReadingScenario} from '../scripts/mock-pdf-reading.mjs'
// @ts-expect-error -- .mjs 脚本无类型声明；它同时服务于 npm run dev:mock
import { startMockInferenceServer, mockModelsJson, CANNED_REPLY } from "../scripts/mock-inference-server.mjs"
import { startFakeIlinkServer, type FakeIlinkServer } from "../scripts/fake-ilink-server.mjs"
import { startFakeFeishuServer, type FakeFeishuServer } from "../scripts/fake-feishu-server.mjs"
// @ts-expect-error -- .mjs 脚本无类型声明；它同时服务于 npm run dev:mock
import { startFakeReleaseFeed } from "../scripts/fake-release-feed.mjs"

// @ts-expect-error shared isolated fixture is JavaScript
import { startFakeOpenAlexServer } from "../scripts/fake-openalex-server.mjs"
// @ts-expect-error shared isolated fixture is JavaScript
import { startFakeCrossrefServer } from "../scripts/fake-crossref-server.mjs"

const ROOT = resolve(import.meta.dirname, "..")

export { CANNED_REPLY }

/**
 * 开一段**没有工作路径的对话**。
 *
 * **2026-08-12 又改了一次主语**（作者定案）：
 *
 * > *「我一旦直接开始对话，其实就算是一个普通的会话了……
 * > 我点击新建任务之后，依旧也是这个画面。」*
 *
 * 于是「新建任务」**不再建任何东西**，它只是把人送回初始画面；
 * **真正建出来的那一刻是第一次开口**。所以这里改成「回初始画面 → 说一句」。
 *
 * 名字**仍然没改**：几十条用例引它，而它做的事没变——
 * 开一段不设工作路径的对话。
 *
 * **首句可以指定**：这段对话的标题就取自它，而好几条用例正是盯着标题的
 * （侧栏那一行叫什么、置顶之后谁排在最前）。不给参数时用「开始」——
 * 那些用例不关心标题。
 */
export async function 开一段临时会话(page: Page, 首句?: string): Promise<void> {
  /**
   * **建出一段会话，但不产生任何对话。**
   *
   * ## 为什么不走界面那条路
   *
   * 新模型下「新建任务」不建任何东西——**开口那一刻才建**（作者定的）。
   * 于是夹具想「有一段会话」就只能替用例说一句话，而那一句会：
   *   - 在屏幕上多一轮问答；假模型的回复是**写死的同一句**，
   *     用例再说一句就有两条一模一样的，`getByText(CANNED_REPLY)` 撞 strict mode；
   *   - 占掉标题（侧栏那一行的名字取自第一句）；
   *   - 让所有数 `.turn` / `.thought` 的用例多算一轮。
   *
   * 我试过「默认发」和「默认不发」，各挂三十来条——**问题不在默认值，
   * 在于让夹具去说话本身**。
   *
   * ## 所以它直接调应用自己的 `createTask`
   *
   * 这不是后门：**那就是界面按下发送时调的同一个操作**。
   * 而「点新建任务 → 打字 → 发送 → 建出来并归类」那条真实路径，
   * 由 `task.spec.ts` 与 `sidebar-layout.spec.ts` 专门盯着——
   * **夹具是搭台子的，不是验路的**。
   *
   * @param 首句 给了就再说一句，让这段对话有个名字（侧栏那一行的标题取自它）。
   */
  const 建好了 = await page.evaluate(async () => {
    const w = window as unknown as {
      dawn: { invoke: (op: string, req: unknown) => Promise<{ ok: boolean; data?: unknown; error?: unknown }> }
    }
    const p = (await w.dawn.invoke("getProviders", {})) as { data?: { agents?: { agentId: string }[] } }
    const agentId = p.data?.agents?.[0]?.agentId
    if (!agentId) return false
    const created = await w.dawn.invoke("createTask", { agentId })
    if (!created.ok) throw new Error(`createTask failed: ${JSON.stringify(created.error)}`)
    return true
  })
  if (!建好了) throw new Error("夹具里一个 agent 都没有——`开一段临时会话` 建不出会话")

  // 界面还不知道有这条——重载走的是真实的启动装配
  await page.reload()
  await page.locator(".session-list .sess-item .row").first().click()
  await page.getByPlaceholder(/输入问题/).waitFor({ timeout: 30_000 })

  if (首句 === undefined) return
  const box = page.getByPlaceholder(/输入问题/)
  await box.fill(首句)
  await box.press("Enter")
  await page.locator(".turns").getByText(首句, { exact: true }).waitFor({ timeout: 30_000 })
}

/**
 * **在当前项目里**开一段会话（2026-08-11）。
 *
 * 侧栏顶上那颗「新建会话」建的是**临时会话**——它有自己的独立目录，
 * 不属于任何项目（作者：*「会话其实更倾向于……没有设置项目的临时会话」*）。
 * 所以凡是要验「账本 / 产出 / git 事实」的用例都得走这条路：
 * 那些东西都是**按项目**组织的。
 */
export async function 在项目里开会话(page: Page): Promise<void> {
  /**
   * **T3-a 起，「有工作路径」就是「在项目里」**（2026-08-12）。
   *
   * 侧栏不再有「新建项目」那颗按钮，项目那一栏是**从任务的路径长出来的**。
   * 所以这里造一个带路径的任务——路径取夹具自己的 workspace，
   * 于是账本、产出、git 事实都落在同一个地方，与改之前一模一样。
   *
   * 走的是应用自己那条 IPC（`window.dawn.invoke`），**不是另造一条后门**：
   * 后门验过的东西不等于真实那条路验过。
   */
  const ws = await page.evaluate(async () => {
    const w = window as unknown as {
      dawn: { invoke: (op: string, req: unknown) => Promise<{ data?: { workspace?: string } }> }
    }
    const r = (await w.dawn.invoke("listProjects", {})) as unknown as {
      data?: { workspace: string }[]
    }
    return r.data?.[0]?.workspace
  })
  if (!ws) throw new Error("夹具里一个项目都没有——`在项目里开会话` 没有路径可用")

  await page.evaluate(async (workspace) => {
    const w = window as unknown as {
      dawn: { invoke: (op: string, req: unknown) => Promise<unknown> }
    }
    const p = (await w.dawn.invoke("getProviders", {})) as unknown as {
      data?: { agents?: { agentId: string }[] }
    }
    const agentId = p.data?.agents?.[0]?.agentId
    await w.dawn.invoke("createTask", { agentId, workspace })
  }, ws)

  // 界面还没刷新到这条新任务上——重载最省事，且走的是真实的启动装配
  await page.reload()
  const 项目 = page.locator(".proj-list .proj-item").first()
  /**
   * **文件夹没开才去点**（2026-09-28）。侧栏的开 / 关此前重载即忘，这里就一律点一下「展开」；
   * 现在记得——同一条用例第二次进来时它已经开着，再点就是收起，下一步找不到会话（memory / session-tabs 两条当场红）。
   */
  await expect(项目.locator(".row").first()).toBeVisible()
  if ((await 项目.locator(".proj-session-list").count()) === 0) await 项目.locator(".row").first().click()
  await 项目.locator(".proj-session-list .sess-item .row").first().click()
}

/**
 * **等到「真的进对话了」**（2026-08-12）。
 *
 * 不能只等 `回车发送` 那个输入框：**空态现在也是一张输入卡**
 * （作者：*「不要上来就是用 Deepseek 开始，而是要直接是对话窗口」*），
 * 两处占位符一模一样。只等它的话，用例会把字打进空态那一张，
 * 随后界面切进对话，**那句话凭空消失**——症状是「发了没反应」。
 *
 * `.conv-title` 只有对话那一屏有，所以它是可判定的分界。
 */
export async function 等进了对话(page: Page): Promise<void> {
  await page.locator(".conv-title").waitFor({ timeout: 60_000 })
  // 首次回答后占位文案可能已换成追问建议，仍须等到主会话的输入框可见。
  await page.locator("main.main textarea.composer-field").waitFor({ timeout: 60_000 })
}

/**
 * 用指定的 agent 开一段对话（T4，2026-08-13）。
 *
 * **走 composer 上那颗 pill，不走命令面板。** 此前这些用例按 ⌘K 点
 * 「新建会话：claude」，而那一串命令（每个 agent 一条）在 T4 里收成了
 * 一条「新建任务」——`createSession` 操作本身也从协议 5.0 里摘掉了。
 *
 * **挑 agent 的家只有一个：开口之前那颗 pill。** 这也正是人真的会走的那条路，
 * 所以换过来之后这些用例的搭台比原来更实。
 *
 * @param agent pill 菜单里那一项的名字（agent 的显示名，认不出的 cli 也在列）
 */
export async function 用某个agent开一段(page: Page, agent: RegExp): Promise<void> {
  await page.locator(".app-shell").waitFor({ timeout: 60_000 })
  // **等它可用再点**：只等 shell 可见的话，那一刻 agent 清单还没加载完，
  // 菜单里没有这一项——症状是「偶尔飘红一条，每次不是同一条」
  await expect(page.getByRole("button", { name: "新建任务" })).toBeEnabled({ timeout: 60_000 })
  await 打开agent菜单(page)
  await page.getByRole("menuitem", { name: agent }).click()
}

/** 掀开 composer 右下那颗 pill 的菜单。**菜单本身是判据**，别用别的东西代 */
export async function 打开agent菜单(page: Page): Promise<void> {
  const pill = page.locator(".composer-card .agent-pill")
  await pill.waitFor({ timeout: 60_000 })
  await pill.locator("button").first().click()
  await page.getByRole("menu").waitFor({ timeout: 30_000 })
}

/**
 * 进右侧坞的「审阅」（2026-08-17，批 1）。
 *
 * 「产出」与「变更」两张卡**从「项目概览」搬去了右侧坞**——
 * 搬走时没有在原地留一份（两处显示同一件事，人就没法判断该信哪一个）。
 *
 * **抽成夹具而不是抄三份**：这条路已经有三个调用点，
 * 而坞的入口将来还会变（快捷键、菜单文案）。抄三份的话，
 * 改一次要改三处，而漏掉的那一处会红得像功能坏了。
 *
 * 顶栏那颗按钮**两态两个名字**（2026-08-20 作者定的）：
 * 关着叫「面板」，开着叫「面板：<谁>」——名字说的是此刻的事实。
 */
export async function 开坞(page: Page): Promise<void> {
  /**
   * 顶右角那颗只管开合（2026-08-18）；开没开看 `aria-expanded`。
   * **已经开着就别再点**——那会把它收起来。
   * 名字两态（2026-08-20）：`/^面板/` 两种都接得住。
   */
  const 颗 = page.getByRole("button", { name: /^面板/ })
  await 颗.waitFor({ timeout: 30_000 })
  if ((await 颗.getAttribute("aria-expanded")) !== "true") await 颗.click()
}

/** 标签保留短名，全部面板按完整名称查找。独立于渲染端的文案，防止同一处改错后两边一起通过。 */
export const 坞面板 = {
  文件: { id: "files", name: "文件" },
  笔记本: { id: "notebook", name: "笔记本" },
  路线: { id: "route", name: "分析路线" },
  分析结果: { id: "artifacts", name: "分析结果" },
  文献: { id: "literature", name: "文献精读" },
  对话: { id: "chat", name: "对话" },
  团队: { id: "team", name: "团队协作" },
  "子 agent": { id: "subagent", name: "子任务" },
  Bot: { id: "bot", name: "助手库" },
  概览: { id: "overview", name: "项目概览" },
  审阅: { id: "review", name: "文件变更" },
  网页: { id: "web", name: "网页" },
} as const

export async function 进坞(page: Page, 房客: keyof typeof 坞面板): Promise<void> {
  await 开坞(page)
  // 等展开动画及宽度观察完成，再选择可见标签或全部面板。
  await page.locator(".body").evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {})))
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })
  const dock = page.locator(".right-dock")
  const tab = dock.locator(".dock-tabs-row").getByRole("tab", { name: 房客, exact: true })
  if (await tab.count()) await tab.click()
  else {
    await dock.getByRole("button", { name: "全部面板", exact: true }).click()
    const menu = dock.getByRole("menu", { name: "全部面板", exact: true })
    await menu.getByRole("menuitem", { name: 坞面板[房客].name, exact: true }).click()
  }
}

export async function 进审阅(page: Page): Promise<void> {
  await 进坞(page, "审阅")
}

/**
 * 进设置的某一块（2026-08-12）。
 *
 * 设置改成了「左分类 / 右内容」（作者：*「看不出太大的层次」*），
 * 默认停在「外观」。**进来就找某个控件的用例都要先点到它那一块**——
 * 不点的话找不到，而那与「这个控件坏了」在报错上长得一模一样。
 *
 * **2026-09-16 起「设置」开的是右边那一栏**，而这二十几支用例验的都是整页里
 * 那些面板，所以这里开完栏立刻 `展开`，让它们一个字都不用改。
 * 要验窄栏本身的用例走 `e2e/settings-column.spec.ts`，不走这条。
 */
export async function 进设置(page: Page, 分类: string): Promise<void> {
  // 侧栏那颗「设置」是开关（再点一次回对话）——已经在设置里就别再点它，直接换分类（2026-08-23 扩展五屏并进设置后连着切的用例多了）
  if ((await page.locator(".settings-nav").count()) === 0) {
    if ((await page.locator(".settings-column").count()) === 0) {
      await page.getByRole("button", { name: "设置", exact: true }).click()
    }
    await page.getByRole("button", { name: "展开", exact: true }).click()
  }
  await page.locator(".settings-nav").getByRole("button", { name: 分类, exact: true }).click()
}

export interface DawnFixture {
  app: ElectronApplication
  page: Page
  /** 隔离目录。用例可以读数据库验证副作用 */
  dir: string
  dbPath: string
  workspace: string
  /** 假服务器收到的请求。用来证明测试**不是空转通过** */
  requests: unknown[]
  /** 填 key 时那一次验证（B9）——另记一本，不混进 `requests`（理由见 mock 里 `keyChecks` 的注释） */
  keyChecks: unknown[]
  /** 回答结束后异步生成的追问建议，单独统计，避免干扰下一轮的请求数。 */
  suggestionRequests: unknown[]
  /** 假微信（开了 `fakeIlink` 才有）：推进扫码、塞消息、读发出的、让 token 失效 */
  weixin?: FakeIlinkServer
  feishu?: FakeFeishuServer
  openalex?: { requests: {path: string; query: Record<string,string>}[] }
  science?: { requests: {path: string; query: Record<string,string>}[] }
  crossref?: { requests: {path: string; query: Record<string,string>}[] }
  /** 假发布源（开了 `fakeUpdate` 才有）：可以中途换一个版本号 */
  发布源?: { url: string; 设版本(v: string): void }
  /**
   * 关掉应用再打开（同一套目录）。返回新窗口。
   *
   * **会话续接只有这样才验得了**：在同一个进程里点来点去，
   * 永远碰不到「agent 没了、对话只在内存里」那一刻。
   */
  重开: () => Promise<Page>
  /**
   * 假推理服务器的地址。
   *
   * **给「在界面上手填一个自定义端点」那类用例用**——它要往输入框里
   * 敲一个真能连上的地址，而那个地址在夹具起来之前不存在。
   * （配置文件里用 `{{MOCK_URL}}` 占位，界面里没有占位符这条路。）
   */
  mockUrl: string
}

/**
 * 让假模型确定性地**调一次工具**。
 *
 * **刻意是声明式的，不是回调。** mock 那一侧的入口是
 * `(body) => {toolName, args} | undefined`，够灵活，但两件事让它不适合直接
 * 当夹具选项：一是 Playwright 的 `test.use()` 传函数要担心跨进程；
 * 二是用例真正要说的只有「调什么、带什么参数、调几次」，
 * **把闭包写进每个用例等于把同一段状态机抄一遍**。翻译在下面做一次。
 */
export interface MockToolCallSpec {
  toolName: string
  args: Record<string, unknown>
  /** Stream the tool name before sending its arguments. */
  argumentsDelayMs?: number
  /** Resolve only from one complete, host-labelled tool result in this task. */
  evidenceReferences?: Partial<Record<'execution'|'verification',string>>
  /** Match the current task's latest user instruction across its tool-result turns. */
  duringTask?: string
  /**
   * 调工具**之前先说的那一句**（2026-08-15）。
   *
   * 真模型的一轮常是：说一段 → 调工具 → 再说一段。不给这一句的话，
   * 「说完了、正在跑工具」那个中间态在 e2e 里根本不存在——
   * 而那正是 `Agent is already processing` 发生的地方。
   */
  say?: string
  /** Reasoning streamed before this tool call. */
  thinking?: string
  /**
   * 只在第一次请求时触发。**默认 true，而且几乎总该是 true**——
   * 否则模型拿到工具结果后会再调一次，一路循环到撞上限，用例表现为超时。
   */
  once?: boolean
  /**
   * **每一轮都调一次**（2026-08-21）：只在请求的最后一条是用户发言时触发，
   * 拿到工具结果之后的那次追问不触发——所以不会循环。
   * 给「断开再连上，第二句还能打到远端」这类要验第二轮的用例用。
   */
  perTurn?: boolean
  /**
   * **连着调 N 次**（2026-09-15，工具组折叠）：前 N 次请求各回一次工具调用，之后不再调——
   * 于是转录里是 N 条相邻的工具行，中间没有一句话。给了它就不看 `once`。
   * 与 `once` 同一个状态机、同一份假服务器（准入规则 1）。
   */
  repeat?: number
  /**
   * **只在最后一句用户话含这串时触发**（2026-09-24，侧边对话）：两段会话共用一台假服务器，
   * 主区那段要 `sleep` 拖住、坞里那段要调 `read_main_session`——按话分开，不按次数猜。
   * 不给 = 原样（旧用例一个字节不变）。**空串直接报错**：`"".includes("")` 恒真，
   * 它会连工具结果之后那一问也对上，看着像「按话分开」、其实什么都没分。
   */
  when?: string
}

export interface DawnOptions {
  pdfReadingSources?:boolean
  scienceBatch?:boolean|'numeric-error'|'basic-error'|'incremental'|'parallel'
  sciencePipeline?: 'pass'|'revise'|'blocked'|'interrupt'|'observation'
  fourRoleScience?: boolean
  parallelResearch?: boolean

  /**
   * 额外的环境变量（A2）。**盖不过隔离用的那几条**——见下面 `env` 的注释。
   * 目前用来打开假 ACP agent 的几种行为（问权限、报用量）。
   */
  env?: Record<string, string>
  /** 给数组 = 每条各一个状态机，按顺序取第一条说「调」的（2026-09-24，侧边对话） */
  toolCall?: MockToolCallSpec | readonly MockToolCallSpec[]
  /** Only isolated visual fixtures override the final model response. */
  reply?: string
  plotReply?: boolean
  /**
   * **不给基底 `models.json`**（2026-08-11）。
   *
   * 默认每个用例都写一份假服务器的目录，`DAWN_MODELS_JSON` 指向它。
   * **那让测试环境比生产环境多一样东西**，而那一样东西正好盖住过一个真实缺陷：
   * 启动时没有任何 provider 覆盖时，运行时拿到的是「不落盘」，
   * 于是后来生成的目录文件永远不会被读——作者加完 `kimi-k3`
   * 在模型选择器里找不到它，就是这个。
   *
   * 打开这一项的用例因此跑在**和真实安装一样的起点上**。
   */
  noModelsBase?: boolean
  /**
   * 把工作区变成 git 仓库并做一次初始提交。**默认 false。**
   *
   * 默认值是 false 而不是 true，有两条理由：
   * ① 现有用例（含八张视觉基线）都是在**非** git 工作区下存的，
   *   改默认值会让「产出」栏换一种说法，基线全红；
   * ② 非 git 恰好是溯源的「不知道」那一支，本身值得被守住。
   *
   * **想验「知道」那一支的用例必须显式打开它**：`git-facts.ts` 的
   * `snapshot()` 第一句是 `git rev-parse HEAD`，空仓库没有 HEAD 就抛错，
   * 探针于是返回 undefined——**用例会绿，但绿得毫无意义**，
   * 它走的是「无法确定」那一支。所以初始提交也不是可选的。
   */
  gitInit?: boolean
  /**
   * 用**本机真实的** kernelspec，而不是夹具那份假的。
   *
   * 默认隔离是为了让视觉基线确定、且不把开发者的个人路径提交进仓库。
   * 但「从界面点到真内核输出」这条只能用真内核——**它因此是机器相关的，
   * 拿不到就跳过，并说清为什么**（跳过不出声等于假装跑过）。
   */
  realKernels?: boolean
  /**
   * 用那台**假服务器**代替真 SSH（②-B · R3）。
   *
   * e2e 没有真机可连，而「添加服务器 → 连接 → 连上了」是这一批的主路径。
   * 假的只有「另一端是谁」——认证仍是真判的，口令不对照样拒。
   */
  fakeOpenAlex?: boolean
  fakeCrossref?: boolean
  fakeScience?: boolean
  fakeSsh?: boolean
  /**
   * 指给假服务器一条**本机真实的** python（远程内核，2026-09-03）。
   *
   * 给了才会真起一台 ipykernel——`DAWN_FAKE_SSH_PYTHON` 指过去，
   * `fake-ssh-kernel.ts` 认这个环境变量。不给的话假服务器上探测解释器
   * 那条命令仍答得出来（写死答一条起不来的路径），只是起不了内核。
   */
  fakeSshPython?: string
  /**
   * 同一件事的 R 那半（远端 R，2026-09-05）：指给假服务器一条**本机真实的 R**（R 本尊，不是 Rscript）。
   *
   * 给了才会真起一台 IRkernel。R 与 python 不同的地方在这里也要记一句：
   * IRkernel **不自己写 connection.json**，那份文件是 DAWN 先挑好端口写过去的（规格 R1）。
   */
  fakeSshR?: string
  /** 起一个假微信（远程助理），`DAWN_FAKE_ILINK` 指过去；夹具上多一个 `weixin` 把手 */
  fakeIlink?: boolean
  /** 起一个假飞书（远程助理第二格），`DAWN_FAKE_FEISHU` 指过去；夹具上多一个 `feishu` 把手 */
  fakeFeishu?: boolean
  /**
   * 假发布源 + 假安装器（2026-09-06，规格 U6）。
   * **真的下、假装换**——e2e 里不能真去换开发者机器上那个 `.app`。
   */
  fakeUpdate?: { version?: string; packageBytes?: number }
  /**
   * 假模型「想」的内容（2026-08-12）。**给了才发。**
   *
   * 界面上那一块「想了 N 秒 / 点开看它在想什么」只有它能验——
   * 不补的话，那一整块在 mock 与 e2e 里永远不出现。
   */
  thinking?: string
  thinkingBeforeTools?: boolean
  /** 想完之后停多久再开口。**演的是真实模型「想完了还不说话」那段真空** */
  thinkingHoldMs?: number
  /**
   * 写权租约的 TTL（秒）。**默认 300**。
   *
   * 调小它才验得了作者报的那条：*「点了新对话，原来的对话就不能再输入了」*——
   * 那是租约过期，按默认值要等五分钟。
   */
  leaseTtlSeconds?: number
  /** pi 压缩时保留最近多少 token（2026-09-27）。压缩那几条给 1——不然两三句话的对话「没有可压缩的」 */
  compactKeepRecentTokens?: number
  /**
   * 原生目录选择器返回什么（T3-b，2026-08-12）。
   *
   * **它是系统模态框，Playwright 驱动不了**。给了这个值，用例就能走
   * 「点『选一个文件夹』→ 拿到路径」那条**用户真正走的路**；
   * 不给这个口子，凡是从选目录开头的路径就只能绕过界面直接打 IPC，
   * 而那样验的是后端，不是接线——**接线正是本项目翻过车的地方**。
   */
  pickDirectory?: string
  /**
   * 原生**文件**选择器要返回哪几个（2026-08-13，那颗 `＋` 用的）。
   * 逗号分隔——环境变量只能是字符串，而它要能表达「多选」。
   */
  pickFiles?: string[]
  /**
   * 模型**不声明**收图（2026-08-13）。
   *
   * 演的是一种真实存在的配置：用户自己加的 provider，
   * 如果生成的条目里没写 `input`，图就送不出去——作者的 `kimi-k3` 正是这样。
   * 只有这么造，「附了图、按下发送、当场失败」那条路才复现得出来。
   */
  modelsWithoutImages?: boolean
  builtinFlash?: boolean
  /**
   * 假模型在吐第一个字之前先停多久（2026-08-13）。
   *
   * 真实的模型在这里有几秒空窗，而界面正是在那段空窗里看起来像卡死了
   * （作者：*「kimi 的回复略微有点儿慢，导致我以为是端口卡住了」*）。
   * **没有这个旋钮，「正在等模型回话」那个记号根本没有窗口出现**，
   * 用例就只能软断言——那等于没验。
   */
  firstChunkDelayMs?: number
  /**
   * 预写一份 `providers.yaml`，而不是让 DAWN 写默认那份。
   *
   * **只给需要特殊 agent 的用例用**（例如托管一个 `bash` 当 PTY agent）。
   * 不给时保持原样——第一次启动自己写出默认配置那条路径必须被真的走一遍，
   * 那正是「装好了打不开」那个缺陷的所在。
   */
  providersYaml?: string
  /**
   * 让假模型以这个 HTTP 状态失败（2026-08-10）。
   *
   * 用来验**请求被拒时界面说不说话**——key 写错、过期、额度用完在真实使用里
   * 非常常见，而「失败必须出声」是本项目的硬规矩。
   */
  failStatus?: number
  /**
   * 让首启向导出现（2026-08-27）。
   *
   * 夹具默认把 `dawn.global.setupSkipped` 预置成已跳过：e2e 全走 `DAWN_SKIP_CREDENTIAL_GATE` 且没有凭证，
   * 不预置的话**每条用例的第一屏都是向导**——本项目 2026-08-12 那种「十几条同时红」。只有向导自己的用例开它。
   */
  showSetup?: boolean
  /** Keep the real launch home for homepage tests; other suites explicitly enter the workbench. */
  showHome?: boolean
}

/** 声明式的 toolCall 规格 → mock 那一侧要的回调。**状态机只此一份** */
export function toolCallHook(spec: MockToolCallSpec | readonly MockToolCallSpec[] | undefined) {
  if (!spec) return undefined
  /** 数组：每条各建一个状态机，按顺序取第一个不是 undefined 的（2026-09-24） */
  if (isSpecList(spec)) {
    const 各条 = spec.map(一条的状态机)
    return (body: 请求体) => {
      for (const f of 各条) {
        const r = f(body)
        if (r !== undefined) return r
      }
      return undefined
    }
  }
  return 一条的状态机(spec)
}

type 请求体 = { messages?: Array<{ role?: string; content?: unknown;tool_call_id?:string }> }

function evidenceArguments(spec:MockToolCallSpec,body:请求体):Record<string,unknown>{
 if(!spec.evidenceReferences)return spec.args
 const args=structuredClone(spec.args)
 for(const [field,name] of Object.entries(spec.evidenceReferences)){
  const ids=new Set<string>()
  for(const message of body.messages??[]){
   if(message.role!=='tool')continue
   const text=typeof message.content==='string'?message.content:Array.isArray(message.content)?message.content.map(c=>typeof c?.text==='string'?c.text:'').join('\n'):''
   for(const line of text.split('\n'))if(line.startsWith('[task_tool_evidence] ')){
    const label=JSON.parse(line.slice('[task_tool_evidence] '.length))
    if(label.name===name&&label.status==='done'&&label.toolCallId===message.tool_call_id&&!label.truncatedFields?.includes('toolCallId'))ids.add(label.toolCallId)
   }
  }
  if(ids.size!==1)throw new Error(`Fixture evidence reference ${field}/${name} requires exactly one actual labelled tool result; found ${ids.size}`)
  const record=args[field]
  if(!record||typeof record!=='object'||Array.isArray(record))throw new Error(`Fixture evidence target ${field} must be a result record`)
  args[field]={...record,toolCallIds:[...ids]}
 }
 return args
}

function isSpecList(spec: MockToolCallSpec | readonly MockToolCallSpec[]): spec is readonly MockToolCallSpec[] {
  return Array.isArray(spec)
}

/**
 * 最后一条消息**是用户话**时取它的文本；最后一条是 `tool`（拿到工具结果后的那次追问）就是 undefined——
 * 所以带 `when` 的天然不循环。
 */
function 最后一句用户话(body: 请求体): string | undefined {
  const 最后 = body.messages?.at(-1)
  if (最后?.role !== "user") return undefined
  const c = 最后.content
  if (typeof c === "string") return c
  if (Array.isArray(c)) return c.map((x: { text?: unknown }) => (typeof x?.text === "string" ? x.text : "")).join("")
  return ""
}

function 一条的状态机(spec: MockToolCallSpec) {
  if (spec.when === "") throw new Error(`toolCall.when 不许是空串（${spec.toolName}）：它对每一问都成立，等于没写`)
  if(spec.duringTask==='')throw new Error(`toolCall.duringTask must not be empty (${spec.toolName})`)
  let fired = false
  let 次数 = 0
  return (body: 请求体) => {
    // **先判 `when`、再动状态机**：没对上的请求不许吃掉 `once` 那一次
    if (spec.when !== undefined && !(最后一句用户话(body) ?? "").includes(spec.when)) return undefined
    if(spec.duringTask!==undefined){const user=body.messages?.findLast(message=>message.role==='user');if(!(最后一句用户话({messages:user?[user]:[]})??'').includes(spec.duringTask))return undefined}
    const call = () => ({
      toolName: spec.toolName,
      args: evidenceArguments(spec, body),
      ...(spec.argumentsDelayMs ? { argumentsDelayMs: spec.argumentsDelayMs } : {}),
      ...(spec.say ? { say: spec.say } : {}),
      ...(spec.thinking ? { thinking: spec.thinking } : {}),
    })
    if (spec.perTurn) {
      const 最后 = body.messages?.at(-1)
      return 最后?.role === "user"
        ? call()
        : undefined
    }
    if (spec.repeat !== undefined) {
      if (次数 >= spec.repeat) return undefined
      次数++
      return call()
    }
    if (fired && (spec.once ?? true)) return undefined
    fired = true
    // ** 不给就不带**：旧用例一个字节不变
    return call()
  }
}

function initRepo(workspace: string): void {
  const run = (...args: string[]) => execFileSync("git", args, { cwd: workspace, stdio: "pipe" })
  run("init", "-q")
  // **仓库级配置，不碰全局**：CI 与开发机上都可能没有 user.name
  run("config", "user.email", "e2e@example.com")
  run("config", "user.name", "dawn-e2e")
  run("add", "-A")
  run("commit", "-qm", "e2e 基线")
}

/**
 * 一份**固定的** kernelspec，给视觉基线用。
 *
 * 路径刻意写成不存在的 `/usr/bin/e2e-python`：这份夹具从不真的起内核，
 * 它只需要让「内核」面板有确定的内容可画。**假路径比真路径诚实**——
 * 真路径会随机器变，而这里要的恰恰是不变。
 */
function seedKernelSpec(dir: string): void {
  const d = join(dir, "jupyter", "kernels", "e2e-python")
  mkdirSync(d, { recursive: true })
  writeFileSync(
    join(d, "kernel.json"),
    JSON.stringify({
      argv: ["/usr/bin/e2e-python", "-m", "ipykernel_launcher", "-f", "{connection_file}"],
      display_name: "E2E Python",
      language: "python",
    }),
  )
}

export const test = base.extend<{ dawnOptions: DawnOptions; dawn: DawnFixture }>({
  // 用例侧：`test.use({ dawnOptions: { … } })`。**不写就是现状**，
  // 这是现有 10 个 spec 一行都不用改的原因
  dawnOptions: [{}, { option: true }],

  dawn: async ({ dawnOptions }, use, testInfo) => {
    const science = dawnOptions.fakeScience ? await startFakeScienceServer() : undefined
    const crossref = dawnOptions.fakeCrossref ? await startFakeCrossrefServer() : undefined
    const openalex = dawnOptions.fakeOpenAlex ? await startFakeOpenAlexServer() : undefined
    const weixin = dawnOptions.fakeIlink ? await startFakeIlinkServer({ longPollMs: 1_000 }) : undefined
    const feishu = dawnOptions.fakeFeishu ? await startFakeFeishuServer({ longPollMs: 1_000 }) : undefined
    const 发布源 = dawnOptions.fakeUpdate
      ? startFakeReleaseFeed({
          version: dawnOptions.fakeUpdate.version ?? "9.9.9",
          packageBytes: dawnOptions.fakeUpdate.packageBytes ?? 256 * 1024,
        })
      : undefined
    // `listen()` 是异步的，`address()` 在 `listening` 之前是 null。
    // 这里原先什么都没等——夹具全靠后面几个 `await` 碰巧腾出的时间赢下这个竞态，
    // 满负载时就不一定赢了（2026-09-11 `dev:mock` 上真崩过）
    await 发布源?.已就绪
    const server = await startMockInferenceServer({
      toolCall: toolCallHook(dawnOptions.toolCall),
      ...(dawnOptions.scienceBatch?{scenario:scienceBatchScenario(typeof dawnOptions.scienceBatch==='string'?dawnOptions.scienceBatch:'pass')}:{}),
      ...(dawnOptions.sciencePipeline ? {scenario:sciencePipelineScenario(dawnOptions.sciencePipeline)} : {}),
      ...(dawnOptions.fourRoleScience ? { scenario: (await import('../tests/helpers/four-role-science.js')).pythonScienceScenario() } : {}),
      ...(dawnOptions.parallelResearch ? { scenario: (await import('../tests/helpers/four-role-science.js')).parallelResearchScenario() } : {}),
      ...(dawnOptions.pdfReadingSources ? {scenario:pdfReadingScenario()} : {}),
      ...(dawnOptions.plotReply ? {scenario: {
        toolCall: () => undefined,
        reply: (body: { messages: unknown[] }) => JSON.stringify(body.messages.at(-1)).includes('<!-- dawn-script-edit:') ? dawnOptions.reply : undefined,
      }} : {}),
      ...(dawnOptions.reply !== undefined ? { reply: dawnOptions.reply } : {}),
      ...(dawnOptions.thinking ? { thinking: dawnOptions.thinking } : {}),
      ...(dawnOptions.thinkingBeforeTools ? { thinkingBeforeTools: true } : {}),
      ...(dawnOptions.thinkingHoldMs ? { thinkingHoldMs: dawnOptions.thinkingHoldMs } : {}),
      ...(dawnOptions.failStatus ? { failStatus: dawnOptions.failStatus } : {}),
      ...(dawnOptions.firstChunkDelayMs
        ? { firstChunkDelayMs: dawnOptions.firstChunkDelayMs }
        : {}),
    })
    const dir = mkdtempSync(join(tmpdir(), "dawn-e2e-"))
    const workspace = join(dir, "workspace")
    mkdirSync(workspace, { recursive: true })
    seedKernelSpec(dir)
    writeFileSync(join(workspace, "README.md"), "# e2e 工作区\n")
    if (dawnOptions.gitInit) initRepo(workspace)
    const configPath = join(dir, "providers.yaml")
    /**
     * **`{{MOCK_URL}}` 会被换成假服务器的地址。**
     *
     * 用例想验「自己填 baseUrl 的 provider 能不能真的连上」，
     * 而那个地址在夹具起来之前不存在——留一个占位符是唯一诚实的接法。
     */
    /**
     * **测试自己提供 native agent，不再靠产品默认**（2026-08-10）。
     *
     * 发布出去的默认配置从此**不摆任何 native agent**——摆哪一家就是在替
     * 用户选（作者：*「给人一种我们只能配置 deepseek 的错觉感」*）。
     *
     * 但大部分 e2e 需要一个能对话的 native agent。**让产品默认迁就测试是本末倒置**，
     * 所以这里补一份：`shell` / `claude` / `codex` 仍来自发布的那份默认配置
     * （它们不需要 key），`ds-chat` 由测试自己加。
     */
    /**
     * **插在 `agents:` 之后，不是追加在末尾。**
     * 「新建会话」用的是列表里的第一个——追加在末尾会让默认 agent
     * 从 `ds-chat` 变成 `claude`，一堆用例的前提就悄悄变了。
     */
    const 测试用默认 = DEFAULT_CONFIG_YAML.replace(
      "agents:\n",
      `agents:
  ds-chat:
    kind: native
    provider: deepseek
    model: deepseek-flash
    capabilities: [chat, exec]

`,
    )
    if (!dawnOptions.providersYaml) writeFileSync(configPath, 测试用默认)

    if (dawnOptions.providersYaml) {
      writeFileSync(configPath, dawnOptions.providersYaml.replaceAll("{{MOCK_URL}}", server.url))
    }

    const modelsPath = join(dir, "models.json")
    if (!dawnOptions.noModelsBase) {
      const 目录 = mockModelsJson(server.url, "deepseek", undefined, !dawnOptions.modelsWithoutImages)
      /**
       * **每一家 e2e 会给它填 key 的 pi 自带 provider，地址都盖到假服务器上**（B9，2026-09-01；终审 F2 补全）。
       *
       * 填 key 现在会当场往那家的端点问一句（`setCredential` → `askOnce`，1 个 token）——
       * pi 自带的地址不盖住，e2e 就往真的 api.kimi.com / api.groq.com 发请求。**e2e 不碰外网。**
       *
       * 规则：某条 spec 要给 pi 认识的一家填 key，就在这里加一行。今天用到的：
       *   - `kimi-coding`：`key-is-enough.spec`（它的 `k3` 说 Anthropic 协议，验证打到 `…/v1/messages`，假服务器答得上）
       *   - `groq`：`base-url.spec` 的「自带地址的也能改」
       * 不必列的：自定义端点（`mine` / `late` / `other` / `selfhost`…）地址本来就是 `mockUrl`；
       * `deepseek` 是基底目录那家；`azure-openai-responses` 这种**地址要自己填、还没填**的，后端根本不验
       * （`setCredential` 看 `needsBaseUrl`），请求没处发。
       */
      /**
       * **Anthropic 协议那家的地址不带 `/v1`**（2026-09-20，pi 升 0.86.0 时量出来的）。
       *
       * 0.84 往 `<baseUrl>/messages` 发；**0.86 往 `<baseUrl>/v1/messages?beta=true` 发**
       * （`beta=true` 这个串在 0.84 的包里一次都搜不到）。地址仍写成 `…/v1` 的话，
       * 真实端点上会变成 `/v1/v1/messages` —— 404。假服务器路径宽松，但**夹具照真实契约写**，
       * 否则 e2e 绿着的那条路在真机上是断的（CLAUDE.md 规则 ①）。
       *
       * `groq` 说的是 OpenAI 兼容协议，`/v1` 是它的正确写法，所以两家分开给地址。
       */
      // Keep the SDK's actual Flash capability map. Only the endpoint and auth are fake.
      if (dawnOptions.builtinFlash) delete 目录.providers.deepseek.models
      const 无v1 = server.url.replace(/\/v1$/, "")
      for (const [id, 模型, 地址] of [["kimi-coding", "kimi-mock", 无v1], ["groq", "groq-mock", server.url]] as const) {
        目录.providers[id] = mockModelsJson(地址, id, [模型]).providers[id]!
      }
      writeFileSync(modelsPath, JSON.stringify(目录, null, 2))
    }
    const dbPath = join(dir, "dawn.db")

    /**
     * **同一套目录，再开一次**（会话续接的 e2e 要用，2026-08-11）。
     *
     * 抽成一个函数只为一件事：*「关掉应用，再打开，之前那段对话还在吗」*
     * ——那句话只有真重启一次才验得了。参数一个字都不能变，
     * 否则重开的就是另一个应用（另一个库、另一份配置）。
     */
    const 起一次 = () => _electron.launch({
      args: [
        join(ROOT, "dist", "electron", "main.js"),
        /**
         * **userData 也要隔离。**
         *
         * 2026-08-09 做主题时发现的洞：夹具的注释写着「每个用例一套全新的配置目录、
         * 数据库、工作区」，但 `localStorage` 不住在这三样里的任何一个，它住在
         * `app.getPath("userData")`——而那个路径此前一直是**开发机上真实的那一份**。
         *
         * 后果有两层：用例之间有暗管道；跑一次 e2e 会改掉作者自己应用里的设置。
         * 前者是这份文件开头就明令禁止的，后者更糟——测试不该有副作用溢出到测试之外。
         */
        `--user-data-dir=${join(dir, "electron-user-data")}`,
        /**
         * **把色彩配置钉死在 sRGB。**
         *
         * 2026-08-09 做视觉基线时撞出来的：把逐像素阈值收紧之后，八张基线开始
         * 随机红一两张，每次 3000–5000 像素。diff 图指得很清楚——
         * **只有饱和色的区域在变，所有中性灰一个像素都没动**，
         * 而且按钮的整块底色都在变，不只是文字边缘，所以不是抗锯齿。
         *
         * 那是 macOS 广色域屏上的行为：Chromium 有时按 sRGB 合成、有时按显示器的
         * P3 合成。**这不是应用的问题，是采集环境的问题**，所以修在这里，
         * 而不是靠调大容差把真实的颜色漂移一起放过去。
         */
        "--force-color-profile=srgb",
      ],
      env: {
        ...process.env,
        /**
         * 用例自己要加的环境变量（A2，2026-08-16）。
         *
         * **放在最前面**，好让下面那些隔离用的（`DAWN_CONFIG` 等）
         * 覆盖它——**隔离不容协商**：一条用例不该有办法把自己指回
         * 开发机真实的配置与数据库。
         */
        ...(dawnOptions.env ?? {}),
        // **不写 DAWN_CONFIG 指向已有文件**：第一次启动应当自己写出默认配置。
        // 这条路径正是「装好了打不开」那个缺陷的所在，必须被真的走一遍
        DAWN_CONFIG: configPath,
        DAWN_FAKE_OPENALEX: openalex?.url ?? "",
        DAWN_FAKE_SCIENCE: science?.url ?? "",
        DAWN_FAKE_CROSSREF: crossref?.url ?? "",
        DAWN_DB: dbPath,
        DAWN_DEFAULT_WORKSPACE: workspace,
        // 给模型基底时一并跳过凭证守卫(审查 debug G7:拆成独立开关后,e2e 要显式带上它,
        // 保持「有模型基底 = 跳守卫」这条既有行为一字不差)
        ...(dawnOptions.noModelsBase ? {} : { DAWN_MODELS_JSON: modelsPath, DAWN_SKIP_CREDENTIAL_GATE: "1" }),
        // **外部 CLI 的配置也要隔离**：不指的话会去读开发机真实的 ~/.codex，
        // 那正是这份文件开头明令禁止的暗管道（2026-08-09 加模型自动发现时捅的洞）
        DAWN_CLI_HOME: join(dir, "cli-home"),
        // **全局技能目录也要隔离**（2026-08-21 才发现一直指着开发机真实的 ~/DAWN/skills）
        DAWN_SKILLS_DIR: join(dir, "skills"),
        DAWN_MEMORIES_DIR: join(dir, "memories"),
        DAWN_AGENTS_DIR: join(dir, "agents"),
        /**
         * **临时会话的目录根也要隔离**（2026-08-11）——
         * 不隔离的话，跑一次 e2e 就往开发机的 `~/DAWN/scratch` 里建一串目录。
         * 与上面几条是同一条理由：测试不该有副作用溢出到测试之外。
         */
        DAWN_SCRATCH_ROOT: join(dir, "scratch"),
        /**
         * **下载落在隔离目录里**（批 4a，2026-08-17）。
         * 不指的话，e2e 会往开发者真实的 `~/Downloads` 里堆文件——
         * 一个会在别人机器上留垃圾的测试，比没有这条测试更坏。
         */
        DAWN_DOWNLOADS: join(dir, "downloads"),
        /**
         * **内核搜索路径也要隔离**，理由与上一条完全一样，只是后果更难看：
         * 内核列表随机器而变，进了视觉基线就等于
         * ① 基线在别的机器上必然红，② **把开发者的个人路径以图片形式提交进仓库**。
         * 这里指向夹具里那一份固定的 kernelspec（见下面的 `seedKernelSpec`）。
         */
        ...(dawnOptions.realKernels
          ? {}
          : { DAWN_JUPYTER_ROOTS: join(dir, "jupyter", "kernels") }),
        ...(dawnOptions.fakeSsh ? { DAWN_FAKE_SSH: "1" } : {}),
        ...(dawnOptions.fakeSshPython ? { DAWN_FAKE_SSH_PYTHON: dawnOptions.fakeSshPython } : {}),
        ...(dawnOptions.fakeSshR ? { DAWN_FAKE_SSH_R: dawnOptions.fakeSshR } : {}),
        ...(weixin ? { DAWN_FAKE_ILINK: weixin.url } : {}),
        ...(feishu ? { DAWN_FAKE_FEISHU: feishu.url } : {}),
        // 假发布源 + 假安装器（准入规则 1：与 dev:mock 共用同一份假的）
        ...(发布源 ? { DAWN_UPDATE_FEED: 发布源.url, DAWN_FAKE_UPDATE_INSTALL: "1" } : {}),
        /**
         * **测试不把窗口弹出来**（2026-08-11，作者提）。
         *
         * 作者：*「每次测试都要弹出来，导致我什么都干不了。」*
         * 一套要跑四分钟、期间抢走十几次焦点的测试，
         * **代价会转嫁成「那就少跑几次」**——而那正是三条准入规则最怕的结局。
         *
         * `DAWN_SHOW_WINDOW=1` 可以要回来：真要盯着看它点什么的时候有用。
         */
        ...(process.env["DAWN_SHOW_WINDOW"] === "1" ? {} : { DAWN_HIDE_WINDOW: "1" }),
        ...(dawnOptions.leaseTtlSeconds
          ? { DAWN_LEASE_TTL: String(dawnOptions.leaseTtlSeconds) }
          : {}),
        ...(dawnOptions.compactKeepRecentTokens
          ? { DAWN_COMPACT_KEEP_RECENT_TOKENS: String(dawnOptions.compactKeepRecentTokens) }
          : {}),
        /**
         * 原生目录选择器返回什么（T3-b）。**它是系统模态框，Playwright 驱动不了**。
         * 给了这个值，用例就能走「点按钮 → 选文件夹」那条**真正的路**，
         * 而不是绕过界面直接打 IPC——后者验的是后端，不是接线。
         */
        /**
         * **e2e 里不真的去开系统浏览器**（2026-08-18）。
         * 不给这个，点一个外链就会往作者脸上弹一个浏览器标签页——
         * 与 `show: false` 是同一个理由：会让人少跑测试。
         */
        DAWN_NO_EXTERNAL: "1",
        /**
         * **e2e 里不弹真的系统通知**（桌面通知，2026-09-27）：弹了就是往作者屏幕右上角塞一串横幅。
         * 假出口把每一条记进主进程 `globalThis.__dawn桌面通知`，用例用下面的 `读桌面通知` / `点桌面通知` 读、点。
         */
        DAWN_FAKE_NOTIFY: "1",
        DAWN_ELECTRON_EXIT_DIAGNOSTICS_DIR: process.env.DAWN_ELECTRON_EXIT_DIAGNOSTICS_DIR || testInfo.outputPath('electron-exit'),
        ...(dawnOptions.pickDirectory ? { DAWN_PICK_DIRECTORY: dawnOptions.pickDirectory } : {}),
        ...(dawnOptions.pickFiles ? { DAWN_PICK_FILES: dawnOptions.pickFiles.join(",") } : {}),
      },
    })

    let app!: ElectronApplication
    let appProcess!: ReturnType<ElectronApplication['process']>
    let exitDiagnostics: Awaited<ReturnType<typeof observeElectronExit>> | undefined
    const 关掉并检查 = async () => {
      // Tests may close the application themselves; Playwright then disposes its
      // process channel. Retain the original child for the same strict exit check.
      const proc = appProcess
      exitDiagnostics?.beginClose()
      try{await app.close();exitDiagnostics?.closeReturned()}
      catch(error){exitDiagnostics?.closeFailed();throw error}
      expect(proc.signalCode, "Electron 退出时收到信号；检查主进程日志和系统崩溃报告").toBeNull()
      expect(proc.exitCode, "Electron 必须正常退出，不能把原生崩溃记为通过").toBe(0)
      expect(exitDiagnostics?.shutdownProblems()??[],"退出码为零仍需检查收尾到期、失败、兜底或诊断缺失，不能把它们算成正常排空").toEqual([])
    }
    try {
    app = await 起一次()
    appProcess = app.process()
    exitDiagnostics = await observeElectronExit(app,testInfo.outputPath('electron-exit'))
    /**
     * 等第一个窗口。**30 秒是原值，2026-08-10 调回。**
     *
     * 中途一度提到 90 秒，为的是绕开三次间歇红——后来查清根因是
     * 真内核那条 e2e 会拖垮同一个 worker 里的下一条（已隔离，见
     * `e2e/kernel-session.spec.ts`）。实测单独连启 5 次，每次稳定 1.0 秒；
     * **30 秒仍有 30 倍余量**。
     */
    /**
     * **主进程说的话要能被看见**（2026-08-11）。
     *
     * 此前只转发了渲染进程的 console。于是主进程里的
     * 「[启动失败] …」「[workbench] … 失败」这类消息**一个字都到不了终端**——
     * 而 `firstWindow` 挂起那笔账查了十几次，每次卡住的正是这里：
     * 一个 30 秒的超时，没有任何线索说它到底在等什么。
     */
    app.process().stderr?.on("data", (b: Buffer) => {
      const 文本 = b.toString().trimEnd()
      if (文本) console.error("[主进程]", 文本)
    })

    const 接线 = (p: Page) => {
      // 渲染进程的报错要能被看见——这条通路本身就是 2026-08-08 补的
      p.on("console", (m) => {
        if (m.type() === "error") console.error("[渲染进程]", m.text())
      })
      return p
    }

    /**
     * **把界面语言钉在中文**（2026-08-13）。
     *
     * 产品的默认是**英文**（作者定的）。而这套用例里有五百多处
     * 「按名字找按钮」，全是中文名——不钉住的话它们会一次性全红，
     * **而红成一片就没人看得出哪条是真问题**。
     *
     * 这不是一条后门：它写的就是应用自己在人点「中文」时写的那一格
     * （`localStorage["dawn.global.lang"]`），键名与值都取自 `i18n/index.ts`。
     *
     * **英文那一面另有专门的用例盯着**（`i18n.spec.ts`）：
     * 走一遍主路径，断言该出现的英文都在、且屏幕上一个汉字都没有。
     * 这里钉中文，是为了让「别的东西坏没坏」这个问题仍然答得出来。
     */
    const 钉住中文 = async (p: Page) => {
      await p.addInitScript((showSetup: boolean) => {
        try {
          localStorage.setItem("dawn.global.lang", "zh")
          // 首启向导默认按「已跳过」（理由见 `showSetup` 的注释）
          if (!showSetup) {
            localStorage.setItem("dawn.global.setupSkipped", "1")
            localStorage.setItem("dawn.global.onboardingDone", "1")
          }
        } catch {
          /* 存不进去就算了：那时整个应用都会退回默认，用例自然会红 */
        }
      }, Boolean(dawnOptions.showSetup))
      // firstWindow 可能在首个文档加载中返回。等它加载完再刷新以应用语言设置，
      // 避免测试自己中断首次导航并触发 Electron 的 ERR_ABORTED (-3)。
      await p.waitForURL(url => url.protocol !== "about:", { waitUntil: "load" })
      await p.reload()
      if (!dawnOptions.showSetup && !dawnOptions.showHome) {
        const enter = p.locator('.app-home').getByRole('button', { name: '新建对话', exact: true })
        // Same-window reloads retain workbench; a fresh window starts at home.
        await expect(p.locator('.app-shell:not([hidden])')).toBeVisible()
        if (await enter.count()) await enter.click()
      }
    }

    let page = 接线(await app.firstWindow())
    await 钉住中文(page)
    await exitDiagnostics?.appReady()

    /**
     * **关掉再打开**（会话续接的 e2e 要用，2026-08-11）。
     *
     * *「之前聊过的，也无法连续上」*这句话，只有真重启一次才验得了：
     * 在同一个进程里点来点去，永远碰不到「agent 没了、对话只在内存里」那一刻。
     */
    const 重开 = async (): Promise<Page> => {
      await 关掉并检查()
      app = await 起一次()
      appProcess = app.process()
      exitDiagnostics = await observeElectronExit(app,testInfo.outputPath('electron-exit'))
      app.process().stderr?.on("data", (b: Buffer) => {
        const 文本 = b.toString().trimEnd()
        if (文本) console.error("[主进程]", 文本)
      })
      page = 接线(await app.firstWindow())
      await 钉住中文(page)
      await exitDiagnostics?.appReady()
      return page
    }

    await use({
      app,
      page,
      dir,
      dbPath,
      workspace,
      requests: server.requests,
      keyChecks: server.keyChecks,
      suggestionRequests: server.suggestionRequests,
      mockUrl: server.url,
      ...(openalex ? { openalex } : {}),
      ...(crossref ? { crossref } : {}),
      ...(science ? { science } : {}),
      ...(weixin ? { weixin } : {}),
      ...(feishu ? { feishu } : {}),
      ...(发布源 ? { 发布源 } : {}),
      重开,
    })

    } finally {
      // Setup failures (including firstWindow) must also close the application and servers.
      try { if (app) await 关掉并检查() }
      finally {
        try { await Promise.all([server.close(), openalex?.close(), science?.close(), crossref?.close(), weixin?.close(), feishu?.close(), 发布源?.close()]) }
        finally { rmSync(dir, { recursive: true, force: true }) }
      }
    }
  },
})

export { expect } from "@playwright/test"

/** 假出口记下的一条（桌面通知，2026-09-27）。标题 / 正文是已经按语言译好的字 */
export interface 桌面通知记录 {
  kind: "done" | "error" | "permission" | "schedule" | "test"
  sessionId?: string
  title: string
  body: string
}
type 假通知台 = { 发过: 桌面通知记录[]; 角标: number; 点(i: number): void; 设前台(v: boolean | undefined): void }

export async function 读桌面通知(app: ElectronApplication): Promise<桌面通知记录[]> {
  return app.evaluate(() => (globalThis as unknown as { __dawn桌面通知: 假通知台 }).__dawn桌面通知.发过.map((x) => ({ ...x })))
}
export async function 桌面角标(app: ElectronApplication): Promise<number> {
  return app.evaluate(() => (globalThis as unknown as { __dawn桌面通知: 假通知台 }).__dawn桌面通知.角标)
}
/** 点第 i 条：走的是与真通知 click 同一个 `点了` */
export async function 点桌面通知(app: ElectronApplication, i: number): Promise<void> {
  await app.evaluate((_electron, n) => (globalThis as unknown as { __dawn桌面通知: 假通知台 }).__dawn桌面通知.点(n), i)
}
/** 拨「窗口在不在前台」。`undefined` = 交还给真窗口（e2e 里它永远藏着 = 不在前台） */
export async function 设前台(app: ElectronApplication, v: boolean | undefined): Promise<void> {
  await app.evaluate((_electron, x) => (globalThis as unknown as { __dawn桌面通知: 假通知台 }).__dawn桌面通知.设前台(x), v)
}

/** 读数据库验证副作用。**界面说发生了，账本上也得有** */
export async function readRuns(dbPath: string): Promise<Record<string, unknown>[]> {
  const { default: Database } = await import("better-sqlite3")
  const db = new Database(dbPath, { readonly: true })
  try {
    /**
     * **把 `has_error` 与 `terminal_reason` 也取出来**（2026-08-11）。
     *
     * 「跑挂的代码有没有被如实记成失败」正要看这两列——
     * 少取一列，用例就只能验到 `status`，而 `status=failed` 却
     * `has_error=0` 这种**自相矛盾的行**照样会溜过去。
     */
    return db
      .prepare(
        /**
         * **`id` 与 `parent_run_id` 也要取**（B1，2026-08-17）。
         *
         * 外部 agent 经 MCP 调我们的工具时，那条 Run 挂在哪一轮上
         * 是路线 B 的立身之本——不取这两列，用例只能验到「有这么一条」，
         * 而**「它挂对了地方」照样验不出来**。
         */
        "SELECT id, parent_run_id, request_type, origin, status, has_error, terminal_reason FROM runs ORDER BY started_at",
      )
      .all() as Record<string, unknown>[]
  } finally {
    db.close()
  }
}
