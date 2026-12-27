/**
 * preload：渲染进程与主进程之间的唯一开口（Task 2.8 / 2.18）。
 *
 * 只暴露两样东西：
 *   - `window.dawn.invoke(operation, request)` —— 请求/响应
 *   - `window.dawn.onEvent(cb)` —— 只听主进程推来的会话事件
 *
 * **不暴露任何 node API、不暴露 ipcRenderer 本身**——
 * 暴露后者等于把整个 IPC 表面开给渲染进程，那正是 contextIsolation 要防的。
 *
 * `onEvent` 只挂 `on`，**不给渲染进程任何往事件通道发消息的能力**：
 * 这条通道是单向的，开一个反向口子等于把它变成第二个 invoke。
 */
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from "electron"

const CHANNEL = "dawn:workbench:invoke"
const EVENT_CHANNEL = "dawn:workbench:event"
const PICK_DIRECTORY = "dawn:shell:pick-directory"
const CAPTURE_PAGE = "dawn:shell:capture-page"
const ATTACH_SAVE = "dawn:shell:attach-save"
const ATTACH_USAGE = "dawn:shell:attach-usage"
const ATTACH_CLEAN = "dawn:shell:attach-clean"
const CLIPBOARD_FILES = "dawn:shell:clipboard-files"
const PICK_FILES = "dawn:shell:pick-files"
const IMAGE_THUMB = "dawn:shell:image-thumb"
const WEB_CONTROL = "dawn:web:control"
const WEB_STATE = "dawn:web:state"

let lastDragExport: string | undefined
ipcRenderer.on("dawn:drag-export", (_event, path: string) => { lastDragExport = path })

