/**
 * Electron 主进程（Task 2.7）。
 *
 * **本文件只做两件事：开窗口、注册那一个 IPC 通道。**
 * 装配在 `wiring.ts`、派发在 `workbench/server.ts`、桥接逻辑在 `ipc.ts`——
 * 三者都不认识 Electron，因此都能单独测。这里剩下的部分正是「测不了、也不值得测」的那些。
 */
import { app, clipboard, Tray, Menu, nativeImage, BrowserWindow, dialog, ipcMain, Notification, safeStorage, shell } from "electron"
import { fileURLToPath } from "node:url"
import { extname, join, dirname } from "node:path"
import { attachLiteratureWindow } from "./literature-window.js"
import { createKernelActivity } from "./kernel-activity.js"
import { 迁旧数据 } from "./migrate-userdata.js"
import { createOnboardingInstallation } from "./onboarding-installation.js"
import { 合并PATH, 问PATH的命令 } from "./login-shell-path.js"
import { readFile } from "node:fs/promises"
import { appendFileSync, mkdirSync, statSync } from "node:fs"
import { execFile } from "node:child_process"
import { resizeImage } from "@earendil-works/pi-coding-agent"
import { IPC_CHANNEL, IPC_EVENT_CHANNEL, IPC_PICK_DIRECTORY, IPC_CAPTURE_PAGE, IPC_ATTACH_SAVE, IPC_ATTACH_USAGE, IPC_ATTACH_CLEAN, IPC_CLIPBOARD_FILES, IPC_WEB_CONTROL, IPC_WEB_STATE, createIpcHandler } from "./ipc.js"
import { 存附件, 附件用量of, 清附件 } from "../files/attachments.js"
import { 造网页预览, type 网页命令, type 网页预览 } from "./web-preview.js"
import { WORKBENCH_PROTOCOL_VERSION } from "../protocol/index.js"
import { 真通知出口, 假通知出口, 待回的段 } from "./desktop-notify.js"
import { createWorkbench, type Workbench } from "./wiring.js"
import { CredentialStore, defaultCredentialFile, readOnlyCredentials } from "./credentials.js"
import { 收凭证交接 } from "./credential-handoff.js"
import { 交接箱 } from "../update/交接.js"
import { 本机机器id } from "../update/机器id.js"
import { dockDesktop, withDragGesture } from "./dock-desktop.js"
import { 托盘图标 } from "./tray-icon.js"
import { CHILD_ENTRY } from "../subagent/protocol.js"
import { acquireDatabaseInstance } from "./single-instance.js"
import { installAppExitDiagnostics } from "./exit-diagnostics.js"
import { guardStandardPipes } from "./standard-pipes.js"
import { textContextMenuItems } from "./text-context-menu.js"

const exitDiagnostic=installAppExitDiagnostics(app,process.env.DAWN_ELECTRON_EXIT_DIAGNOSTICS_DIR)

let onboardingInstallation: ReturnType<typeof createOnboardingInstallation> | undefined

/**
 * 配置落在 `userData`，**不是 `process.cwd()`**。
 *
 * 打包后的桌面应用，cwd 是个任意目录（从 Finder 启动时通常是 `/`）。
 * 旧默认值意味着**全新安装必然找不到配置**，而 `loadRegistry` 缺文件会抛
 * ENOENT——结果是「装好了，打不开」，且没有任何可执行的提示。
 */
const CONFIG = process.env.DAWN_CONFIG ?? join(app.getPath("userData"), "providers.yaml")
const DB = process.env.DAWN_DB ?? join(app.getPath("userData"), "dawn.db")
/**
 * 没有任何项目时的默认工作区。
 *
 * **不要求先选文件夹**——claude code 与 codex 上来都不要求，DAWN 也不该要求。
 * 用户随时可以在侧栏打开自己的项目；这只是保证「打开就能说话」。
 */
/**
 * 默认项目的文件夹是 `~/DAWN/workspace`，**不是** `~/DAWN/scratch`（2026-08-28 真实 HOME 的全新演练抓的）：
 * scratch 是临时会话的根（wiring 里的 `scratchRoot`），两者同一条路径时，默认项目先占了它，
 * 第一段临时会话再往 `projects` 表插同一个 workspace → `UNIQUE constraint failed` → **全新机器上第一句话就失败**，
 * 界面只看到「操作 createTask 执行失败」。之前用临时 HOME 演练没抓到，是因为 Electron 的 home 不认 `$HOME`，两条路碰巧岔开了。
 * 已经装过的人不受影响：`ensureDefault` 见到任何非临时项目就不再建。
 */
const DEFAULT_WORKSPACE =
  process.env.DAWN_DEFAULT_WORKSPACE ?? join(app.getPath("home"), "DAWN", "workspace")
const DEV_URL = process.env.DAWN_DEV_SERVER
/**
 * mock 模式：pi 的 provider 被 models.json 重定向到本地假推理服务器。
 * 由 `scripts/dev-mock.mjs` 设置。**整条真链路照跑，只有模型是假的。**
 */
const MODELS_JSON = process.env.DAWN_MODELS_JSON
/**
 * **凭证守卫的关闭是独立开关**（审查 debug G7)。此前它搭在 `DAWN_MODELS_JSON` 上——
 * 而那个变量的正当用途不止 mock:生产里也可能拿它覆盖模型目录/端点,一旦那样做,凭证守卫就
 * 悄无声息地消失了。拆开:只有 mock / e2e 显式设这个标志时才跳过守卫,给个模型目录不再顺手关掉它。
 */
const SKIP_CREDENTIAL_GATE = process.env.DAWN_SKIP_CREDENTIAL_GATE === "1"
/**
 * 临时会话的目录根（2026-08-11）。**e2e 必须覆盖它**——
 * 不覆盖的话，跑一次测试就会往开发机的 `~/DAWN/scratch` 里建目录。
 * 与 `DAWN_CONFIG` / `DAWN_DB` 是同一套惯例。
 */
const SCRATCH_ROOT = process.env.DAWN_SCRATCH_ROOT
/**
 * 去哪找外部 CLI 自己的配置（①-C）。**只为测试隔离而存在**——
 * 与 `DAWN_CONFIG` / `DAWN_DB` 是同一套惯例：e2e 指向隔离目录，
 * 否则它会去读开发机真实的 `~/.codex`，而夹具的第一条原则是
 * 「每个用例一套全新的目录」。
 */
const CLI_HOME = process.env.DAWN_CLI_HOME
/** 全局技能目录（skills-manage，2026-08-21）。e2e 用它隔离——此前一直指着开发机真实的 `~/DAWN/skills` */
const SKILLS_DIR = process.env.DAWN_SKILLS_DIR
/** 全局记忆根。与 `DAWN_SKILLS_DIR` 同一套惯例:e2e/mock 指向隔离目录 */
const MEMORIES_DIR = process.env.DAWN_MEMORIES_DIR
/** 全局子 agent 目录（2026-08-22）。e2e 用它隔离 */
const AGENTS_DIR_ENV = process.env.DAWN_AGENTS_DIR

/**
 * 用假服务器代替真 SSH（②-B · R3）。**mock 模式与 e2e 用。**
 *
 * 与 `DAWN_CONFIG` / `DAWN_DB` 是同一套惯例：**默认是真的**，
 * 要假的必须显式说。反过来（默认假、真的要显式开）会让某次忘了设的运行
 * 悄悄连到一台不存在的机器上，而界面会说「连上了」。
 */
const FAKE_SSH = process.env.DAWN_FAKE_SSH === "1"

/**
 * **不要把窗口显示出来**（e2e 用，2026-08-11）。
 *
 * 默认当然是显示——**要藏必须显式说**，与 `DAWN_FAKE_SSH` 同一套惯例：
 * 反过来会让某次忘了设的正常启动变成一个看不见的应用。
 */
const 隐藏窗口 = process.env.DAWN_HIDE_WINDOW === "1"
/**
 * **Windows 上不设 AUMID，toast 一条都出不来**（桌面通知，2026-09-27）。值与 `electron-builder.yml` 的 `appId` 一致——
 * 安装器建的开始菜单快捷方式带的就是它，两边对不上系统也不认。要在第一条通知之前设，放在模块顶层。
 */
