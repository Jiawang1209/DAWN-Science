import { projectPaperBlock, projectPaperBytes, type ProjectChunk } from '../protocol/literature-window.js'

// One fresh port for each user gesture. No path, offset, arbitrary request or
// file handle can be chosen by the study renderer. Only "next" and "stop".
const stopped = '项目文献传输已停止，请重新打开'
const expired = '项目文献传输超时，请重新打开'
const readTimeout = 90_000
const idleTimeout = 300_000

function budget(files: number) {
  let bytes = 0
  return (chunk: ProjectChunk) => {
    const { data, end } = chunk
    if (typeof data !== 'string' || typeof end !== 'boolean' || !data.length || data.length % 4)
      throw Error(stopped)
    const count = (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
    bytes += count
    if (count > projectPaperBlock || (!end && count !== projectPaperBlock) || bytes > projectPaperBytes)
      throw Error(stopped)
    return end && --files === 0
  }
}

export function sendProject(port: MessagePort, files: number, pull: () => Promise<ProjectChunk>) {
  const last = budget(files)
  let timer: ReturnType<typeof setTimeout>
  let closed = false
  let busy = false
  let cancel: () => void
  const done = new Promise<void>((resolve, reject) => {
    function finish(error?: unknown) {
      if (closed) return
      closed = true
      clearTimeout(timer)
      port.onmessage = null
      if (error) port.postMessage('stop')
      port.close()
      if (error) reject(error)
      else resolve()
    }
    function arm(ms: number) {
      clearTimeout(timer)
      timer = setTimeout(() => finish(Error(expired)), ms)
    }
    cancel = () => finish(Error(stopped))
    port.addEventListener('close', cancel)
    port.onmessageerror = cancel
    port.onmessage = async ({ data }) => {
      if (data !== 'next' || busy) return finish(Error(stopped))
      busy = true
      arm(readTimeout)
      try {
        const chunk = await pull()
        if (closed) return
        const final = last(chunk)
        // Forward no additional fields, especially backend errors or paths.
        port.postMessage({ data: chunk.data, end: chunk.end })
        if (final) finish()
        else arm(idleTimeout)
      } catch (error) {
        finish(error || Error(stopped))
      } finally {
        busy = false
      }
    }
    arm(idleTimeout)
  })
  return { done, cancel: cancel! }
}

export function receiveProject(port: MessagePort, files: number, release: () => void) {
  const last = budget(files)
  let pending: { resolve(value: ProjectChunk): void; reject(error: Error): void } | undefined
  let closed = false
  let timer = setTimeout(cancel, idleTimeout)
  function cancel() {
    if (closed) return
    closed = true
    clearTimeout(timer)
    pending?.reject(Error(stopped))
    pending = undefined
    port.onmessage = null
    port.postMessage('stop')
    port.close()
    release()
  }
  port.addEventListener('close', cancel)
  port.onmessageerror = cancel
  port.onmessage = ({ data }) => {
    if (!pending || data === 'stop') return cancel()
    try {
      const final = last(data)
      clearTimeout(timer)
      pending.resolve(data)
      pending = undefined
      if (final) cancel()
      else timer = setTimeout(cancel, idleTimeout)
    } catch {
      cancel()
    }
  }
  return {
    cancel,
    pull() {
      return new Promise<ProjectChunk>((resolve, reject) => {
        if (closed || pending) return reject(Error(stopped))
        clearTimeout(timer)
        timer = setTimeout(cancel, readTimeout)
        pending = { resolve, reject }
        port.postMessage('next')
      })
    },
  }
}