contextBridge.exposeInMainWorld("dawn", {
  cancelDragExport: () => ipcRenderer.send("dawn:cancel-drag-export"),
  isDragExport: (file: File) => !!lastDragExport && webUtils.getPathForFile(file) === lastDragExport,
  onboardingInstallationId: process.argv.find(arg => arg.startsWith("--dawn-onboarding-installation="))?.split("=")[1],
  invoke: (operation: string, request: unknown, requestId?: string) =>
    ipcRenderer.invoke(CHANNEL, operation, request, requestId),

  /**
   * 原生目录选择器。取消时得到 null——用户改主意不是错误。
   * `defaultPath` 是**起步的地方**（设置里那个默认工作目录）。
   */
  pickDirectory: (defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke(PICK_DIRECTORY, defaultPath),

  /**
   * 外部文件附件（2026-08-25，学自 dsh-paste-input）：发送那一刻落盘。
   * 字节走结构化克隆（剪贴板文件没有路径）；拖拽的文件用 `pathForFile` 拿真实路径走复制，不搬字节。
   */
  attachSave: (
    workspace: string,
    sessionId: string,
    files: { 名: string; 源路径?: string; 字节?: Uint8Array }[],
  ): Promise<{ 批次目录: string; 相对路径们: string[] }> =>
    ipcRenderer.invoke(ATTACH_SAVE, workspace, sessionId, files),
  attachUsage: (workspace: string, sessionId: string): Promise<{ 批次: number; 文件: number; 字节: number }> =>
    ipcRenderer.invoke(ATTACH_USAGE, workspace, sessionId),
  attachClean: (workspace: string, sessionId: string): Promise<{ 批次: number; 文件: number; 字节: number }> =>
    ipcRenderer.invoke(ATTACH_CLEAN, workspace, sessionId),

  /** 系统剪贴板里的文件路径（2026-08-25）：Finder ⌘C 后渲染进程拿不到 File 对象时的最后一层 */
  clipboardFiles: (): Promise<string[]> => ipcRenderer.invoke(CLIPBOARD_FILES),

  /** 取色器的一帧（2026-08-24）：当前窗口的截图与像素尺寸 */
  capturePage: (): Promise<{ dataUrl: string; width: number; height: number }> =>
    ipcRenderer.invoke(CAPTURE_PAGE),

  /**
   * 原生文件选择器（2026-08-13，作者要的那颗 `＋`）。**可以多选。**
   *
   * `kind` 决定对话框里的类型过滤——**那就是「上传图片 / 上传数据」
   * 与「上传文件」之间真正的区别**：它不声称我们对图片有什么特别能力，
   * 只是替你把浏览器里的噪声挡掉。
   *
   * 取消时返回空数组——用户改主意不是错误。
   */
  pickFiles: (kind: "any" | "image" | "data", defaultPath?: string): Promise<string[]> =>
    ipcRenderer.invoke(PICK_FILES, kind, defaultPath),

  /**
   * 网页预览那一格（批 1，2026-08-18）。
   *
   * **`onWebState` 只挂 `on`**，与 `onEvent` 同一条纪律：这条通道是单向的，
   * 开一个反向口子等于把它变成第二个 invoke。
   */
  web: {
    control: (cmd: unknown): Promise<unknown> => ipcRenderer.invoke(WEB_CONTROL, cmd),
    onState: (cb: (s: unknown) => void): (() => void) => {
      const h = (_e: IpcRendererEvent, s: unknown) => cb(s)
      ipcRenderer.on(WEB_STATE, h)
      return () => ipcRenderer.removeListener(WEB_STATE, h)
    },
  },

  /**
   * 一张图的**缩略图**，`data:` URL（2026-08-13）。
   *
   * **只给缩小过的那一份。** 界面要的是「让人看一眼确认没挑错」，
   * 而真正要送进模型的字节留在主进程——为了看一眼就把 20MB 搬过 IPC，
   * 是拿内存换一个本来不需要的拷贝。
   *
   * 读不出来返回 null：**缩略图出不来不该拦住发送**（那只是看不见预览，
   * 图本身还是好的）。
   */
  imageThumb: (path: string): Promise<string | null> =>
    ipcRenderer.invoke(IMAGE_THUMB, path),

  /**
   * 一个拖进来的 `File` 在磁盘上的路径（2026-08-13）。
   *
   * **拿得到路径，拖拽就能走和「＋ 挑文件」完全同一条路**——
   * 主进程读盘、按上限缩放。拿不到（从浏览器里拖来的图没有路径）就退回字节。
   *
   * 不这么做的话会出现一种很难解释的不一致：**同一张大图，用 ＋ 挑进来没事，
   * 拖进来却说太大**——因为字节那条路没有主进程那一步缩放。
   *
   * 只暴露这一个函数，**不暴露 `webUtils` 本身**：那上面还有别的东西，
   * 而这条边界的意义就在于「开多大的口子」。
   */
  pathForFile: (file: File): string => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ""
    }
  },

  onTrayNewTask: (cb: () => void) => {
    const listener = () => cb()
    ipcRenderer.on("dawn:tray-new-task", listener)
    return () => ipcRenderer.removeListener("dawn:tray-new-task", listener)
  },

  onEvent: (cb: (raw: unknown) => void) => {
    const listener = (_e: IpcRendererEvent, payload: unknown) => cb(payload)
    ipcRenderer.on(EVENT_CHANNEL, listener)
    // 返回退订函数：热重载与组件卸载都会走到这里，不退订就会越积越多
    return () => ipcRenderer.removeListener(EVENT_CHANNEL, listener)
  },
})

import { sendProject } from './literature-stream.js'
import { sendDockBytes } from '../protocol/dock-bytes.js'
import { callDock } from './literature-dock.js'
import type { DockDocument, DockRequest } from '../protocol/literature-window.js'
import { literatureChannels as literature, type LiteratureHost, type LiteratureReference } from '../protocol/literature-window.js'

function literaturePreferences() {
  try {
    return {
      theme: localStorage.getItem('dawn.global.theme'),
      lang: localStorage.getItem('dawn.global.lang'),
      accent: localStorage.getItem('dawn.global.accent'),
    }
  } catch { return null }
}

let project: { id: string; cancel(): void } | undefined
window.addEventListener('pagehide', () => project?.cancel())
function postDock(request: DockRequest, ports: MessagePort[]) {
  ipcRenderer.postMessage(literature.dock, { request, preferences: literaturePreferences() }, ports)
}

