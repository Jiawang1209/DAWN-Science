import type { PDFWorker } from 'pdfjs-dist'

type Lease = { worker: PDFWorker; port: Worker; uses: number; bytes: number }
export function terminate({ worker, port }: Lease) {
  try {
    worker.destroy()
  } finally {
    port.terminate()
  }
}

function createSession() {
  let open = true
  let spare: Lease | undefined
  let idle: ReturnType<typeof setTimeout> | undefined
  function clear() {
    clearTimeout(idle)
    const old = spare
    spare = undefined
    if (old) terminate(old)
  }
  return {
    take(size: number) {
      if (!spare) return
      if (spare.bytes + size > 32 * 1024 * 1024 || spare.worker.destroyed) {
        clear()
        return
      }
      clearTimeout(idle)
      const lease = spare
      spare = undefined
      return lease
    },
    release(lease: Lease) {
      if (!open || spare || lease.uses >= 5 || lease.bytes >= 32 * 1024 * 1024 || lease.worker.destroyed) {
        terminate(lease)
        return
      }
      spare = lease
      idle = setTimeout(clear, 500)
    },
    close() {
      open = false
      clear()
    },
  }
}

// One *idle* worker at most, scoped to the active project's mounted shelf.
// No PDF bytes or document handles are cached. A late close from the previous
// shelf must never hand a worker to a new conversation.
let current: ReturnType<typeof createSession> | undefined
export function mountDockWorkers() {
  current?.close()
  const session = (current = createSession())
  return () => {
    if (current === session) current = undefined
    session.close()
  }
}
export const dockWorkers = () => current