if (process.platform === "win32") app.setAppUserModelId("science.dawn.app")

/**
 * **启动日志**（2026-08-28，Windows 上「双击完全没反应」之后加的）。
 *
 * 一个桌面应用打不开时，用户能给的全部信息就是「没反应」。要让这句话变成证据，
 * 应用得在窗口出现之前就留下脚印：文件在 userData 下的 `startup.log`
 * （mac `~/Library/Application Support/dawn-science/`、Windows `%APPDATA%\dawn-science\`、Linux `~/.config/dawn-science/`）。
 * 写不进去就算了——日志绝不能成为新的打不开的理由。
 */
const 启动日志路径 = join(app.getPath("userData"), "startup.log")

/**
 * 这个 `.app` 在哪儿（macOS）。`exe` 是 `X.app/Contents/MacOS/X`，上溯三级。
 * **开发时（没打包）没有 `.app`**，返回 undefined——那时本来也换不了包。
 */
/**
 * 我们自己的版本号。
 *
 * **不能用 `app.getVersion()`**：打包版里它读的是包内 `package.json`（对），
 * 但 `electron dist/electron/main.js` 这么跑时它回的是 **Electron 自己的版本**
 * （2026-09-06 实测 `43.3.0`）——「有没有新版」在开发与 e2e 里会全判反，
 * 而且是安静地判反。构建时钉进来的那份两种跑法都对（`build-electron.mjs` 的 define）。
 */
declare const __APP_VERSION__: string
function 我们的版本(): string {
  return typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : app.getVersion()
}

function mac的app路径(): string | undefined {
  if (!app.isPackaged) return undefined
  const exe = app.getPath("exe")
  const i = exe.indexOf(".app/")
  return i === -1 ? undefined : exe.slice(0, i + 4)
}
function 启动日志(行: string): void {
  try {
    mkdirSync(dirname(启动日志路径), { recursive: true })
    // 只增不删会一直长：超过 1 MB 就从头来（上一份没人会再看）
    try {
      if (statSync(启动日志路径).size > 1024 * 1024) appendFileSync(启动日志路径, "", { flag: "w" })
    } catch {
      /* 还没有这个文件 */
    }
    appendFileSync(启动日志路径, `${new Date().toISOString()} ${行}\n`)
  } catch {
    /* 见上 */
  }
}
guardStandardPipes(process.stdout, process.stderr, stream => 启动日志(`启动器的 ${stream} 管道已关闭，继续使用文件日志`))
启动日志(`主进程模块已加载 · ${process.platform}/${process.arch} · electron ${process.versions.electron} · packaged=${app.isPackaged} · exe=${process.execPath}`)
// 必须在迁移、打开数据库和启动对账之前；第二实例不能写第一实例的状态。
if (!acquireDatabaseInstance(app, DB)) {
  启动日志("已有实例使用此数据库，本次退出")
  app.exit(0)
}
app.on("second-instance", () => { if (app.isReady()) 显示主窗口() })
/**
 * 主进程没接住的异常：Electron 默认会弹框，但 ESM 里 whenReady 之前抛的不一定弹——自己兜一层，先写日志再弹。
 *
 * **窗口出来之前弹完必须退出**（2026-09-01，首启审计的 C20）：装了这个监听器之后 Node 就不再替我们结束进程，
 * 之前的版本弹完框就掉了下去——主进程半死不活地留在那里（窗口没出、Dock 图标在、下次双击「没反应」），
 * 用户看到的正是我们最怕的那句「双击没反应」。写日志排第一，弹框在其后：弹框抛了日志也已经在了。
 *
 * **窗口出来之后只弹不退**（2026-09-01 终审改的）：C20 的第一版无条件 `app.exit(1)`，而工作台就在主进程里跑——
 * 任何一个没挂 `error` 监听器的 EventEmitter（pty、ssh、内核子进程）都会落到这里，一次就把人聊到一半的应用杀掉；
 * 而且 `app.exit` 绕过 `will-quit`，zeromq 收不了摊，下一次启动会因为那次 SIGABRT 变慢。
 * 分界线是主窗口 `did-finish-load`（不是 `show`：`DAWN_HIDE_WINDOW` 下窗口永远不 show，但页面照样加载）——
 * 在此之前没有什么值得体面收摊的东西，退掉才是对的；在此之后应用是活的，和 C20 之前一样记日志、弹框、继续活。
 * `unhandledRejection` 不在这里：Electron 主进程对它只警告不抛（2026-09-01 实测），不会进这个监听器。
 */
let 主窗口已加载 = false
let 正在处理未接住的异常 = false
process.on("uncaughtException", (e) => {
  const msg = e instanceof Error ? (e.stack ?? e.message) : String(e)
  启动日志(`未接住的异常${主窗口已加载 ? "（窗口已出，继续运行）" : "（窗口未出，退出）"}：${msg}`)
  // 处理过程中再抛一次（比如 dialog 本身炸了，或模态框开着时另一个 emitter 也炸了）会重入：
  // 启动期第二次直接退，别再弹第二个框、别再进死循环；运行期只记日志——第二个框叠在第一个上没人看得懂
  if (正在处理未接住的异常) {
    if (!主窗口已加载) app.exit(1)
    return
  }
  正在处理未接住的异常 = true
  try {
    dialog.showErrorBox(主窗口已加载 ? "DAWN 内部错误" : "DAWN 启动失败", `${msg}\n\n日志：${启动日志路径}`)
  } catch {
    /* dialog 在 ready 之前可能不可用 */
  }
  if (!主窗口已加载) return app.exit(1)
  正在处理未接住的异常 = false
})

/**
 * 写权租约的 TTL（秒）。**默认 300**，e2e 调小它来验过期那条路——
 * 按默认值验一次要等五分钟，那种测试没人会跑。
 */
const LEASE_TTL = Number(process.env.DAWN_LEASE_TTL ?? "") || undefined
/**
 * pi 压缩时「保留最近多少 token」（2026-09-27，测试旋钮，与 `DAWN_LEASE_TTL` 同一个路子）。
 * pi 默认 2 万：两三句话的对话「没有可压缩的」，手动压缩在 dev:mock 与 e2e 里永远演不出来。真实运行不设，照 pi 的默认。
 */
const COMPACT_KEEP_RECENT = Number(process.env.DAWN_COMPACT_KEEP_RECENT_TOKENS ?? "") || undefined

let workbench: Workbench | undefined
const kernelActivity = createKernelActivity()

let 托盘: Tray | undefined
let 正在退出 = false
app.on("before-quit", () => { 正在退出 = true })
// Window order may change when the separate paper reader receives focus.
// Route tray actions, notifications and all privileged IPC explicitly.
let 主窗口: BrowserWindow | undefined
const workbenchHandle: typeof ipcMain.handle = (channel, listener) => {
  ipcMain.handle(channel, (event, ...args) => {
    if (!主窗口 || 主窗口.isDestroyed() || event.sender !== 主窗口.webContents ||
        event.senderFrame !== 主窗口.webContents.mainFrame) throw Error("请在主工作台操作")
    return listener(event, ...args)
  })
}
function 显示主窗口(): BrowserWindow | undefined {
  let win = 主窗口
  if (!win) { createWindow(); win = 主窗口 }
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus() }
  return win
}
function 创建托盘(): void {
  if (隐藏窗口 && process.env.DAWN_TEST_TRAY !== "1") return
  // 内嵌 PNG，打包版无需依赖外置资源路径；macOS 模板图标随菜单栏主题变色。
  const 图 = nativeImage.createFromDataURL(托盘图标).resize({ width: process.platform === "darwin" ? 18 : 32, height: process.platform === "darwin" ? 18 : 32 })
  if (process.platform === "darwin") 图.setTemplateImage(true)
  托盘 = new Tray(图)
  托盘.setToolTip("DAWN Science")
  const 菜单 = Menu.buildFromTemplate([
    { label: "显示主窗口", click: () => { 显示主窗口() } },
    { label: "新建会话", click: () => { 显示主窗口()?.webContents.send("dawn:tray-new-task") } },
    { type: "separator" },
    { label: "退出 DAWN Science", click: () => app.quit() },
  ])
  托盘.on("right-click", () => 托盘?.popUpContextMenu(菜单))
  托盘.on("click", () => {
    const win = 主窗口
    if (win?.isVisible() && !win.isMinimized()) win.hide()
    else 显示主窗口()
  })
}

