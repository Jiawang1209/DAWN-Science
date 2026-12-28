import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { BrowserWindow, dialog, Menu, type IpcMainInvokeEvent } from 'electron'
import { inspectStudyDataset } from '../files/literature-import.js'
import { PdfOcrService } from '../files/image-ocr.js'
import { literatureChannels as channels, type LiteratureTarget, type StudyDataset } from '../protocol/literature-window.js'
import { textContextMenuItems } from './text-context-menu.js'
import {
  analysisExcerpt,
  checkLiteraturePrompt,
  literatureCrops,
  literatureDock,
  dockPaperId,
  literatureOpen,
  literaturePreferences,
  literatureDelivery,
  literatureReview,
  literatureTarget,
} from './literature-safety.js'

import type { LiteratureReport, LiteratureSource } from '../literature/model.js'
import { approvedLiteratureModel, modelLabel } from './literature-models.js'
import type { LiteratureModel, LiteratureModels, LiteratureMedia } from '../protocol/literature-window.js'
import { dockLifetime } from './literature-dock.js'
import type { createKernelActivity } from './kernel-activity.js'
import { LiteratureSources } from './literature-sources.js'

import { ZoteroSession, readZoteroCredential } from './literature-zotero.js'

interface Options {
  kernelActivity: ReturnType<typeof createKernelActivity>
  canSyncZotero(write:boolean):boolean
  localWorkspace(sessionId: string): string | undefined
  catalogRoot: string
  search(source: LiteratureSource, query: string, doi: boolean, signal: AbortSignal): Promise<LiteratureReport>
  devURL: string | undefined
  hidden: boolean
  models(sessionId: string | null, choice?: unknown): Promise<LiteratureModels>
  ask(prompt: string, target: LiteratureModel, signal: AbortSignal, media?: LiteratureMedia): Promise<string>
}

/** Bind each capability to the receiving window's own main frame. No
 * workbench event subscriptions or shell preload in the study window. */
