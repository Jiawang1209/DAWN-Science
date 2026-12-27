import type { DockRequest, DockResult, LiteratureBridge } from '../protocol/literature-window.js'

type Post = (request: DockRequest, ports: MessagePort[]) => void
const disconnected = '文献窗口已关闭或重载，请重新打开'

// The return channel is independent of the PDF byte stream. The latter
// finishes when the last block has arrived, before parsing/commit completes.
export function callDock<T extends DockResult>(post: Post, request: DockRequest, stream?: MessagePort) {
  const { port1, port2 } = new MessageChannel()
  let cancel!: () => void
  const done = new Promise<T>((resolve, reject) => {
    let closed = false
    const timeout = setTimeout(() => fail('文献处理超时，请重试'), stream ? 900_000 : 90_000)
    const close = () => {
      closed = true
      clearTimeout(timeout)
      port1.onmessage = null
      port1.close()
    }
    const fail = (reason: string) => {
      if (closed) return
      port1.postMessage('stop')
      close()
      reject(Error(reason))
    }
    cancel = () => fail('已停止处理项目文献')
    port1.addEventListener('close', () => fail(disconnected))
    port1.onmessageerror = () => fail(disconnected)
    port1.onmessage = ({ data }) => {
      if (closed) return
      close()
      if (data?.ok === true) resolve(data.value)
      else reject(Error(typeof data?.error === 'string' ? data.error : disconnected))
    }
    try {
      post(request, stream ? [port2, stream] : [port2])
    } catch {
      port2.close()
      stream?.close()
      fail(disconnected)
    }
  })
  return { done, cancel }
}

type Visit = Parameters<LiteratureBridge['onDock']>[0]
type Stop = Parameters<LiteratureBridge['onDock']>[1]

/** A cold renderer can receive ports before the study workspace's first
 * effect. Hold only the bounded pending requests, dropping cancelled ones. */
export function dockInbox() {
  let visit: Visit | undefined
  let stop: Stop | undefined
  const pending = new Set<() => void>()
  const watched = new Set<string>()
  const bind: LiteratureBridge['onDock'] = (handler, onStop) => {
    visit = handler
    stop = onStop
    for (const run of pending) run()
    return () => {
      if (visit === handler) {
        visit = undefined
        stop = undefined
      }
    }
  }
  function receive(port: MessagePort, request: DockRequest, release?: () => void) {
    let closed = false
    const close = () => {
      if (closed) return
      closed = true
      pending.delete(run)
      port.onmessage = null
      port.close()
      release?.()
    }
    const cancel = () => {
      if (closed) return
      if (request.op === 'project') stop?.(request.source.projectPapers.id)
      close()
    }
    function run() {
      if (!visit || closed) return
      pending.delete(run)
      void (async () => {
        try {
          const value = await visit!(request)
          if (closed) return
          if (request.op === 'read' && !request.omitMarks) watched.add(request.paperId)
          const transfers = value && 'pdf' in value ? [value.pdf.buffer] : []
          port.postMessage({ ok: true, value }, transfers)
        } catch (error) {
          if (!closed)
            port.postMessage({ error: (error instanceof Error ? error.message : String(error)).slice(0, 500) })
        } finally {
          close()
        }
      })()
    }
    port.onmessage = cancel
    port.onmessageerror = cancel
    port.addEventListener('close', cancel)
    if (visit) run()
    else if (pending.size < 24) pending.add(run)
    else {
      port.postMessage({ error: '请等待文献库准备完成' })
      close()
    }
  }
  return { bind, receive, watched }
}