function createWindow(): void {
  启动日志("开窗口")
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    /**
     * **测试时不要弹出来**（2026-08-11，作者提）。
     *
     * 作者：*「我们每次测试的时候，能不能不弹出 Electron，因为每次测试都要
     * 弹出来，导致我什么都干不了。测试是应该做的，但是也要不影响我做其他的事情。」*
     *
     * 他是对的：一套要跑四分钟、期间抢走十几次焦点的测试，**代价会转嫁成
     * 「那就少跑几次」**——而那正是这三条准入规则最怕的结局。
     *
     * `show: false` 的窗口**仍然在渲染**（Chromium 照常合成），
     * 所以 Playwright 驱动得动、截图也照样出得来。
     * 但要显式关掉后台节流：不关的话，隐藏窗口里的 `requestAnimationFrame`
     * 会被降频，**视觉基线那十张会拍到一半的动画**。
     */
    show: !隐藏窗口,
    // 窗口标题栏留给 Rho 那种自绘顶栏（46px），但 ①-B 先用系统标题栏，不做无谓的自绘
    webPreferences: {
      preload: join(import.meta.dirname, "preload.cjs"),
      additionalArguments: onboardingInstallation ? [`--dawn-onboarding-installation=${onboardingInstallation.id}`] : [],
      // 渲染进程不给 node 能力：它只经 IPC 的单一入口取数（AgentDeck 的「不靠开洞」）
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      // 隐藏窗口不该被降频——见上面 `show` 那段
      backgroundThrottling: false,
    },
  })

  主窗口 = win
  win.once("closed", () => { if (主窗口 === win) 主窗口 = undefined })
  attachLiteratureWindow(win, {
    kernelActivity,
    canSyncZotero: write => workbench?.canSyncZotero(write) ?? false,
    devURL: DEV_URL, hidden: 隐藏窗口, catalogRoot: dirname(CONFIG),
    localWorkspace: sessionId => {
      const session = workbench?.sessions.get(sessionId)
      if (!session || session.connectionId || !session.projectId) return undefined
      return session.workspace
    },
    search: async (source, query, doi, signal) => {
      await 后端建好了
      signal.throwIfAborted()
      if (!workbench) throw Error("文献检索未就绪")
      return workbench.searchLiterature(source, query, doi, signal)
    },
    models: async (sessionId, choice) => {
      await 后端建好了
      if (!workbench) throw Error(启动失败 || "文献模型未就绪")
      return workbench.literatureModels(sessionId, choice)
    },
    ask: async (prompt, target, signal, media) => {
      await 后端建好了
      signal.throwIfAborted()
      if (!workbench) throw Error(启动失败 || "文献模型未就绪")
      return workbench.askLiterature(prompt, target, signal, media)
    },
  })

  win.webContents.on("context-menu", (_event, params) => {
    const items = textContextMenuItems(params)
    if (items.length === 0) return
    Menu.buildFromTemplate(items).popup({ window: win, x: params.x, y: params.y })
  })

  /**
   * 页面加载完 = 启动期结束（见 `uncaughtException` 那段）。挂在窗口自己的 webContents 上而不是 app 级事件：
   * app 级的 `web-contents-created` 在这之前早就发过了（钥匙串预热第一版就挂错过那儿，从没触发过）。
   * `activate` 再开的窗口也会走到这里——那时早已是 true，再置一次无害。
   */
  win.webContents.once("did-finish-load", () => {
    主窗口已加载 = true
  })

  /**
   * 事件中枢 → 这个窗口。
   *
   * **2026-08-11：窗口now先于后端创建**（见 `后端建好了` 那段注释），
   * 所以这里可能还没有 workbench。那时先记下这个窗口，
   * 等后端建好再接——**漏接的表现是「界面永远收不到 agent 的回复」**，
   * 而且不报错，正是最难查的那一类。
   */
  接上事件流(win)

  /**
   * **外链去系统浏览器，不在应用里新开一个裸窗口**（2026-08-18）。
   *
   * ## 修之前是什么样（探针实测，不是推断）
   *
   * `markdown.tsx` 把消息里的链接渲染成 `<a target="_blank">`，注释写着
   * *「外链在桌面应用里点开应当去系统浏览器」*——**而代码没有做这件事**。
   * 没有 `setWindowOpenHandler` 时 Electron 的默认动作是 `allow`，
   * 于是点一下就**多出一个 Electron 窗口**（探针量到：窗口数 1 → 2），
   * 里面是那个网站，**没有地址栏、没有后退**——人看不出自己在哪儿。
   *
   * 那个窗口本身不是提权（`sandbox: true` / `nodeIntegration: false` /
   * `contextIsolation: true`，探针一并读出来了），但它是一个
   * **没有任何 chrome 的浏览器窗口**，这不是我们要给的东西。
   *
   * ## 只放 http(s) 出去
   *
   * `shell.openExternal` 会把 `file:` 交给系统去打开——那等于绕过
   * `files/access.ts` 那道路径守卫。**其余协议一律拒，并说出口**（规格 7.5）。
   *
   * ## e2e 里不真的去开浏览器
   *
   * `DAWN_NO_EXTERNAL` 给了就只记账不打开——否则每跑一次 e2e
   * 就往作者脸上弹十几个浏览器标签页，那与 `show: false` 是同一个理由。
   */
  const 放外面开 = (raw: string): boolean => {
    let u: URL
    try {
      u = new URL(raw)
    } catch {
      console.error(`[外链] 不是一个地址，没打开：${raw.slice(0, 120)}`)
      return false
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      // **说出口**：静默不动会让人以为「点了没反应 = 坏了」
      console.error(`[外链] 只放 http(s) 去系统浏览器，拒绝了：${u.protocol}//…`)
      return false
    }
    if (process.env.DAWN_NO_EXTERNAL) {
      console.log(`[外链] DAWN_NO_EXTERNAL：本该交给系统浏览器 → ${u.href}`)
      return true
    }
    void shell.openExternal(u.href)
    return true
  }

  /**
   * 网页预览那一格（批 1，2026-08-18）。**懒建**——没人打开过网页那一格时
   * 一个 web contents 都不起。窗口关掉时跟着销毁，否则它会拽着一个
   * 渲染进程不放（那正是「关了窗口进程还在」的经典来源）。
   */
  let 网页: 网页预览 | undefined
  /**
   * 下载落到设置里那个目录（批 3）。
   *
   * **`will-download` 是同步的**，那时来不及去问后端，所以这里存一份。
   * 每收到一条网页命令就顺手刷新——**一次下载之前必然先有过一条命令**
   * （至少是 `open`），所以这份缓存不会是空的。
   * 取不到就留 `undefined`，交给 Electron 自己的默认——**不猜一个路径**。
   */
  let 下载目录: string | undefined
  const 刷下载目录 = () => {
    void ipcDispatch?.("getDownloadDir", {})
      .then((r) => {
        const p = (r as { data?: { path?: string } }).data?.path
        if (typeof p === "string" && p) 下载目录 = p
      })
      .catch(() => {
        /** 问不到就用 Electron 的默认。**不猜** */
      })
  }
  const 网页的 = (): 网页预览 =>
    (网页 ??= 造网页预览(
      win,
      (状态) => {
        if (!win.isDestroyed()) win.webContents.send(IPC_WEB_STATE, 状态)
      },
      /**
       * **永远给得出一个落点**：配置还没读到时用与 workbench 同一个兜底
       * （`DAWN_DOWNLOADS` 或系统下载目录）。返回 `undefined` 的话，
       * Electron 会弹一个原生保存对话框——那是我们完全没设计过的模态框。
       */
      () => 下载目录 ?? process.env.DAWN_DOWNLOADS ?? app.getPath("downloads"),
      /**
       * **下载落一条 Run**（批 4，作者选的乙）。
       *
       * 这不是「主进程能往账本里写东西」那条通用的路——`记一次网页下载`
       * 是一个**名字写死、形状写死**的函数，与 `openPath` / `trashItem`
       * 反方向的同一条缝。理由写在 `wiring.ts` 那个方法的注释里。
       */
      (入) => workbench?.记一次网页下载(入),
    ))
  // **先移除再注册**（审查 debug G1）:这个 handler 在 createWindow 内,而 macOS 上
  // 关掉主窗口后点 Dock 图标会 `activate → createWindow()` 第二次——重复 `handle` 同一
  // channel 会抛「second handler」,抛点在这里、后面的 setWindowOpenHandler / will-navigate /
  // loadFile 全在它之后 → 新窗口既没内容也没导航守卫,主进程还吃一个未捕获异常。
  // removeHandler 对未注册的 channel 是空操作,安全幂等。
  ipcMain.removeHandler(IPC_WEB_CONTROL)
  workbenchHandle(IPC_WEB_CONTROL, async (_e, cmd: 网页命令) => {
    刷下载目录()
    return 网页的().控制(cmd)
  })
  /**
   * **窗口要关、或者应用要退，都得先把它拆掉。**
   *
   * 一个还活着的 `WebContentsView` 会把应用拽住不放——症状是
   * *「Tearing down "dawn" exceeded the test timeout」*
   * （批 1 当场撞到；`will-quit` 那段注释里记着同一症状的另一个原因）。
   * **挂 `close` 而不是 `closed`**：后者触发时窗口已经销毁，那时再去
   * `removeChildView` 就晚了。
   */
  const 拆掉网页 = () => {
    try {
      网页?.销毁()
    } catch (e) {
      console.error("[网页预览] 拆的时候出错（不拦退出）：", e)
    }
    网页 = undefined
  }
  win.on("close", (event) => {
    if (托盘 && !正在退出) { event.preventDefault(); win.hide(); return }
    拆掉网页()
  })
  app.on("before-quit", 拆掉网页)

  win.webContents.setWindowOpenHandler(({ url }) => {
    放外面开(url)
    // **一律 deny**：要么已经交给系统浏览器了，要么它本来就不该开
    return { action: "deny" }
  })

  /**
   * **主窗口不许被导航走。**
   *
   * 一个 `<a>` 不带 `target` 时点下去会就地导航——那会把整个应用
   * **换成一个网页**，而且回不来（我们没有后退按钮）。
   * 自家那份 `dist/ui/index.html` 例外。
   */
  win.webContents.on("will-navigate", (e, url) => {
    if (url.startsWith("file://") && url.includes("/dist/ui/")) return
    e.preventDefault()
    console.error(`[导航拦截] 主窗口不许被导航走：${url.slice(0, 120)}`)
    放外面开(url)
  })

  // **渲染进程的报错必须能被看见。**
  // 此前它们只进 devtools，而 devtools 默认不开——于是「界面死了但主进程一切正常」
  // 这种最难查的情况，终端上一个字都没有。规格 7.5：失败必须出声。
  win.webContents.on("console-message", (e) => {
    if (e.level === "warning" || e.level === "error") {
      console.error(`[渲染进程] ${e.sourceId}:${e.lineNumber} ${e.message}`)
    }
  })
  win.webContents.on("render-process-gone", (_e, details) => {
    console.error(`[渲染进程崩溃] ${details.reason}（exitCode=${details.exitCode}）`)
  })
  win.webContents.on("did-fail-load", (_e, code, desc, url) => {
    console.error(`[页面加载失败] ${desc}（${code}）${url}`)
  })
  win.webContents.on("preload-error", (_e, path, err) => {
    console.error(`[preload 出错] ${path}:`, err)
  })

  // 这里曾有一个 `DAWN_PROBE` 调试块，用 `executeJavaScript` 往渲染进程里注入
  // 任意脚本。它在 R2/R5 与本次令牌验证中都起了作用，但**留在生产代码里不合适**：
  // 一个由环境变量开关的任意代码执行入口，无论怎么解释都是个洞。
  // 一次性的验证应当用一次性的手段，长期的验证应当是 Playwright e2e（Task 3.10）。

  if (DEV_URL) void win.loadURL(DEV_URL)
  else void win.loadFile(join(import.meta.dirname, "../ui/index.html"))
}

