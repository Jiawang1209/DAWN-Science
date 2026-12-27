import { receiveProject } from './literature-stream.js'
import { dockInbox } from './literature-dock.js'
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  literatureChannels as channels,
  type DockRequest,
  type LinkedEvidence,
  type LiteratureBridge,
  type LiteratureOpen,
  type LiteratureTarget,
} from '../protocol/literature-window.js'

// Never expose the workbench, filesystem, shell, or raw IPC in this window.
// A paper may arrive before the renderer finishes loading its lazy modules.
// Keep IndexedDB, browser permissions and all other storage in their own
// persistent partition. Only these appearance keys follow the main window.
const prefix = '--dawn-study-preferences='
const raw = process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length)
if (raw) {
  try {
    const prefs = JSON.parse(raw)
    for (const key of ['theme', 'lang', 'accent']) {
      if (prefs[key] === null) localStorage.removeItem('dawn.global.' + key)
      else if (typeof prefs[key] === 'string') localStorage.setItem('dawn.global.' + key, prefs[key])
    }
  } catch {
    /* Disabled storage should not prevent startup. */
  }
}

const pending: LiteratureOpen[] = []
let open: ((source: LiteratureOpen) => void) | undefined
let target: LiteratureTarget | null = null
const targets = new Set<(t: LiteratureTarget | null) => void>()
const transfers = new Map<string, ReturnType<typeof receiveProject>>()
window.addEventListener('pagehide', () => {
  for (const stream of transfers.values()) stream.cancel()
})
const inbox = dockInbox()
ipcRenderer.on(channels.dock, (event: IpcRendererEvent, { request, ticket }: { request: DockRequest; ticket: number }) => {
  const [reply, stream] = event.ports
  const settled = () => ipcRenderer.send(channels.dockSettled, ticket)
  if (!reply) return settled()
  if (request.op === 'project') {
    const { id, files } = request.source.projectPapers
    if (!stream || transfers.has(id) || transfers.size >= 2) {
      reply.postMessage({ error: '请等待当前项目文献传输完成' })
      reply.close()
      stream?.close()
      return settled()
    }
    const reader = receiveProject(stream, files.length, () => transfers.delete(id))
    transfers.set(id, reader)
    ipcRenderer.send(channels.dockImport, id, true)
    inbox.receive(reply, request, () => {
      reader.cancel()
      ipcRenderer.send(channels.dockImport, id, false)
    }, settled)
  } else inbox.receive(reply, request, undefined, settled)
})
ipcRenderer.on(channels.open, (event: IpcRendererEvent, source: LiteratureOpen) => {
  if (source.projectPapers) {
    const { id, files } = source.projectPapers
    const port = event.ports[0]
    if (!port || transfers.has(id) || transfers.size >= 2) {
      port?.postMessage('stop')
      port?.close()
      return
    }
    transfers.set(id, receiveProject(port, files.length, () => transfers.delete(id)))
  }
  if (open) open(source)
  else pending.push(source)
})
ipcRenderer.on(channels.target, (_: IpcRendererEvent, next: LiteratureTarget | null) => {
  target = next
  for (const cb of targets) cb(target)
})

const queuedEvidence: LinkedEvidence[] = []
let receiveEvidence: ((excerpt: LinkedEvidence) => void) | undefined
ipcRenderer.on(channels.evidence, (_: IpcRendererEvent, item: LinkedEvidence) => {
  if (receiveEvidence) receiveEvidence(item)
  else queuedEvidence.push(item)
})

let analysisBusy = false
let kernelRunning = false
let pressure = false
const analysisListeners = new Set<Parameters<LiteratureBridge['onAnalysisBusy']>[0]>()
ipcRenderer.on(channels.analysisBusy, (_: IpcRendererEvent, busy: boolean, running: boolean = false, high = false) => {
  pressure = high
  kernelRunning = running
  analysisBusy = busy || kernelRunning
  for (const cb of analysisListeners) cb(analysisBusy, kernelRunning, pressure)
})

const api: LiteratureBridge = {
  onDock: inbox.bind,
  dockChanged(paperId) {
    if (inbox.watched.has(paperId)) ipcRenderer.send(channels.dockChanged, paperId)
  },
  onAnalysisBusy(callback) {
    analysisListeners.add(callback)
    callback(analysisBusy, kernelRunning, pressure)
    return () => { analysisListeners.delete(callback) }
  },
  async readProject(id) {
    const stream = transfers.get(id)
    if (!stream) throw Error('项目文献传输已停止，请重新打开')
    return stream.pull()
  },
  cancelProject(id) {
    transfers.get(id)?.cancel()
  },
  zotero: (request) => ipcRenderer.invoke(channels.zotero,request),
  columns: (target) => ipcRenderer.invoke(channels.columns, target.id),
  onEvidence(callback) {
    receiveEvidence = callback
    while (queuedEvidence.length) callback(queuedEvidence.shift()!)
    return () => {
      if (receiveEvidence === callback) receiveEvidence = undefined
    }
  },
  onOpen(callback) {
    open = callback
    while (pending.length) callback(pending.shift()!)
    return () => {
      if (open === callback) open = undefined
    }
  },
  onTarget(callback) {
    targets.add(callback)
    callback(target)
    return () => {
      targets.delete(callback)
    }
  },
  send: (destination, item) => ipcRenderer.invoke(channels.send, destination.id, item),
  returnToMain: () => ipcRenderer.invoke(channels.back),
  ocr: (png) => ipcRenderer.invoke(channels.ocr, png),
  model: () => ipcRenderer.invoke(channels.model),
  catalog: (source) => ipcRenderer.invoke(channels.catalog, source),
  attachment: (id) => ipcRenderer.invoke(channels.attachment, id),
  search: (source, query, doi) => ipcRenderer.invoke(channels.search, source, query, doi),
  models: () => ipcRenderer.invoke(channels.models),
  selectModel: choice => ipcRenderer.invoke(channels.selectModel, choice),
  onModelsChanged: callback => {
    const listener = () => callback()
    ipcRenderer.on(channels.modelsChanged, listener)
    return () => { ipcRenderer.removeListener(channels.modelsChanged, listener) }
  },
  ask: (prompt, expectedModel, revision, crops) => ipcRenderer.invoke(channels.ask, prompt, expectedModel, revision, crops),
  cancelAsk: () => ipcRenderer.invoke(channels.cancel),
}
contextBridge.exposeInMainWorld('literature', api)
