import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App.js"
import { ErrorBoundary } from "./ErrorBoundary.js"
import { loadTheme } from "./state/theme.js"
import { loadAccent } from "./state/accent.js"
import { loadBackground, chatBackground, settingsBackground } from "./state/background.js"
import { loadSidebar } from "./state/sidebar.js"
import { loadFileTree, loadRightDock } from "./state/right-dock.js"
import { loadSettingsSection } from "./state/view.js"
import { loadWorkStepMode } from "./state/work-steps.js"
import { loadChatSize } from "./state/chat-size.js"
import { loadLang } from "./i18n/index.js"
import { 装上补丢掉的抬起 } from "./mouse-stuck.js"
import { 装上输入诊断, 输入诊断开着吗 } from "./ime-trace.js"
import "./styles.css"
import "./workbench-surfaces.css"
import "./session-layout.css"
import "./preview-surfaces.css"
import "./agent-surfaces.css"
import "./research-surfaces.css"

/**
 * **在 createRoot 之前**读回主题并挂上类。
 *
 * 顺序是刻意的：晚一步就会先按亮色画一帧再跳成暗色。
 * 这也是把「跟随系统」放在 JS 里解析所付出的全部代价——
 * 换来的是 `tokens.css` 里只有一份暗色种子。
 */
loadTheme()
loadAccent()
loadBackground()
chatBackground.load()
settingsBackground.load()

/**
 * 侧栏的宽度与折叠**也在第一帧之前读回**（2026-08-13）。
 *
 * 同一条理由：晚一步就会先按 264 画一帧、再跳成人上次拖到的宽度。
 * 折叠状态更明显——**先闪一下侧栏再收掉**，那一下比不记住还难受。
 */
loadSidebar()

/**
 * 右侧坞的房客与宽度**同样在第一帧之前**（2026-08-17）。
 *
 * 与侧栏同一条：晚一步就会先按默认宽画一帧再跳。
 * **「开着没有」不在这里读**——它压根不持久化，
 * 每次打开应用坞都是关着的（那是这个窗口此刻的样子，不是一条偏好）。
 */
loadRightDock()
loadFileTree()

/**
 * 设置分类跟其它持久化偏好放在一起读（Task 2，2026-09-16）。
 *
 * 它不是「第一帧就看得见」那一类——`$view` 默认就是 `"conversation"`
 * 且不落盘，设置屏压根不在首帧上。放在这儿是因为**这里就是
 * 「渲染前读回持久化偏好」这件事唯一的家**，跟 `loadTheme` /
 * `loadSidebar` / `loadRightDock` 同一个理由：摆进某个组件的
 * `useEffect` 里就会跟首次渲染赛跑，谁先谁后不是我们说了算。
 */
loadSettingsSection()
loadWorkStepMode()
loadChatSize()

/**
 * **语言也在第一帧之前读回**（2026-08-13）。
 *
 * 与主题、侧栏同一条理由，只是后果更刺眼：晚一步就会先按英文画一整屏，
 * 再整屏跳成中文。
 */
loadLang()

/**
 * **补上丢掉的那一下 `mouseup`**（2026-09-08，见 `mouse-stuck.ts` 的文件头）。
 *
 * 装在这儿而不是某个组件里：它修的是一个**模块级全局**（贴底跟随那个库的），
 * 生命周期是「这个窗口活着」，不是「某个组件挂着」。
 */
装上补丢掉的抬起()

// 在页签排序、编辑器等组件处理事件前拦截落错位置的文件。
// 纯文本拖放和应用内排序不带 Files，继续交给原来的组件。
function cancelOutsideFileDrop(event: DragEvent) {
  if (!event.dataTransfer?.types.includes("Files")) return
  if (event.target instanceof Element && event.target.closest("[data-file-drop-target]")) return
  event.preventDefault()
  event.stopPropagation()
  event.dataTransfer.dropEffect = "none"
}
document.addEventListener("dragover", cancelOutsideFileDrop, true)
document.addEventListener("drop", cancelOutsideFileDrop, true)

/**
 * 输入法诊断（2026-09-08）——**默认不装**，见 `ime-trace.ts` 的文件头。
 * 开：控制台里 `localStorage.setItem("dawn.debug.ime","1")` 再刷新。
 */
if (输入诊断开着吗()) 装上输入诊断()

const root = document.getElementById("root")
if (!root) throw new Error("找不到 #root —— index.html 与入口不匹配")
createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