/**
 * 后端建好了没有（2026-08-11）。
 *
 * ## 它修的是一个只在负载高时露头的缺陷
 *
 * 此前顺序是：`createWorkbench()`（同步：迁移、加载配置、启动对账）
 * → 注册 IPC → `createWindow()`。也就是说**后端没建完就一个窗口都没有**。
 *
 * 于是有两种情况会变成「什么都不发生」：
 *   1. 后端建得慢（e2e 全量跑时，旁边有真 Python/R 内核在抢 CPU）——
 *      Playwright 的 `firstWindow` 等 30 秒等不到窗口
 *   2. 后端**抛错**——那时会弹一个 `showErrorBox` 模态框，
 *      而模态框是阻塞的，**窗口永远不会出现，终端上也一个字都没有**
 *
 * 今天这条挂起出现了十几次，每次都只能靠「单独重跑就好」糊过去。
 *
 * **现在窗口先开。** IPC 的处理器立刻注册，但它先 `await` 这个 promise——
 * 渲染进程于是只是**等**，而不是撞上「没有这个处理器」然后进重试状态机。
 */
let 后端就绪: () => void
const 后端建好了 = new Promise<void>((r) => {
  后端就绪 = r
})
/** 后端没建起来的原因。**握手时原样交给界面**，而不是让人对着一个空窗口猜 */
let 启动失败: string | undefined
/** 协议分发器。**建好后端才有**，所以上面那个 handler 要先等 */
let ipcDispatch: ReturnType<typeof createIpcHandler> | undefined

/** 还没接上事件流的窗口。**后端建好之后补接** */
const 待接的窗口 = new Set<BrowserWindow>()

/**
 * 把事件中枢接到一个窗口上。**后端还没建好就先记下**。
 *
 * **销毁后要停手**：往已销毁的 webContents 发送会抛，
 * 而这条路径在关窗时必然发生（PTY 还在吐字节）。
 */
function 接上事件流(win: BrowserWindow): void {
  if (!workbench) {
    待接的窗口.add(win)
    win.on("closed", () => 待接的窗口.delete(win))
    return
  }
  const offRunOverview = workbench.events.onRunOverviewChange((event) => {
    if (win.isDestroyed()) return
    win.webContents.send(IPC_EVENT_CHANNEL, event)
  })
  const off = workbench.events.onUpdate((event) => {
    if (win.isDestroyed()) return
    win.webContents.send(IPC_EVENT_CHANNEL, event)
  })
  /**
   * 远端连接状态（②-B · R3）。**同一条 IPC 通道，另一种载荷。**
   *
   * schema 是分开的（`RemoteUpdate` 没有 `sessionId`），传输共用一条——
   * 再开一条通道就要在 preload 上再挖一个口，而那条通道是单向的、
   * 挖一个就多一处要守的边界。渲染进程按形状分派。
   */
  const offRemote = workbench.onRemoteState((u) => {
    if (win.isDestroyed()) return
    win.webContents.send(IPC_EVENT_CHANNEL, {
      workbenchProtocolVersion: WORKBENCH_PROTOCOL_VERSION,
      ...u,
    })
  })
  /**
   * 服务器名单变了（远程内核，2026-09-03）。**同一条通道，第三种载荷**——
   * 理由与上面那条一样：再挖一条单向通道就多一处要守的边界。
   * 载荷里不带记录本身，只是一句「去重拉一次 `listConnections`」。
   */
  /**
   * 更新的进度（2026-09-06）。**同一条通道，第四种载荷**——
   * 理由与上面两条一样：再挖一条单向通道就多一处要守的边界。
   */
  const offUpdate = workbench.onUpdatePush((回执) => {
    if (win.isDestroyed()) return
    win.webContents.send(IPC_EVENT_CHANNEL, {
      workbenchProtocolVersion: WORKBENCH_PROTOCOL_VERSION,
      update: 回执.状态,
      自动检查: 回执.自动检查,
    })
  })

  const offTerminalSSH = workbench.onTerminalSSH((terminalId, name) => {
    if (!win.isDestroyed()) win.webContents.send(IPC_EVENT_CHANNEL, {
      workbenchProtocolVersion: WORKBENCH_PROTOCOL_VERSION, terminalSSH: {terminalId, name},
    })
  })
  const offRemoteList = workbench.onRemoteListChanged(() => {
    if (win.isDestroyed()) return
    win.webContents.send(IPC_EVENT_CHANNEL, {
      workbenchProtocolVersion: WORKBENCH_PROTOCOL_VERSION,
      remoteList: "changed",
    })
  })
  win.on("closed", () => {
    off()
    offRunOverview()
    offRemote()
    offRemoteList()
    offTerminalSSH()
    offUpdate()
  })
}

