/**
 * 视觉基线（①-B″ · V1）。**跑真实构建产物，两个主题各存一份。**
 *
 * 它回答的是别的测试回答不了的一个问题：**「我改样式的时候，到底改了什么？」**
 * 断言能证明「聚焦环是强调色」「主按钮对比度达标」，但证明不了
 * 「侧栏没有莫名其妙宽了 8px」「某个面的底色被顺手改掉了」。
 *
 * ## 这类测试最常见的死法，以及这里怎么防
 *
 * **假报警 → 条件反射 `--update-snapshots` → 从此什么都不证明。**
 * 所以确定性必须先解决，而不是靠调大容差糊过去：
 *
 * | 不确定的来源 | 处理 |
 * |---|---|
 * | 过渡动画（`transition: background-color 100ms`） | `animations: "disabled"` |
 * | 光标闪烁 | `caret: "hide"` |
 * | 会话状态 starting → alive | 截图前等到 `.sess-item[data-state="alive"]` |
 * | **耗时 `.dur`（跟墙上时钟走）** | `mask` 遮掉，见下 |
 * | **会话行的 `agent · HH:MM`（同上）** | 同样 `mask` 遮掉 |
 * | **会话行右端的「多久之前」（同上）** | 同样 `mask` 遮掉 |
 * | 窗口尺寸 | `BrowserWindow` 固定 1280×840 |
 * | 模型回复 | 假模型的固定暗号 |
 * | 状态栏那句「未配置任何 API key」要等 providers 加载 | 截图前等它出现 |
 * | **广色域屏上饱和色的合成漂移** | `--force-color-profile=srgb`（见 fixtures） |
 *
 * 最后一条是这一版最花时间的：收紧阈值后八张图开始随机红一两张，每次 3000–5000 像素。
 * diff 图指得很清楚——**只有饱和色的区域在变，所有中性灰一个像素都没动**，
 * 而且按钮的整块底都在变、不只是文字边缘，所以不是抗锯齿。
 * macOS 的广色域屏上，Chromium 有时按 sRGB 合成、有时按 P3。
 * **那是采集环境的问题，不是应用的问题**，所以修在夹具里，
 * 而不是靠调大容差把真实的颜色漂移一起放过去。
 *
 * **遮罩是有代价的，必须说出来**：`.dur` 被遮掉之后，那一小块就**不再受这层保护**。
 * 遮罩不是"让它过"，是"声明这里不覆盖"——不写清楚的话，
 * 一个被遮掉的区域会悄悄退出测试而没人知道。
 *
 * ## 容差用绝对像素数，不用比例
 *
 * `maxDiffPixelRatio` 看着更"讲道理"，但它对这类界面是错的：
 * **一条 1px 发丝线横跨 1000px 的面板，改掉它只动 1000 个像素**，
 * 而 1280×840 的 0.2% 就是 2150 个——比例容差会把它整个放过去。
 * 绝对上限 100 只容得下几个抖动的像素，容不下任何结构性改动。
 *
 * ## 两个已知边界
 *
 * 1. **基线是 macOS 的**（文件名里的 `-darwin` 就是这个意思）。换平台跑会全红，
 *    那不是回归，是没有那个平台的基线。将来上 CI 必须在 macOS 上跑，或者补一套。
 * 2. 基线**只覆盖这四个屏 × 两个主题**。别的屏改坏了它不会说话。
 */
import { test, expect, CANNED_REPLY, 开一段临时会话, 在项目里开会话, 进坞 } from "./fixtures.js"
import type { Locator, Page } from "@playwright/test"
import { readFileSync } from "node:fs"

const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version

/**
 * 切主题，**并且回到对话页**。
 *
 * 最后那一步不是可有可无：设置页的右上角按钮此时已经是「返回」而不是「设置」。
 * 第一版把「回不回」交给调用点判断，于是「设置」这一屏走到 `go` 里又点了一次
 * 「设置」——**那个按钮已经不在了**，30 秒超时。
 * 每个屏都从同一个起点出发，就没有这个分叉。
 */