let dockPressure = false
ipcRenderer.on(literature.dockPressure, (_, high: boolean) => { dockPressure = high === true })
const literatureHost: LiteratureHost = {
  dockPressure: () => dockPressure,
  async openDockProject(source, pull) {
    if (project) throw Error('请等待当前项目文献传输完成')
    const { port1, port2 } = new MessageChannel()
    const stream = sendProject(port1, source.projectPapers.files.length, pull)
    const reply = callDock<string[]>(postDock, { op: 'project', source }, port2)
    const cancel = () => { reply.cancel(); stream.cancel() }
    project = { id: source.projectPapers.id, cancel }
    try {
      const [ids] = await Promise.all([reply.done, stream.done])
      return ids
    } finally {
      cancel()
      project = undefined
    }
  },
  async dockRead(paperId, textOnly = false, marks, accept) {
    const request = { op: 'read', paperId, textOnly, omitMarks: marks === 'omit' } as const
    return sendDockBytes(await callDock<DockDocument>(postDock, request).done, accept)
  },
  dockSave: mark => callDock<void>(postDock, { op: 'save', mark }).done,
  dockText: (paperId, page, text, origin, ocr, before) =>
    callDock<void>(postDock, { op: 'text', paperId, page, text, origin, ocr, before }).done,
  dockOcr: png => ipcRenderer.invoke(literature.ocr, png),
  setDockReading: reading => ipcRenderer.send(literature.dockReading, reading),
  setDockReview: (token, localSession) => ipcRenderer.send(literature.dockReview, token, localSession),
  onDockChanged(callback) {
    const listener = (_event: IpcRendererEvent, paperId: string) => callback(paperId)
    ipcRenderer.on(literature.dockChanged, listener)
    return () => { ipcRenderer.removeListener(literature.dockChanged, listener) }
  },
  reviewModel: reader => ipcRenderer.invoke(literature.reviewModel, reader),
  requestReview: (request, reader) => ipcRenderer.invoke(literature.requestReview, request, reader),
  cancelReview: id => ipcRenderer.invoke(literature.cancelReview, id),
  onModelsChanged: callback => {
    const listener = () => callback()
    ipcRenderer.on(literature.modelsChanged, listener)
    return () => { ipcRenderer.removeListener(literature.modelsChanged, listener) }
  },
  setModelContext: sessionId => ipcRenderer.invoke(literature.modelContext, sessionId),
  columns: id => ipcRenderer.invoke(literature.columns, id),
  setAnalysisBusy: busy => ipcRenderer.invoke(literature.analysisBusy, busy),
  async openProject(source, pull) {
    if (project) throw Error('请等待当前项目文献传输完成')
    const { port1, port2 } = new MessageChannel()
    const { done, cancel } = sendProject(port1, source.projectPapers.files.length, pull)
    project = { id: source.projectPapers.id, cancel }
    try {
      try {
        ipcRenderer.postMessage(literature.project, { source, preferences: literaturePreferences() }, [port2])
      } catch {
        cancel()
      }
      await done
    } finally {
      project = undefined
    }
  },
  cancelProject(id) {
    if (project?.id === id) project.cancel()
  },
  open: source => ipcRenderer.invoke(literature.open, source, literaturePreferences()),
  setTarget: (target, sessionId) => ipcRenderer.invoke(literature.target, target, sessionId),
  evidence: item => ipcRenderer.invoke(literature.evidence, item, literaturePreferences()),
  onActive(callback) {
    const listener = (_event: IpcRendererEvent, active: boolean) => callback(active)
    ipcRenderer.on(literature.active, listener)
    return () => { ipcRenderer.removeListener(literature.active, listener) }
  },
  onReceive(callback) {
    const listener = (_event: IpcRendererEvent, receipt: string, id: string, item: LiteratureReference) => {
      try {
        callback(id, item)
      } catch (error) {
        ipcRenderer.send(literature.delivered, receipt, error instanceof Error ? error.message : String(error))
        return
      }
      ipcRenderer.send(literature.delivered, receipt)
    }
    ipcRenderer.on(literature.send, listener)
    return () => { ipcRenderer.removeListener(literature.send, listener) }
  },
}
contextBridge.exposeInMainWorld('literatureHost', literatureHost)