/**
 * 打包版首启迁旧数据（打包 spec §4）：开发版的 `userData` 叫 `Electron/`，打包版叫 `DAWN Science/`。
 * 只在**真打包**且**没有任何 `DAWN_*` 指定路径**时做——e2e / dev:mock 全走环境变量那条，不会碰到。
 */
function 打包版首启迁移(): void {
  if (!app.isPackaged) return
  if (process.env.DAWN_DB || process.env.DAWN_CONFIG) return
  const 新 = app.getPath("userData")
  const 旧 = join(dirname(新), "Electron")
  try {
    const r = 迁旧数据(旧, 新)
    if (r.做了) console.log(`[首启] 已从旧目录迁入：${r.拷了.join("、")}（${旧} → ${新}）`)
  } catch (e) {
    // 迁不动不许拦启动：说一声，用户至少能开一个空的
    console.error(`[首启] 旧数据迁不过来（${旧} → ${新}）：${e instanceof Error ? e.message : String(e)}`)
  }
}

/**
 * **把用户终端里的 PATH 补进来**（2026-08-28 全新机器审出的）。
 *
 * 从 Finder / Dock 起的 Electron 拿到的是 launchd 的 PATH（`/usr/bin:/bin:/usr/sbin:/sbin`），
 * homebrew / nvm / npm 全局 bin / conda 全不在——于是用户终端里能跑的 `claude`、`codex`、`git`
 * 在这里一律 ENOENT，而默认配置里恰好只有 claude / codex 两个 agent。
 * 问登录 shell 一次（异步、5 秒超时、失败就算了），把结果并进 `process.env.PATH`；后面所有 spawn 都继承它。
 * Windows 不需要：GUI 与终端拿的是同一份系统 PATH。
 */
function 补登录shell的PATH(): void {
  if (process.platform === "win32") return
  const shell = process.env.SHELL || "/bin/bash"
  // 命令与解析都在 login-shell-path.ts（2026-09-01）：fish 的 $PATH 是列表，老的 `echo 前缀$PATH` 会把前缀
  // 分发到每个元素，旧解析把那一整行当成「1 段」并进了 PATH 还写日志说成功。现在两枚哨兵夹一行、逐段验。
  execFile(shell, ["-lc", 问PATH的命令(shell)], { timeout: 5_000, encoding: "utf8" }, (err, stdout) => {
    // csh/tcsh 不收 `-lc`、shell 不存在、5 秒没回——都走这里；日志里能看到是哪个 shell 怎么拒的
    if (err) return 启动日志(`登录 shell 的 PATH 没拿到（${shell}）：${err.message.split("\n")[0]}`)
    const r = 合并PATH(stdout, process.env.PATH ?? "")
    if (r.段.length === 0) return 启动日志(`登录 shell 的 PATH 没并进来（${shell}）：${r.问题}`)
    process.env.PATH = r.合并后
    // 弃掉了几段也要说：少并的那一段正好是用户装 claude 的地方时，这行就是线索
    启动日志(`PATH 已并入登录 shell 的：${r.段.length} 段（${shell}）${r.问题 ? `；${r.问题}` : ""}`)
  })
}