export function attachLiteratureWindow(host: BrowserWindow, options: Options) {
  const ipc = host.webContents.ipc
  let dockJobs = new AbortController()
  let reading = false
  let lifetime: ReturnType<typeof dockLifetime> | undefined
  let dockReview: { id: string; session: string; controller: AbortController } | undefined
  let dockOcr: PdfOcrService | undefined
  let study: BrowserWindow | undefined
  let loading: Promise<void> | undefined
  let target: LiteratureTarget | null = null
  let localSession: string | undefined
  let pressure = false
  function setPressure(high: boolean) {
    if (pressure === high) return
    pressure = high
    if (!host.isDestroyed()) host.webContents.send(channels.dockPressure, high)
  }
  const analysis = options.kernelActivity.bind((busy, kernelRunning, high) => {
    setPressure(high)
    if (study && !study.isDestroyed()) study.webContents.send(channels.analysisBusy, busy, kernelRunning, high)
  })
  let modelSession: string | null = null
  let contextEpoch = 0
  let pickColumns: ((parent: BrowserWindow, id: unknown) => Promise<StudyDataset | null>) | undefined
  const receipts = new Map<string, (error?: string) => void>()

  function checkHost(event: IpcMainInvokeEvent) {
    if (host.isDestroyed() || event.senderFrame !== host.webContents.mainFrame) throw Error('请从主窗口打开文献模式')
  }

  let picking = false
  async function chooseColumns(parent: BrowserWindow, current: () => string | undefined, signal: AbortSignal) {
    const sessionId = current()
    const root = sessionId && options.localWorkspace(sessionId)
    if (!sessionId || !root) throw Error('请先在主窗口选择本地项目会话')
    const verify = () => {
      signal.throwIfAborted()
      if (current() !== sessionId || options.localWorkspace(sessionId) !== root)
        throw Error('目标会话已变化，请重新选择数据')
    }
    if (picking) throw Error('请先完成本次选择')
    picking = true
    try {
      const result = await dialog.showOpenDialog(parent, {
        title: '从当前项目选择数据，仅读取列名和统计概览',
        properties: ['openFile', 'noResolveAliases'],
        defaultPath: root,
        filters: [{ name: 'CSV / TSV / Excel', extensions: ['csv', 'tsv', 'xlsx'] }],
      })
      verify()
      const path = result.filePaths[0]
      if (result.canceled || !path) return null
      const profile = await inspectStudyDataset(root, path, signal).catch((error) => {
        // Never return OS paths or cell content in resolver/Excel errors.
        if (/^(请选择当前项目内|请确认首行为|数据概览支持)/.test(error.message)) throw error
        throw Error('无法读取数据，请选择 UTF-8 CSV、TSV 或首个工作表有效的 XLSX')
      })
      verify()
      return profile
    } finally {
      picking = false
    }
  }

  function open(preferences: unknown, dockOnly = false) {
    if (study) {
      if (!dockOnly) lifetime!.promote()
      return study
    }
    const parsed = literaturePreferences.safeParse(preferences)
    const win = new BrowserWindow({
      title: 'DAWN Science · 文献',
      width: 1420,
      height: 930,
      minWidth: 800,
      minHeight: 580,
      show: false,
      webPreferences: {
        preload: join(import.meta.dirname, 'literature-preload.cjs'),
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        partition: 'persist:dawn-literature',
        backgroundThrottling: !options.hidden,
        additionalArguments: parsed.success ? ['--dawn-study-preferences=' + JSON.stringify(parsed.data)] : [],
      },
    })
    study = win
    const service = dockLifetime(() => {
      if (study === win && !win.isDestroyed() && !win.isVisible()) win.destroy()
    })
    lifetime = service
    if (!dockOnly) service.promote()
    else service.reading(reading)
    const contents = win.webContents
    const ocr = new PdfOcrService(undefined, () => undefined)
    const newSources = () =>
      new LiteratureSources(options.catalogRoot, async () => {
        const { filePaths, canceled } = await dialog.showOpenDialog(win, {
          properties: ['openFile'],
          filters: [{ name: 'Zotero SQLite', extensions: ['sqlite'] }],
        })
        return canceled ? undefined : filePaths[0]
      })
    let jobs = new AbortController()
    let sources = newSources()
    let searching: AbortSignal | undefined
    let request: AbortController | undefined
    const zotero=new ZoteroSession({
      access:options.canSyncZotero,
      confirmDesktop:async()=>{
        const result=await dialog.showMessageBox(win,{
          type:'question',message:'从正在运行的 Zotero 读取本机期刊题录？',
          detail:'仅连接 127.0.0.1:23119，最多读取 5,000 条个人库期刊记录。不会获取附件或笔记、发送密钥、写入 Zotero 或自动加入 DAWN。',
          buttons:['取消','读取本机题录'],defaultId:0,cancelId:0,noLink:true
        })
        return result.response===1
      },
      pick:async()=>{
        const result=await dialog.showOpenDialog(win,{
          title:'读取 Zotero 个人题录，选择仅含 Zotero API 密钥的文本，将用于 api.zotero.org',
          properties:['openFile','noResolveAliases'],filters:[{name:'Zotero API key',extensions:['txt']}]
        })
        const path=result.filePaths[0]
        if(result.canceled||!path)return
        return readZoteroCredential(path)
      },
      confirm:async({message,detail})=>{
        const result=await dialog.showMessageBox(win,{
          type:'warning',message,detail,buttons:['取消','确认写入 Zotero'],defaultId:0,cancelId:0,noLink:true
        })
        return result.response===1
      }
    })
    const imports = new Set<string>()
    const cancelPage = () => {
      if (imports.size && !contents.isDestroyed()) contents.setBackgroundThrottling(!options.hidden)
      imports.clear()
      zotero.disconnect()
      jobs.abort()
      request?.abort()
      request = undefined
      searching = undefined
    }
    const check = (event: IpcMainInvokeEvent) => {
      if (win.isDestroyed() || study !== win || event.senderFrame !== contents.mainFrame)
        throw Error('请在文献窗口中操作')
    }
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (event) => event.preventDefault())
    contents.on('will-redirect', (event) => event.preventDefault())
    contents.on('context-menu', (_event, params) => {
      const items = textContextMenuItems(params)
      if (items.length) Menu.buildFromTemplate(items).popup({ window: win, x: params.x, y: params.y })
    })
    contents.on('render-process-gone', () => {
      if (!win.isDestroyed()) win.destroy()
    })
    // Reload replaces the renderer but preserves its webContents. Drop all
    // old document capabilities before any scripts run in the new document.
    let firstPage = true
    contents.on('did-navigate', () => {
      // Requests queued during the first load belong to this new document.
      if (!firstPage) service.reload()
      firstPage = false
      cancelPage()
      sources = newSources()
      jobs = new AbortController()
      for (const receipt of receipts.values()) receipt('文献窗口已重载')
    })
    contents.on('did-finish-load', () => {
      if (!host.isDestroyed()) host.webContents.send(channels.active, true)
      contents.send(channels.target, target)
      analysis.connect()
    })
    win.once('closed', () => {
      service.dispose()
      cancelPage()
      if (study !== win) return
      analysis.disconnect()
      setPressure(false)
      lifetime = undefined
      for (const receipt of receipts.values()) receipt('文献窗口已关闭')
      pickColumns = undefined
      study = undefined
      modelSession = null
      contextEpoch++
      target = null
      localSession = undefined
      loading = undefined
      if (!host.isDestroyed()) host.webContents.send(channels.active, false)
    })
    pickColumns = (parent, id) => chooseColumns(
      parent,
      () => target && target.id === id && !target.remote ? localSession : undefined,
      jobs.signal,
    )
    contents.ipc.on(channels.dockSettled, (event, ticket: unknown) => {
      if (win.isDestroyed() || study !== win || event.senderFrame !== contents.mainFrame) return
      if (typeof ticket === 'number') service.finish(ticket)
    })
    // A hidden browser can clamp a zero-delay timer to one second per PDF
    // page. Keep cooperative yields responsive during an explicit import, and
    // restore idle throttling on completion, cancellation or a reload.
    contents.ipc.on(channels.dockImport, (event, id: unknown, busy: unknown) => {
      if (options.hidden || win.isDestroyed() || study !== win || event.senderFrame !== contents.mainFrame) return
      if (typeof id !== 'string' || typeof busy !== 'boolean') return
      if (busy && !win.isVisible()) {
        if (!imports.size) contents.setBackgroundThrottling(false)
        imports.add(id)
      } else if (imports.delete(id) && !imports.size) contents.setBackgroundThrottling(true)
    })
    contents.ipc.on(channels.dockChanged, (event, raw: unknown) => {
      if (win.isDestroyed() || host.isDestroyed() || study !== win || event.senderFrame !== contents.mainFrame) return
      const id = dockPaperId.safeParse(raw)
      if (id.success) host.webContents.send(channels.dockChanged, id.data)
    })
    contents.ipc.handle(channels.columns, (event, id: unknown) => {
      check(event)
      return pickColumns!(win, id)
    })
    contents.ipc.handle(channels.send, (event, id: unknown, raw: unknown) => {
      check(event)
      if (!target || target.id !== id || host.isDestroyed()) throw Error('目标会话已变化，请重新确认')
      const item = literatureDelivery.safeParse(raw)
      if (!item.success) throw Error('请检查文献出处、图片和摘录，文字最多 20000 字符')
      if (item.data.kind !== 'open' && item.data.reviewScript && (target.remote || !target.canReviewScript || !localSession))
        throw Error('请在本机分析会话打开要对照的脚本')
      if (receipts.size >= 4) throw Error('有文献正在传递，请稍后再试')
      const token = randomUUID()
      return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => done('未收到主窗口确认，请核对后再试'), 10_000)
        const done = (error?: string) => {
          clearTimeout(timer)
          receipts.delete(token)
          if (error) reject(Error(error))
          else resolve()
        }
        receipts.set(token, done)
        host.webContents.send(channels.send, token, id, item.data)
      })
    })
    contents.ipc.handle(channels.back, (event) => {
      check(event)
      if (!host.isDestroyed() && !options.hidden) {
        if (host.isMinimized()) host.restore()
        host.show()
        host.focus()
      }
    })
    contents.ipc.handle(channels.ocr, async (event, png: unknown) => {
      check(event)
      if (typeof png !== 'string') throw Error('请提供 PNG 页面')
      // The page is already rendered and authorized by the study renderer.
      // No disk cache or arbitrary source path, no external vision fallback.
      return ocr.recognise(
        { scope: 'literature', path: 'page.png', fingerprint: '0'.repeat(64) },
        1,
        png,
        'system',
        jobs.signal,
      )
    })
    contents.ipc.handle(channels.zotero,(event,input:unknown)=>{
      check(event)
      return zotero.run(input)
    })
    contents.ipc.handle(channels.catalog, (event, source: unknown) => {
      check(event)
      return sources.catalog(source, jobs.signal)
    })
    contents.ipc.handle(channels.attachment, (event, id: unknown) => {
      check(event)
      return sources.attachment(id, jobs.signal)
    })
    contents.ipc.handle(channels.search, async (event, source: unknown, query: unknown, doi: unknown) => {
      check(event)
      if (
        (source !== 'OpenAlex' && source !== 'Crossref') ||
        typeof query !== 'string' ||
        query.length > 512 ||
        typeof doi !== 'boolean'
      )
        throw Error('请选择 OpenAlex 或 Crossref，并输入关键词或 DOI')
      if (searching) throw Error('文献检索进行中，请稍后再试')
      const signal = (searching = jobs.signal)
      try {
        return await options.search(source, query, doi, signal)
      } finally {
        if (searching === signal) searching = undefined
      }
    })
    const models = async (event: IpcMainInvokeEvent, choice?: unknown) => {
      check(event)
      const signal = jobs.signal
      let epoch = contextEpoch
      let result = await options.models(modelSession, choice)
      signal.throwIfAborted()
      if (epoch !== contextEpoch) {
        epoch = contextEpoch
        result = await options.models(modelSession)
        signal.throwIfAborted()
        if (epoch !== contextEpoch) throw Error('会话正在切换，请重试')
      }
      return result
    }
    contents.ipc.handle(channels.model, async event => modelLabel((await models(event)).effective))
    contents.ipc.handle(channels.models, event => models(event))
    let selecting = false
    contents.ipc.handle(channels.selectModel, async (event, choice: unknown) => {
      check(event)
      if (choice === undefined || selecting || request) throw Error('请先完成文献模型请求')
      selecting = true
      try {
        const state = await models(event, choice)
        contents.send(channels.modelsChanged)
        if (!host.isDestroyed()) host.webContents.send(channels.modelsChanged)
        return state
      } finally { selecting = false }
    })
    contents.ipc.handle(channels.ask, async (event, raw: unknown, expectedModel: unknown, revision?: unknown, crops?: unknown) => {
      check(event)
      const prompt = checkLiteraturePrompt(raw)
      const parsed = crops === undefined ? undefined : literatureCrops.safeParse(crops)
      if (parsed && (!parsed.success || !revision)) throw Error('请重新确认文献图表和接收模型')
      if (typeof expectedModel !== 'string' || !expectedModel.trim() || expectedModel.length > 2048)
        throw Error('请先确认接收文献材料的模型')
      if (revision !== undefined && typeof revision !== 'string') throw Error('文献模型确认无效')
      if (request || selecting) throw Error('文献模型正在响应，请先完成或取消本次任务')
      const controller = (request = new AbortController())
      try {
        const current = await models(event)
        controller.signal.throwIfAborted()
        const destination = approvedLiteratureModel(current, expectedModel, revision)
        const result = parsed?.success
          ? await options.ask(prompt, destination, controller.signal, { paperCrops: parsed.data })
          : await options.ask(prompt, destination, controller.signal)
        controller.signal.throwIfAborted()
        return result
      } finally {
        if (request === controller) request = undefined
      }
    })
    contents.ipc.handle(channels.cancel, (event) => {
      check(event)
      request?.abort()
      request = undefined
    })
    const load = options.devURL
      ? win.loadURL(new URL('/study.html?literature=1', options.devURL).toString())
      : win.loadFile(join(import.meta.dirname, '../ui/study.html'), { query: { literature: '1' } })
    loading = load.catch((error) => {
      if (!win.isDestroyed()) win.destroy()
      throw error
    })
    return win
  }

  // Pinned references outlive the temporary dock renderer. Bind selection
  // to the live local IDE review dialog, never to a stale study target.
  function clearDockReview() {
    dockReview?.controller.abort()
    dockReview = undefined
  }
  ipc.on(channels.dockReview, (event, id: unknown, owner: unknown) => {
    if (host.isDestroyed() || event.senderFrame !== host.webContents.mainFrame) return
    if (owner === null) {
      if (dockReview?.id === id) clearDockReview()
      return
    }
    clearDockReview()
    if (typeof id !== 'string' || !id || id.length > 100) return
    if (typeof owner !== 'string' || !owner || owner.length > 200 || !options.localWorkspace(owner)) return
    dockReview = { id, session: owner, controller: new AbortController() }
  })
  ipc.handle(channels.columns, (event, id: unknown) => {
    checkHost(event)
    if (dockReview && dockReview.id === id) {
      const grant = dockReview
      return chooseColumns(host, () => dockReview === grant ? grant.session : undefined, grant.controller.signal)
    }
    if (!pickColumns || !study || study.isDestroyed()) throw Error('请先打开文献窗口')
    return pickColumns(host, id)
  })
  ipc.handle(channels.analysisBusy, (event, busy: unknown) => {
    checkHost(event)
    if (typeof busy === 'boolean' && study && !study.isDestroyed()) analysis.setWorkbenchBusy(busy)
  })
  function setReading(value: boolean) {
    if (reading === value) return
    reading = value
    lifetime?.reading(value)
    if (!value) {
      dockJobs.abort()
      dockJobs = new AbortController()
    }
  }
  ipc.on(channels.dockReading, (event, value: unknown) => {
    if (host.isDestroyed() || event.senderFrame !== host.webContents.mainFrame || typeof value !== 'boolean') return
    setReading(value)
  })
  // Workbench OCR is local-only and separately cancellable. It doesn't wake
  // the library or give the host any of the study window's other IPC routes.
  ipc.handle(channels.ocr, (event, png: unknown) => {
    checkHost(event)
    if (typeof png !== 'string') throw Error('请提供 PNG 页面')
    dockOcr ??= new PdfOcrService(undefined, () => undefined)
    return dockOcr.recognise(
      { scope: 'literature', path: 'page.png', fingerprint: '0'.repeat(64) },
      1, png, 'system', dockJobs.signal,
    )
  })
  // The same partition owns all PDF records, even when reading in a dock.
  // Forward a validated request and reply port without showing, focusing
  // or navigating the library. PDF bytes never pass through the main loop.
  ipc.on(channels.dock, async (event, packet: unknown) => {
    let pending: { service: ReturnType<typeof dockLifetime>; ticket: number } | undefined
    try {
      if (host.isDestroyed() || event.senderFrame !== host.webContents.mainFrame) throw Error()
      const { request, preferences } = packet as { request: unknown; preferences: unknown }
      const parsed = literatureDock.parse(request)
      if (event.ports.length !== (parsed.op === 'project' ? 2 : 1)) throw Error()
      const win = open(preferences, true)
      const service = lifetime!
      const ticket = service.start(parsed.op === 'project' && parsed.source.projectPapers.files.length >= 5)
      pending = { service, ticket }
      await loading
      if (win.isDestroyed() || study !== win || host.isDestroyed() || event.senderFrame !== host.webContents.mainFrame)
        throw Error()
      win.webContents.postMessage(channels.dock, { request: parsed, ticket }, event.ports)
    } catch {
      if (pending) pending.service.finish(pending.ticket)
      event.ports[0]?.postMessage({ error: '请检查文献、页码与标注内容，或重新打开文献坞' })
      for (const port of event.ports) port.close()
    }
  })
  // Hand off a fresh, renderer-to-renderer port. No PDF bytes, paths or
  // workbench commands are ever routed through this handler.
  ipc.on(channels.project, async (event, packet: unknown) => {
    const port = event.ports[0]
    if (!port) return
    try {
      if (event.ports.length !== 1 || host.isDestroyed() || event.senderFrame !== host.webContents.mainFrame)
        throw Error()
      const { source, preferences } = packet as { source: unknown; preferences: unknown }
      const parsed = literatureOpen.parse(source)
      if (!parsed.projectPapers) throw Error()
      const win = open(preferences)
      await loading
      if (win.isDestroyed() || study !== win || host.isDestroyed() || event.senderFrame !== host.webContents.mainFrame)
        throw Error()
      win.webContents.postMessage(channels.open, parsed, [port])
      if (!options.hidden) {
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
      }
    } catch {
      for (const pending of event.ports) {
        pending.postMessage('stop')
        pending.close()
      }
    }
  })
  ipc.handle(channels.open, async (event, raw: unknown, preferences: unknown) => {
    checkHost(event)
    const source = raw === undefined ? undefined : literatureOpen.parse(raw)
    if (source?.projectPapers) throw Error('请从项目文件夹打开文献')
    const win = open(preferences)
    await loading
    if (win.isDestroyed()) throw Error('文献窗口已关闭')
    if (source) win.webContents.send(channels.open, source)
    if (!options.hidden) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
  })
  ipc.handle(channels.evidence, async (event, raw: unknown, preferences: unknown) => {
    checkHost(event)
    const item = analysisExcerpt.parse(raw)
    const win = open(preferences)
    await loading
    if (win.isDestroyed() || study !== win) throw Error('文献窗口已关闭')
    win.webContents.send(channels.evidence, {
      ...item,
      id: randomUUID(),
      at: Date.now(),
      fingerprint: createHash('sha256').update(item.text).digest('hex'),
    })
    if (!options.hidden) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
  })
  // A separate IDE review never appends to an analysis session. Bind
  // cancellation to its own request so it cannot stop research chat or a run.
  let review: { id: string; controller: AbortController } | undefined
  // Explicit dock translations may follow the conversation. Script review
  // remains opt-in to an independent route. Re-check after asynchronous lookups.
  const readerSession = (reader: unknown) => {
    if (reader !== true) return null
    if (!modelSession || !study || study.isDestroyed()) throw Error('请先在当前会话打开文献')
    return modelSession
  }
  ipc.handle(channels.reviewModel, async (event, reader?: unknown) => {
    checkHost(event)
    const session = readerSession(reader)
    const state = await options.models(session)
    checkHost(event)
    return (state.selected || session) && session === readerSession(reader) && state.effective
      ? { name: modelLabel(state.effective), revision: state.revision }
      : null
  })
  ipc.handle(channels.requestReview, async (event, value: unknown, reader?: unknown) => {
    checkHost(event)
    if (review) throw Error('请先完成或停止当前文献审阅')
    const item = literatureReview.safeParse(value)
    if (!item.success) throw Error('请检查文献材料长度和附图')
    const { id, name, revision, prompt, images } = item.data
    const controller = new AbortController()
    review = { id, controller }
    try {
      const session = readerSession(reader)
      const state = await options.models(session)
      checkHost(event)
      controller.signal.throwIfAborted()
      if (session !== readerSession(reader)) throw Error('会话已变化，请重试')
      if (!session && !state.selected) throw Error('请先单独选择文献模型')
      const model = approvedLiteratureModel(state, name, revision)
      const answer = await options.ask(prompt, model, controller.signal, images)
      controller.signal.throwIfAborted()
      return answer
    } finally {
      if (review?.controller === controller) review = undefined
    }
  })
  ipc.handle(channels.cancelReview, (event, id: unknown) => {
    checkHost(event)
    if (review && review.id === id) review.controller.abort()
  })
  // The active model follows the conversation even if its IDE is hidden.
  // A remote conversation may supply a model, never a local workspace.
  ipc.handle(channels.modelContext, (event, id: unknown) => {
    checkHost(event)
    if (!study || study.isDestroyed()) return
    if (id !== null && (typeof id !== 'string' || !id || id.length > 200)) throw Error('会话无效')
    modelSession = id
    contextEpoch++
    study.webContents.send(channels.modelsChanged)
  })
  ipc.handle(channels.target, (event, raw: unknown, owner: unknown) => {
    checkHost(event)
    if (!study || study.isDestroyed()) return
    target = literatureTarget.nullable().parse(raw)
    localSession = target && !target.remote && typeof owner === 'string' && owner.length <= 200 ? owner : undefined
    study.webContents.send(channels.target, target)
  })
  ipc.on(channels.delivered, (event, token: string, error?: string) => {
    if (event.senderFrame === host.webContents.mainFrame) receipts.get(token)?.(error)
  })
  host.webContents.on('did-start-loading', () => {
    setReading(false)
    clearDockReview()
    dockJobs.abort()
    dockJobs = new AbortController()
    review?.controller.abort()
    target = null
    localSession = undefined
    analysis.setWorkbenchBusy(false)
    modelSession = null
    contextEpoch++
    if (study && !study.isDestroyed()) {
      study.webContents.send(channels.target, null)
      study.webContents.send(channels.modelsChanged)
    }
  })
  host.webContents.on('did-finish-load', () => {
    if (study && !study.isDestroyed()) {
      host.webContents.send(channels.active, true)
      // Reloading the workbench replaces its preload, not a running
      // Python job. Restore the current tier even without a transition.
      if (pressure) host.webContents.send(channels.dockPressure, true)
    }
  })
  host.once('closed', () => {
    analysis.disconnect()
    clearDockReview()
    dockJobs.abort()
    review?.controller.abort()
    if (study && !study.isDestroyed()) study.destroy()
  })
}