async function setTheme(page: Page, label: "亮色" | "暗色") {
  await page.getByRole("button", { name: "设置", exact: true }).click()
  // **2026-09-16 起那颗按钮开的是右边那一栏**，主题那组单选在整页里——先展开
  await page.getByRole("button", { name: "展开", exact: true }).click()
  await page.getByRole("radio", { name: label }).click()
  await expect(page.locator(label === "暗色" ? "html.dawn-dark" : "html.dawn-light")).toHaveCount(1)
  await page.getByRole("button", { name: "返回" }).click()
  // 颜色偏好已保存；从新页面采集各屏，避免外观面板卸载后的合成缓存影响发丝阴影。
  await page.reload()
}

async function startSession(page: Page, 首句 = "开始") {
  await 开一段临时会话(page, 首句)
  await expect(page.getByPlaceholder(/输入问题/)).toBeVisible()
  /**
   * **等到状态落定**。starting → alive 是一次真实的状态迁移，
   * 在它中间截图会得到一张随时机变化的图。
   *
   * **锚点 2026-08-19 换了**：那一格原先写着 `alive`，现在写的是
   * 「多久之前」（作者要的，形状取自 Hermes）。状态没有消失，
   * 只是从屏幕上挪进了 `data-state`——**摘掉一个东西之前，
   * 先给挂在它身上的判据找到新的锚**，否则这条基线会从「稳」
   * 变成「偶尔拍到半截」，而它红起来看不出原因。
   */
  await expect(page.locator('.session-list .sess-item[data-state="alive"]')).toBeVisible()
}

/** Suggestions arrive after the existing debounce; capture one deterministic idle state. */
async function waitForMockSuggestion(area: Page | Locator) {
  const input = area.locator('textarea.composer-field')
  await expect(input).toHaveAttribute('data-ghost', 'true')
  await expect(input).toHaveAttribute('placeholder', '检查缺失值并说明处理方法')
  await expect(input).toHaveValue('')
}

/**
 * 分类列上那四个计数的**当前值**。整页和窄栏都要等它们，**而这张表只有一份**——
 * 两处各抄一份的话，哪天数据变了只改一处，另一处会绿着说谎（本项目那条
 * 「两处长得一样的东西等于没有判据」的另一面）。
 */
const 分类计数: ReadonlyArray<[string, string]> = [
  // 新增文献调研技能；只同步数量，保留原截图、阈值和遮罩。
  ["Skills", "9"],
  ["子 Agent", "22"],
  ["插件", "8"],
  ["MCP 服务器", "0"],
]

/** 断值而不是断「有没有」，理由写在「设置」那一屏的 `go()` 里 */
async function 等四个计数(page: Page, 作用域 = ""): Promise<void> {
  for (const [行, 值] of 分类计数) {
    await expect(
      page.locator(`${作用域}.settings-nav-item`, { hasText: 行 }).locator(".side-count"),
      `「${行}」那一行的计数不是 ${值}——要么数据变了（那就连基线一起更新，并说清为什么），要么它还没到`,
    ).toHaveText(值)
  }
}