app.whenReady().then(() => {
  启动日志("app ready")
  补登录shell的PATH()
  打包版首启迁移()
  if (app.isPackaged) {
    const portable = process.platform === "win32" ? process.env.PORTABLE_EXECUTABLE_FILE : undefined
    const image = process.platform === "linux" ? process.env.APPIMAGE : undefined
    const exe = portable ?? image ?? app.getPath("exe")
    const bundle = process.platform === "darwin" ? mac的app路径() : undefined
    onboardingInstallation = createOnboardingInstallation({
      appVersion: app.getVersion(),
      stateFile: join(app.getPath("userData"), "onboarding-installation.json"),
      identityPaths: portable || image ? [exe] : [...(bundle ? [bundle] : []), exe, join(app.getAppPath(), "package.json")],
      installMarkerFile: process.platform === "win32" && !portable ? join(dirname(exe), ".dawn-onboarding-install-id") : undefined,
      log: message => 启动日志(`首次引导：${message}`),
    })
  }
  /**
   * **连 Dock 图标也不要跳**（e2e 用，2026-08-11）。
   *
   * 窗口藏起来了，但 macOS 的 Dock 上仍然会蹦出一个图标并抢一次注意力——
   * 一套测试跑下来蹦十几次。作者要的是「测试不影响我做别的事」，
   * 那就得连这一下也没有。
   */
  if (隐藏窗口) app.dock?.hide()
  /**
   * **先开窗口，再建后端。**
   *
   * 顺序反过来的代价见上面那段注释：后端慢或炸的时候，
   * 用户（和测试）看到的是**没有窗口**——最难查的一种失败。
   */
  createWindow()
  创建托盘()
  app.on("activate", () => {
    if (!隐藏窗口) 显示主窗口()
    else if (!主窗口) createWindow()
  })

  /**
   * IPC 立刻注册，但**每一次调用先等后端**。
   *
   * 这样渲染进程的第一次握手只是慢一点，而不是失败——
   * 失败会让它进「重试三次然后放弃」的状态机，
   * 而那个状态机是为「后端真的挂了」准备的，不是为「后端还在启动」。
   */
  let 第一次IPC = true
  let 记耗时的调用 = 20
  const dispatch = async (operation: unknown, request: unknown, requestId?: string) => {
    if (第一次IPC) {
      第一次IPC = false
      const t = Date.now()
      启动日志(`第一次 IPC 到达（${String(operation)}）`)
      await 后端建好了
      启动日志(`第一次 IPC 等后端 ${Date.now() - t} ms`)
    } else await 后端建好了
    if (启动失败) throw new Error(启动失败)
    // 启动阶段前 20 次调用记耗时——首启慢在哪一步，日志要能说出来（2026-08-28）
    if (记耗时的调用 > 0) {
      记耗时的调用--
      const t = Date.now()
      const done = (r: unknown) => {
        const ms = Date.now() - t
        if (ms > 200) 启动日志(`IPC ${String(operation)} 用了 ${ms} ms`)
        return r
      }
      return ipcDispatch!(operation, request, requestId ? { requestId } : {}).then(done, (e) => { done(undefined); throw e })
    }
    return ipcDispatch!(operation, request, requestId ? { requestId } : {})
  }
  workbenchHandle(IPC_CHANNEL, (event, operation: unknown, request: unknown, requestId?: string) => {
    if (operation === "manageBrowserEntry" && (request as { command?: { action?: unknown } } | null)?.command?.action === "dragOut")
      return withDragGesture(event.sender, () => dispatch(operation, request, requestId))
    if (operation === "runInKernel") return kernelActivity.track(() => dispatch(operation, request, requestId))
    return dispatch(operation, request, requestId)
  })

  // 凭证由 app 管：加密交给 OS（macOS Keychain / DPAPI / libsecret）
  const 凭证库 = new CredentialStore({
    file: defaultCredentialFile(app.getPath("userData")),
    safeStorage,
    // 解不开 / 明文落盘这类事，stderr 在打包版里没人看得到——进 startup.log（2026-08-28）
    onInsecure: (m) => {
      console.error(`[credentials] ${m}`)
      启动日志(`凭证：${m}`)
    },
  })
  /**
   * **钥匙串预热**（2026-08-28 全新机器演练）：第一次进钥匙串在未签名包上要 5–60 秒（securityd 重核 700 MB 的身份），
   * 主线程同步。已经把它从启动路径挪走了；但完全不预热的话这几十秒会落在人按「保存」那一下。
   * 首帧之后 2 秒——人还在读向导——悄悄问一次并记住，之后的「保存」就是瞬时的。写进 startup.log，慢了能看见。
   */
  // 时机：页面加载完再等 5 秒——界面的启动请求在头 2 秒内发完；2 秒就预热的话那 7 秒正好压在这批请求上，
  // 窗口又空白到 8 秒（第一版就是这样）。挂在 ready 后的下一次 did-finish-load 上。
  // 挂在主窗口自己的 did-finish-load 上（app 级的 web-contents-created 在这之前早就发过了——第一版挂那儿，从没触发过）
  /**
   * 上一版交过来的凭证（规格 U5）。**接在钥匙串预热之后，不在启动路径上**——
   * 重新加密要进钥匙串，而钥匙串在未签名包上第一次进要 5–60 秒（2026-08-28 那次空白）。
   */
  const 交接 = new 交接箱({
    文件: join(app.getPath("userData"), "handoff.json"),
    盐文件: join(app.getPath("userData"), ".handoff-salt"),
    机器id: 本机机器id,
    出声: (m) => 启动日志(`更新交接：${m}`),
  })
  主窗口?.webContents.once("did-finish-load", () => {
    {
      setTimeout(() => {
        const t = Date.now()
        try {
          const ok = 凭证库.warm()
          启动日志(`钥匙串预热 · 加密${ok ? "可用" : "不可用"} · ${Date.now() - t} ms`)
        } catch (e) {
          启动日志(`钥匙串预热失败 · ${Date.now() - t} ms · ${e instanceof Error ? e.message : String(e)}`)
        }
        收凭证交接(凭证库, 交接, 启动日志)
      }, 5_000).unref?.()
    }
  })
  const 装配起点 = Date.now()
  启动日志("后端装配开始")
  try {
    /**
     * 点了一条桌面通知（2026-09-27）：窗口回到最前，再告诉界面「回到哪段」（事件通道第五种载荷）。
     * **隐藏窗口的 e2e 里不 show**——与 `DAWN_HIDE_WINDOW` 同一个理由：测试不许抢作者的焦点。界面照样收到、照样切段。
     */
    const 待回 = 待回的段()
    const 点了通知 = (sessionId: string | undefined): void => {
      // **先记下，再推**（2026-09-28）：推只是「醒一醒」，界面醒来拉 `takePendingOpenSession`；
      // 没人听的时候（窗口是这一下点出来的、页面在重载、app 还在启动）界面在 ready 且名单取回之后自己来拉
      待回.记(sessionId)
      const win = 主窗口
      if (!win || win.isDestroyed()) {
        // macOS 关掉窗口后 app 还活着：点通知不许**什么都不发生**（2026-09-28 审查）——开一个窗口；
        // 切段不在这里推：新页面此刻还没挂监听（它等 ready），推了也是丢。界面起来会来拉上面记下的那段
        if (隐藏窗口) return
        createWindow()
        return
      }
      if (!隐藏窗口) {
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
        if (process.platform === "darwin") app.focus({ steal: true })
      }
      if (sessionId) win.webContents.send(IPC_EVENT_CHANNEL, { workbenchProtocolVersion: WORKBENCH_PROTOCOL_VERSION, openSession: sessionId })
    }
    /** `DAWN_FAKE_NOTIFY=1`：e2e 与 dev:mock 共用的假出口（准入规则 1）；与 `DAWN_FAKE_SSH` 同一套惯例。假的「点」走同一个 `点了通知`，所以也记 `待回` */
    const 桌面出口 =
      process.env.DAWN_FAKE_NOTIFY === "1"
        ? 假通知出口({ 点了: 点了通知, log: (l) => console.error(l) })
        : 真通知出口({
            Notification,
            app,
            窗口: () => 主窗口,
            平台: process.platform,
            缺省语言: () => (/^zh\b/i.test(app.getLocale()) ? "zh" : "en"),
            点了: 点了通知,
            log: (l) => console.error(l),
          })
    const 假的前台 = "前台" in 桌面出口 ? () => (桌面出口 as { 前台(): boolean | undefined }).前台() : () => undefined
    workbench = createWorkbench({
      onLocalPythonActivity: kernelActivity.localPython,
      sessionDiagnostic: 启动日志,
      configPath: CONFIG,
      dbPath: DB,
      // 凭证由 app 管：加密交给 OS（macOS Keychain / DPAPI / libsecret）
      credentials: process.env.DAWN_CREDENTIAL_SOURCE
        ? readOnlyCredentials(new CredentialStore({ file: process.env.DAWN_CREDENTIAL_SOURCE, safeStorage }))
        : 凭证库,
      desktopCli: {
        entry: join(import.meta.dirname, '../cli/main.js'), executable: process.execPath,
        descriptor: CLI_HOME ? join(CLI_HOME, 'desktop.json')
          : app.isPackaged ? join(app.getPath('userData'), 'runtime', 'desktop.json') : join(import.meta.dirname, '../cli/desktop.json'),
      },
      defaultWorkspace: DEFAULT_WORKSPACE,
      // **只有主进程碰得到 shell**。路径的合法性在后端已经校验过了
      dockDesktop,
      openPath: (p: string) => shell.openPath(p),
      /**
       * 扔进废纸篓（批 5，2026-08-17）。**与 `openPath` 同一条注入缝。**
       *
       * 本地删除**可恢复**，远端只有 `unlink`（没了就是没了）——
       * 这个差别一路带到按钮文案上。
       */
      trashItem: (p: string) => shell.trashItem(p),
      // 远程助理与桌面通知：人在电脑前（窗口在前台）就不推。假出口拨了「前台」时以它为准（e2e 的窗口永远藏着）
      isForeground: () => 假的前台() ?? BrowserWindow.getFocusedWindow() === 主窗口,
      desktopNotify: 桌面出口,
      takePendingOpenSession: () => 待回.取(),
      /**
       * 系统的下载目录（批 4a，2026-08-17）。
       *
       * **只有主进程问得到 `app.getPath`**，而这正是不在别处按平台拼路径的理由：
       * `~/Downloads` 与 `%USERPROFILE%\\Downloads` 会坏在别人机器上，
       * 而且跟不上用户改过的系统设置。
       */
      /**
       * **e2e 要能把它指到隔离目录里**（`DAWN_DOWNLOADS`）——
       * 不然测试会往开发者真实的 `~/Downloads` 里落文件。
       * 与 `DAWN_DEFAULT_WORKSPACE` 那几条同一个机制。
       */
      downloadsDir: process.env.DAWN_DOWNLOADS ?? app.getPath("downloads"),
      /**
       * 应用内更新（2026-09-06，规格 `2026-09-06-应用内更新-design.md`）。
       *
       * **版本号从 `app.getVersion()` 来**——它读的是包里的
       * `Contents/Resources/app/package.json`（2026-09-06 在真的 0.0.2 包上量过），
       * 所以不需要在构建时另注入一份。
       *
       * `.app` 的路径由 `exe` 上溯三级（`X.app/Contents/MacOS/X`）：
       * **应用在哪儿就换哪儿**，不假定 `/Applications`（规格 U3 纪律 2）。
       */
      更新: {
        当前版本: 我们的版本(),
        状态文件: join(app.getPath("userData"), "update.json"),
        下载目录: join(app.getPath("userData"), "update"),
        记: (话) => 启动日志(`更新：${话}`),
        /**
         * 换包前把凭证交给下一版（规格 U5）。**这是最后一个还解得开的瞬间。**
         */
        交接: (到版本) => {
          const 条目 = 凭证库.导出明文()
          if (!Object.keys(条目).length) {
            启动日志("更新交接：没有解得开的凭证，不用交接")
            return
          }
          交接.写({ 条目, 从: 我们的版本(), 到: 到版本 })
        },
        /**
         * 换完包重启。**`relaunch` 要在 `exit` 之前**——它只是登记一句
         * 「退出后再起一个我」，真正的退出还得自己做。
         */
        重启: () => {
          onboardingInstallation?.adoptAutomaticUpdate()
          app.relaunch()
          app.exit(0)
        },
        ...(() => {
          const p = process.platform === "darwin" ? mac的app路径() : undefined
          return p ? { 应用路径: p } : {}
        })(),
      },
      /**
       * 子 agent 入口就打在主进程 bundle 旁边（`dist/electron/`）。
       *
       * **路径在这里算，不在 wiring 里算**——`import.meta.dirname` 只有这里
       * 指向构建产物目录；wiring 是纯逻辑，不该知道构建布局。
       * 文件名从协议模块取，与 `build-electron.mjs` 的 outfile 是同一个常量。
       */
      subagentChildEntry: join(import.meta.dirname, CHILD_ENTRY),
      /**
       * 我们那台 MCP 服务器（B1 路线 B，2026-08-17）。
       * 与上面同一条理由：`import.meta.dirname` 只有这里算得准
       * （构建时拷到了 `dist/electron/` 旁边）。
       */
      dawnMcpEntry: join(import.meta.dirname, "dawn-mcp-server.mjs"),
      /**
       * **自带技能的位置**（S20，2026-08-15）。与上面同一条理由：
       * `import.meta.dirname` 只有这里算得准。构建时拷到了 `dist/skills`。
       */
      builtinSkillsDir: join(import.meta.dirname, "..", "skills"),
      /** 自带的子 agent 同一条理由（2026-08-22）。构建时拷到了 `dist/agents` */
      builtinAgentsDir: join(import.meta.dirname, "..", "agents"),
      ...(AGENTS_DIR_ENV ? { agentsDir: AGENTS_DIR_ENV } : {}),
      ...(CLI_HOME ? { cliHome: CLI_HOME } : {}),
      ...(SKILLS_DIR ? { skillsDir: SKILLS_DIR } : {}),
      ...(MEMORIES_DIR ? { memoriesDir: MEMORIES_DIR } : {}),
      ...(MODELS_JSON ? { modelsPath: MODELS_JSON } : {}),
      ...(SKIP_CREDENTIAL_GATE ? { skipCredentialGate: true } : {}),
      ...(SCRATCH_ROOT ? { scratchRoot: SCRATCH_ROOT } : {}),
      ...(FAKE_SSH ? { fakeSsh: true } : {}),
      ...(LEASE_TTL ? { leaseTtlSeconds: LEASE_TTL } : {}),
      ...(COMPACT_KEEP_RECENT ? { compactKeepRecentTokens: COMPACT_KEEP_RECENT } : {}),
      onInternalError: (op, err) => {
        console.error(`[workbench] ${op} 失败:`, err)
        // 打包版没有终端，stderr 谁也看不到；界面上只有「执行失败」四个字——原因要落在 startup.log（2026-08-28 全新演练抓的）
        启动日志(`操作 ${op} 失败：${err instanceof Error ? (err.stack ?? err.message).split("\n").slice(0, 3).join(" | ") : String(err)}`)
      },
    })
    启动日志(`后端装配完成 · ${Date.now() - 装配起点} ms`)
    if (workbench.reconciled > 0) {
      console.error(`[启动对账] 修正了 ${workbench.reconciled} 条残留会话记录`)
    }
  } catch (err) {
    /**
     * 配置错误必须让人看见（规格 7.5 无静默回退）。**三条路一起走**：
     *   1. stderr——e2e 与 `npm run app` 的终端上看得见（此前一个字都没有）
     *   2. 握手时把这句话交给界面——窗口已经开着，它能显示原因
     *   3. 模态框——给真人看的
     *
     * **顺序要紧**：模态框是阻塞的，它必须排在最后，
     * 而且必须在窗口已经存在之后。此前它排在窗口之前，
     * 于是一次启动失败的表现是「窗口永远不出现」。
     */
    const message = err instanceof Error ? err.message : String(err)
    启动失败 = message
    启动日志(`后端装配失败：${message}（配置文件：${CONFIG}）`)
    console.error(`[启动失败] ${message}（配置文件：${CONFIG}）`)
    后端就绪()
    dialog.showErrorBox("DAWN 启动失败", `${message}\n\n配置文件：${CONFIG}`)
    app.exit(1)
    return
  }

  ipcDispatch = createIpcHandler(workbench.server)

  /**
   * 取色器的一帧（2026-08-24）：截**自己的窗口**用 `capturePage`——
   * 不走 desktopCapturer，那条在 macOS 上要「屏幕录制」权限，而我们只取自己页面上的颜色。
   */
  workbenchHandle(IPC_CAPTURE_PAGE, async (e) => {
    const img = await e.sender.capturePage()
    const size = img.getSize()
    return { dataUrl: img.toDataURL(), width: size.width, height: size.height }
  })

  // 外部文件附件（2026-08-25）：发送才落盘；逻辑住在 src/files/attachments.ts
  workbenchHandle(IPC_ATTACH_SAVE, (_e, 工作区: string, sessionId: string, 文件们: { 名: string; 源路径?: string; 字节?: Uint8Array }[]) =>
    存附件(工作区, sessionId, 文件们.map((f) => ({ 名: f.名, 源路径: f.源路径, 字节: f.字节 ? new Uint8Array(f.字节) : undefined }))),
  )
  workbenchHandle(IPC_ATTACH_USAGE, (_e, 工作区: string, sessionId: string) => 附件用量of(工作区, sessionId))
  workbenchHandle(IPC_ATTACH_CLEAN, (_e, 工作区: string, sessionId: string) => 清附件(工作区, sessionId))

  /**
   * 系统剪贴板里的文件路径（2026-08-25）：Finder ⌘C 之后渲染进程的 `clipboardData.files`
   * 常是空的、只有一段文件名文本——真路径住在 pasteboard 的私有格式里，只有主进程读得到。
   * macOS 先试多文件的 NSFilenamesPboardType（plist），再试单文件的 public.file-url。
   */
  workbenchHandle(IPC_CLIPBOARD_FILES, () => {
    try {
      if (process.platform === "darwin") {
        const plist = clipboard.read("NSFilenamesPboardType")
        if (plist) {
          const 些 = [...plist.matchAll(/<string>([^<]*)<\/string>/g)].map((m) =>
            m[1]!.replaceAll("&amp;", "&").replaceAll("&lt;", "<").replaceAll("&gt;", ">"),
          )
          if (些.length > 0) return 些
        }
        const u = clipboard.read("public.file-url")
        if (u) return [fileURLToPath(u.trim())]
      } else if (process.platform === "win32") {
        const buf = clipboard.readBuffer("FileNameW")
        if (buf.length > 0) return [buf.toString("ucs2").replace(/\0+$/, "")]
      }
    } catch (e) {
      console.error("[剪贴板] 读文件路径失败：", e)
    }
    return []
  })

  // 选目录走独立窄通道：它要用 dialog，而协议服务端必须能在 node 下测
  workbenchHandle(IPC_PICK_DIRECTORY, async (e, defaultPath?: string) => {
    /**
     * **e2e 的注入点**（2026-08-12，与 `DAWN_LEASE_TTL` 同一个路子）。
     *
     * 原生目录选择器是系统模态框——**Playwright 驱动不了它**。
     * 没有这个口子，凡是「选个文件夹」开头的路径就只能绕过界面直接打 IPC，
     * 而那样验的是后端，不是**用户真正点的那条路**。
     *
     * 只在环境变量给了值时生效，真实运行里这一行永远不成立。
     */
    const 注入的 = process.env.DAWN_PICK_DIRECTORY
    if (注入的) return 注入的
    const owner = BrowserWindow.fromWebContents(e.sender)
    /**
     * **从默认工作目录起步**（2026-08-12，作者要的那个设置的第二个用处）。
     * 不给就交给系统决定——**不猜一个**。
     */
    const opts = {
      properties: ["openDirectory" as const, "createDirectory" as const],
      ...(defaultPath ? { defaultPath } : {}),
    }
    const r = owner
      ? await dialog.showOpenDialog(owner, opts)
      : await dialog.showOpenDialog(opts)
    // 取消返回 null，不报错——用户改主意不是错误
    return r.canceled ? null : (r.filePaths[0] ?? null)
  })

  /**
   * 原生文件选择器（2026-08-13，作者要的那颗 `＋`）。
   *
   * 与目录选择器同一副做法，包括那个 e2e 注入点——
   * **系统模态框 Playwright 驱动不了**，没有它就只能绕过界面直接打 IPC，
   * 而那样验的是后端，不是用户真正点的那条路。
   *
   * 多选：`multiSelections`。取消返回空数组，**不是 null**——
   * 调用点拿到的永远是一个数组，少一处判空就少一处漏判。
   */
  workbenchHandle("dawn:shell:pick-files", async (e, kind: string, defaultPath?: string) => {
    const 注入的 = process.env.DAWN_PICK_FILES
    if (注入的) return 注入的.split(",").filter(Boolean)
    const owner = BrowserWindow.fromWebContents(e.sender)
    /**
     * 类型过滤。**它是「上传图片 / 上传数据」目前真实的区别**——
     * 替人把文件浏览器里的噪声挡掉，仅此而已。
     * **每一档都留一条「所有文件」的退路**：过滤器猜错了扩展名时，
     * 人得能自己绕过去。
     */
    const 过滤: Record<string, { name: string; extensions: string[] }[]> = {
      image: [
        { name: "图片", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "svg"] },
        { name: "所有文件", extensions: ["*"] },
      ],
      data: [
        {
          name: "数据",
          extensions: ["csv", "tsv", "xlsx", "xls", "json", "jsonl", "parquet", "feather",
                       "dta", "sav", "h5", "hdf5", "nc", "rds", "rdata", "txt"],
        },
        { name: "所有文件", extensions: ["*"] },
      ],
    }
    const opts = {
      properties: ["openFile" as const, "multiSelections" as const],
      ...(过滤[kind] ? { filters: 过滤[kind] } : {}),
      ...(defaultPath ? { defaultPath } : {}),
    }
    const r = owner
      ? await dialog.showOpenDialog(owner, opts)
      : await dialog.showOpenDialog(opts)
    return r.canceled ? [] : r.filePaths
  })

  /**
   * 一张图的缩略图（2026-08-13，作者给了一张 Codex 的截图：
   * 它把附件画成**图本身的缩略图**，不是一行文件名）。
   *
   * **缩到 320px 再回**：界面只是要让人确认「我挑的是这张」。
   * 真正送进模型的那份字节由 `writeToSession` 那条路在这一侧读，
   * **不经过渲染进程**——两条路各取所需，谁都不多搬一次。
   *
   * **失败返回 null，不抛**：缩略图出不来只是看不见预览，
   * 图本身还是好的，不该因此拦住发送。
   */
  /**
   * 扩展名 → MIME。**与 `workbench/backend.ts` 里那张表是同一件事**，
   * 但这两层不共享模块（一个是 Electron 壳，一个是后端内核），
   * 而**为了一张八行的表去建一条跨层依赖，代价比重复它更大**。
   *
   * 真正的判据在后端那一份：这里认不出来只是不给预览，
   * 而那边认不出来会**拒绝发送**——两处不一致时，坏的方向是「预览没有、
   * 但发得出去」，那是可以接受的一侧。
   */
  const 猜图片类型 = (p: string): string | undefined =>
    ({
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".gif": "image/gif",
      ".webp": "image/webp",
      ".bmp": "image/bmp",
      ".tif": "image/tiff",
      ".tiff": "image/tiff",
    })[extname(p).toLowerCase()]

  workbenchHandle("dawn:shell:image-thumb", async (_e, path: string) => {
    try {
      const bytes = await readFile(path)
      const mime = 猜图片类型(path)
      if (!mime) return null
      const r = await resizeImage(bytes, mime, { maxWidth: 320, maxHeight: 320 })
      if (r) return `data:${r.mimeType};base64,${r.data}`
      /**
       * **缩不动就原样给**（Photon/WASM 起不来时 `resizeImage` 返回 null）。
       * 小图这条路完全够用，而大图在这儿最多是多占一点内存——
       * 比「预览整个不见了」强。
       */
      return `data:${mime};base64,${bytes.toString("base64")}`
    } catch {
      return null
    }
  })

  /**
   * 后端就位：**先补接事件流，再放行 IPC**。
   *
   * 顺序反过来的话，界面可能在事件流接上之前就发出第一句话——
   * 那一轮的回复会全部丢掉，而屏幕上只是「没有回复」。
   */
  for (const win of 待接的窗口) 接上事件流(win)
  待接的窗口.clear()
  后端就绪()
  启动日志("whenReady 处理完，后端就绪")
})

app.on("window-all-closed", () => {
  if (!托盘 && process.platform !== "darwin") app.quit()
})

/**
 * 关停顺序是正式代码（Phase 0 通则 ②）。
 *
 * **2026-08-11：退出前要等会话真的停掉。**
 *
 * 内核会话背后是 zeromq 的 socket，**带着未关闭的 socket 退出，
 * native 析构会抛 `Napi::Error`——JS 接不住，整个进程 SIGABRT**。
 * 崩溃的代价不在本次退出（反正要退），而在**下一次启动**：
 * macOS 的崩溃上报会把它拖慢好几秒，e2e 那边的表现就是
 * `firstWindow: Timeout 30000ms`——一笔挂了两天、每次都只能「重跑一遍」的账。
 *
 * 所以拦下这次退出、异步收摊、再真的退。**收摊有上限**（见 `closeAsync`）：
 * 一个停不下来的内核不该让「关掉应用」变成「关不掉」。
 */
let 正在收摊 = false
app.on("will-quit", (e) => {
  exitDiagnostic('shutdown-check')
  if (正在收摊 || !workbench) return
  /**
   * **活跃子任务、本地 PTY、内核会话和目录传输需要等待收尾。**
   *
   * 第一版无条件走异步收摊，结果每一次退出都多花上一秒——
   * e2e 那边 155 条用例一下子从 5 分钟变成 22 分钟，
   * 还有几条直接报 `Tearing down "dawn" exceeded the test timeout`。
   * 仅有活跃资源时等待，空闲退出仍走同步路径。
   */
  if (!workbench.needsGracefulShutdown()) {
    exitDiagnostic('shutdown-sync-start')
    workbench.close()
    exitDiagnostic('shutdown-sync-complete')
    return
  }
  正在收摊 = true
  e.preventDefault()
  /**
   * **硬兜底**：收摊本身也可能卡住（一个不肯死的内核）。
   * 那时也要退——「关不掉的应用」比「退出时少关一个 socket」严重得多。
   */
  exitDiagnostic('shutdown-async-start')
  const 兜底 = setTimeout(() => {exitDiagnostic('shutdown-fallback-fired');app.exit(0)}, 4000)
  void workbench
    .closeAsync(undefined,state=>exitDiagnostic(state==='drained'?'shutdown-drained':state==='deadline'?'shutdown-drain-timeout':'shutdown-drain-failed'))
    .then(()=>exitDiagnostic('shutdown-async-complete'))
    .catch((err: unknown) => {exitDiagnostic('shutdown-async-failed');console.error("[退出] 收摊时出错：", err)})
    .finally(() => {
      clearTimeout(兜底)
      app.exit(0)
    })
})