/** 四个屏。每个负责把界面开到那个状态，然后返回 */
const SCREENS: {
  name: string
  go: (page: Page) => Promise<void>
  /** 只这一屏才有的「外面世界的东西」。**按屏加、不进公共那份**：公共那份一加，旧基线上就平白多一块遮罩 */
  mask?: (page: Page) => Locator[]
}[] = [
  {
    name: "空态",
    /**
     * 一个会话都没有时的首页。**它现在就是一个对话窗口**（2026-08-12）。
     *
     * 作者：*「不要上来就是用 Deepseek 开始，而是要直接是对话窗口。」*
     * 上一版这里等的是那颗「＋ 用 X 开始」——那颗按钮没有了，
     * 它的位置换成了一个能直接打字的输入卡。
     */
    go: async (page) => {
      await expect(page.getByPlaceholder(/输入问题/)).toBeVisible()
    },
  },
  {
    name: "对话",
    // transcript + markdown + composer + pill。**界面的主战场**
    /**
     * **一轮就够，而且只能有一轮**（2026-08-12）。
     *
     * 「新建任务」现在不建任何东西，**开口那一刻才建出来**，
     * 所以夹具本身就要发一句。这里再发一句的话，屏幕上会有**两条一模一样的回复**，
     * `getByText(CANNED_REPLY)` 当场撞上 strict mode。
     * 把那句话交给夹具，这一屏就正好是一问一答。
     */
    go: async (page) => {
      await startSession(page, "请说一句话")
      await expect(page.getByText(CANNED_REPLY).last()).toBeVisible()
      await waitForMockSuggestion(page.locator('main.main'))
    },
  },
  {
    name: "设置",
    // 面板 + 表单控件 + radiogroup
    go: async (page) => {
      await page.getByRole("button", { name: "设置", exact: true }).click()
      // **2026-09-16 起那颗按钮开的是右边那一栏**；这一屏截的是整页，所以要展开
      await page.getByRole("button", { name: "展开", exact: true }).click()
      await expect(page.getByRole("radiogroup", { name: "主题" })).toBeVisible()
      // **等数据本身，不是等骨架。** radiogroup 是同步渲染的，凭证列表不是；
      // 只等前者会在数据到达之前截图 —— 这条正是第一次跑出来的假报警
      // 2026-08-10 设置改成 Section > Row > Control：凭证不再是一条 `.cred`，
      // 而是一行里的一个表单。**等的还是同一件事**——凭证数据到了没有
      /**
       * **先点到「模型服务」那一块**（2026-08-12）。
       *
       * 设置改成了「左分类 / 右内容」（作者：*「看不出太大的层次」*），
       * 默认停在「外观」。这一屏要截的是**有内容的那一块**——
       * 一张只有主题选择的图看不出这次改了什么。
       */
      await page.getByRole("button", { name: "模型服务" }).click()
      // 2026-08-10 重做成「一行摘要 + 添加入口」：等的还是同一件事——
      // **数据到了没有**（摘要那一行要等模型目录回来才画得出来）
      await expect(page.locator(".svc .svc-sum").first()).toBeVisible()
      /**
       * **分类那一列上的四个数要等到具体的值**（2026-09-16 补等待，2026-09-17 改成断值）。
       *
       * 「Skills / 子 Agent / 插件 / MCP 服务器」行尾那几个计数各走一发 IPC
       * （`App.tsx` 那个 `名册代` effect）。不等它们，这一屏截到的是
       * 「有时有、有时无」的一帧——那正是本项目反复栽过的那种假报警：
       * 看着像图片对比不稳定，其实是一场普通的竞态。
       *
       * **它们不是「一直都在」的老债，来历各不相同**（2026-09-17 查实，
       * 上一版这条注释说反了）：
       * - 「插件」「MCP 服务器」这两个数**是这条分支 2026-09-16 才加的**
       *   （`41dbf13`，Task 1）。基线存于 `aeb7616`（2026-09-11），
       *   `41dbf13` 不是它的祖先——所以基线里那两行没有数字是**对的**，
       *   它们那时还不存在。（写「今天」会跟着读的人变，这里一律写日期。）
       * - 「Skills」从 5 变成 6，**不是渲染变了，是内容真的多了一个**：
       *   `a74ab7a`（main，作者日 2026-09-14 / 提交日 09-15）加了
       *   `skills/analyze-like-case/`。**从它落地到 09-16 被发现为止，
       *   这张基线一直在如实反映一件已经不成立的事，而没有人收到消息**——
       *   逐像素对比把一次真实的内容变更吞掉了。
       *
       * **所以这里断的是值，不是「有没有」。** 两个好处，缺一不可：
       * ① 截图**在构造上**不可能落在过渡态；
       * ② 哪天有人再加一个技能，报出来的是 `expected "6", got "7"` ——
       *    一句话说清发生了什么，而不是一张没人看得懂的像素 diff。
       *    **上面那次被吞掉的变更，正是这一条要抓的东西。**
       */
      await 等四个计数(page)
    },
  },
  {
    name: "命令面板",
    // 浮层 + 遮罩 + 分组列表 + **不可用那一条的样子**
    go: async (page) => {
      await expect(page.getByPlaceholder(/输入问题/)).toBeVisible()
      await page.keyboard.press("ControlOrMeta+k")
      await expect(page.getByRole("dialog", { name: "命令面板" })).toBeVisible()
      // 等到列表画完再截，否则会截到只有输入框的那一帧
      await expect(page.getByRole("option", { name: /中止当前回合/ })).toBeVisible()
    },
  },
  {
    /**
     * **2026-08-20 起概览住在坞里**——这一屏因此从「整屏」变成
     * 「对话 + 右侧坞开着概览」。基线文件名跟着换（概览-*），
     * 旧的（项目概览-*）同轮删除。
     */
    name: "概览",
    /**
     * **概览收窄成「当前这段会话」之后（2026-08-20），没选会话时它只有
     * 一句指路的话**——这张基线截的就是这个空态：它是新用户第一眼
     * 看到的样子，值得钉住。
     */
    go: async (page) => {
      await expect(page.getByPlaceholder(/输入问题/)).toBeVisible()
      await 进坞(page, "概览")
      await expect(page.getByText(/还没有选中会话/)).toBeVisible()
    },
  },
  {
    /**
     * **设置那一栏**（2026-09-16 的 Task 8）。截的是**名单那一屏**：
     * 它是点「设置」第一眼看到的样子，而上面那张「设置」截的是展开之后的整页——
     * 两张图钉的是同一套内容的两种版面，缺一张就等于那一种没有人看着。
     */
    name: "设置栏",
    go: async (page) => {
      await expect(page.getByPlaceholder(/输入问题/)).toBeVisible()
      await page.getByRole("button", { name: "设置", exact: true }).click()
      await expect(page.locator(".settings-column-list")).toBeVisible()
      /**
       * **等那四个数真的到了再截**（与「设置」那一屏同一条理由，同一张表）。
       * 只等名单画出来会截到「数字还没来」的那一帧——而那一帧和
       * 「这行本来就没数」长得一模一样，于是基线里钉住的是一个错的事实。
       */
      await 等四个计数(page, ".settings-column-list ")
    },
  },
  {
    /**
     * **坞里的对话**（侧边对话，2026-09-24 的 Task 8）。主区一问一答，坞开在「对话」格、
     * 挂着另开的一段、也是一问一答——钉住的是「一屏两段 ConversationView」的版面：
     * 坞头那颗「换到主区」与 ×、紧凑版的转录与输入卡。
     *
     * **走项目会话**：临时会话没有「同一个地方」，坞格对它只说「没处挂」（Task 6）。
     * 夹具的 workspace 名恒为 `workspace`，项目名不会随每次的临时目录变。
     */
    name: "坞里的对话",
    go: async (page) => {
      await 在项目里开会话(page)
      const 主区 = page.locator("main.main")
      const 坞 = page.locator("aside.right-dock")
      await 主区.getByPlaceholder(/输入问题/).fill("请说一句话")
      await 主区.getByPlaceholder(/输入问题/).press("Enter")
      await expect(主区.locator(".turns")).toContainText(CANNED_REPLY, { timeout: 30_000 })
      await 进坞(page, "对话")
      await 坞.getByRole("button", { name: "另开一段", exact: true }).click()
      await 坞.locator(".side-chat-head").waitFor({ timeout: 30_000 })
      await 坞.getByPlaceholder(/输入问题/).fill("你好")
      await 坞.getByPlaceholder(/输入问题/).press("Enter")
      await expect(坞.locator(".turns")).toContainText(CANNED_REPLY, { timeout: 30_000 })
      /** 标题要等「你好」落上去——先是「新对话」，首句回来之后才改名；截在中间那一帧就是一场竞态 */
      await expect(坞.locator(".side-chat-title")).toHaveText("你好")
      /** 两段都停下：停止键消失、发送键回来，截的是静止态 */
      await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0)
      await waitForMockSuggestion(主区)
      await waitForMockSuggestion(坞)
    },
    mask: (page) => [
      /** 工作目录那颗 chip 写的是夹具的临时目录（`/var/folders/…/dawn-e2e-XXXX/workspace`）：换台机器、换一次跑就不同 */
      page.locator(".ws-chip-label"),
      /** 项目底下那两行的「刚刚」：与 `.session-list .sess-when` 同一条理由，只是住在项目列表里 */
      page.locator(".proj-session-list .sess-when"),
    ],
  },
]

/** 哪几张的侧栏是收起的（那时两行不在屏上，不用等数字） */
const sidebarCollapsedFor = (_name: string): boolean => false

for (const theme of ["亮色", "暗色"] as const) {
  for (const screen of SCREENS) {
    test(`${screen.name} · ${theme}`, async ({ dawn }) => {
      const { page } = dawn
      // 基线固定于 1280×808 内容区；外部桌面环境可能收窄新窗口，不能让它改变视觉验收尺寸。
      await page.setViewportSize({ width: 1280, height: 808 })
      await setTheme(page, theme)
      await screen.go(page)

      /**
       * **等状态栏落定。**
       *
       * 收紧阈值之后跑出的假报警是 3000–5000 像素级的，那不是抗锯齿，
       * 是**有东西时有时无**：状态栏那句「未配置任何 API key……」要等
       * `providers` 加载完才出现，而那行字本身就有几千像素。
       * 它随机命中不同的屏，看着像"图片对比不稳定"，其实是一场普通的竞态。
       *
       * 这条等待放在**所有**屏之前，因为状态栏在每一屏都在。
       */
      await expect(page.locator(".statusbar .caveat")).toBeVisible()
      /**
       * **侧栏那两个数字是异步取的**（2026-08-22）：「Agent Skills 3」「子 Agent 22」在一次 IPC 之后才画。
       * 不等它们，截图会随机落在数字出现前后——那看着像图片对比不稳定，其实是一场普通的竞态。
       */
      /**
       * **字体装完再截**（2026-08-22 抓到的：命令面板那张单跑稳定差 2px、合跑又过）。
       * 列表的高度跟着字体走——回退字体与真字体的行高差一两像素，而 `padding-top: 12vh` 的浮层
       * 整个跟着列表的高度变。等 `document.fonts.ready` 比猜一个延时诚实。
       */
      await page.evaluate(() => document.fonts.ready)
      // 技能 / 子 agent 的计数 2026-08-23 起在设置里，不在侧栏上了——要等的数挪进了「设置」那一屏自己的 `go()`

      /**
       * **把指针挪到一个不会悬停任何东西的角落。**
       *
       * `screen.go()` 里点过按钮，指针就停在最后点的那个位置上。
       * 只要那个位置将来长出一个有 hover 态的元素，基线就会开始飘——
       * 而且飘得极像"图片对比不稳定"。
       *
       * 2026-08-09 真的撞上了：空态原本那片空白被四张建议卡片占了，
       * 指针恰好落在第一张上，于是同一份代码两次跑出两张图，
       * **差异正好是那一张卡的 hover 底色**（17056 像素，其余分毫不差）。
       *
       * 与上面那条同类：**逐像素阈值是 0，任何"有时有有时无"都会说话。**
       * 该消除的是不确定性本身，不是把阈值放宽。
       */
      await page.mouse.move(0, 0)

      /**
       * **把鼠标挪开。**
       *
       * 走到某一屏往往要点几下，点完鼠标就停在最后那个按钮上——
       * 于是 `:hover` 生效（`.btn-primary:hover { filter: brightness(1.08) }`），
       * 而截图那一刻它有没有合成完是碰运气的。
       *
       * 表现为「只有那一个按钮在变、别的一个像素不动」，
       * 看着像图片对比不稳定，其实是**测试自己把界面留在了 hover 态**。
       */
      await page.mouse.move(0, 0)

      const versionLabel = page.locator(".statusbar .app-status-version")
      await expect(versionLabel).toHaveText(`v${version}`)
      // 遮罩跟着版本号变宽，补丁号从两位变为一位还会挪动整排按钮。
      // 校验真实版本后，按原基线的七个等宽字符固定样例，保留布局和字体检查。
      await versionLabel.evaluate(node => { node.textContent = "v0.0.00" })
      // 假模型耗时会在「0 秒」和「0.1 秒」之间波动，遮罩本身也会跟着变宽。
      // 先核对实际显示的秒数，再固定样例数值，让计时器的样式与位置仍参与比较。
      const elapsed = page.locator(".response-elapsed")
      const clocks = screen.name === "坞里的对话" ? 2 : screen.name === "对话" ? 1 : 0
      await expect(elapsed).toHaveText(Array.from({ length: clocks }, () => /^\d+(?:\.\d+)? 秒$/))
      await elapsed.evaluateAll(nodes => nodes.forEach(node => { node.textContent = "0.1 秒" }))

      await expect(page).toHaveScreenshot(`${screen.name}-${theme}.png`, {
        animations: "disabled",
        caret: "hide",
        // **唯一跟墙上时钟走的东西。** 遮掉它，也就等于声明这一小块不在覆盖范围内
        /**
         * **会话行的副行也跟墙上时钟走**（2026-08-10 起它显示 `agent · HH:MM`）。
         * 不遮的话这张基线每过一分钟就自己红一次——**逐像素阈值是 0**，
         * 而一个每分钟红一次的基线，一周之内就会被人条件反射地 update 掉，
         * 那时它什么都不再证明。与 `.dur` 是同一条理由。
         */
        mask: [
          // 实际版本在上方对照 package.json 校验，发版时无需重存所有页面。
          versionLabel,
          page.locator(".dur"),
          page.locator(".session-list .sess .sub"),
          /**
           * **会话行右端那一格是相对时间**（2026-08-19）：`14h` / `2d`。
           * 它比 `.sub` 那个时刻更会变——夹具刚建的会话是「刚刚」，
           * 一分钟后就成了 `1m`。**外面世界的东西不进逐像素基线**，
           * 与 `.dur` / `.sub` 同一条理由。
           */
          page.locator(".session-list .sess-when"),
          // 用户提问时间来自真实发送时刻，不把墙上时钟写入视觉基线。
          page.locator(".turn-time"),
          /**
           * **摘要那一行里的「几个模型」来自 pi 的模型目录**，目录一更新它就变。
           * 和时钟是同一类：**外面世界的东西不进逐像素基线**。
           */
          page.locator(".svc-sum"),
          /**
           * **工具调用的「已跑 …」是秒表**（②-B · R2）。跑完之后那个数也不稳定——
           * 它是这台机器这一次真实花掉的时间。同一条理由：
           * **外面世界的东西不进逐像素基线**，否则它会把人训练成条件反射按 update。
           */
          page.locator(".tool-elapsed"),
          ...(screen.mask?.(page) ?? []),
        ],
        /**
         * **逐像素必须完全一致**（默认是 0.2 的色距容差）。
         *
         * 这个值是试出来的，不是拍的。验证过程记在这里，因为结论反直觉：
         *
         * | threshold | ΔRGB=(2,5,5) 的强调色漂移 | 描边浓度 8%→10% |
         * |---|---|---|
         * | 0.2（默认） | 全绿 —— 漏掉 | 全绿 —— 漏掉 |
         * | 0.02 | 全绿 —— **仍然漏掉** | 全绿 —— 仍然漏掉 |
         * | **0** | 4 条红 | 8 条红 |
         *
         * 也就是说**只要留任何色距容差，令牌的微小漂移就是看不见的**——
         * 而那恰恰是最该被自动抓住的一类回归：肉眼发现不了，改动却是真的。
         *
         * 敢用 0，前提是采集环境已经确定（`--force-color-profile=srgb`，见 fixtures）。
         * 在钉死色彩配置之前，0.02 就已经随机红一两张了。
         *
         * `maxDiffPixels: 100` 仍然留着：它兜的是"万一有几个像素抖"，
         * 而不是"允许颜色不一样"。两者不是一回事。
         */
        threshold: 0,
        maxDiffPixels: 100,
      })
    })
  }
}
