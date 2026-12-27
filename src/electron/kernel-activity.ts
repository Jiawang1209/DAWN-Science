import { pythonPressure } from './python-pressure.js'

// Explicit runs can outlive the selected session or even the renderer.
// Local Python state also covers tool calls initiated from a conversation.
export function createKernelActivity() {
  let pending = 0
  const python = new Set<string>()
  const pressure = pythonPressure(notify)
  const running = () => pending > 0 || python.size > 0
  const listeners = new Set<() => void>()
  function notify() {
    for (const update of listeners) update()
  }

  return {
    localPython(session: string, busy: boolean) {
      if (busy === python.has(session)) return
      const wasRunning = running()
      const high = pressure.high()
      if (busy) python.add(session)
      else python.delete(session)
      pressure.watch(python.size > 0 && listeners.size > 0)
      if (wasRunning !== running() || high !== pressure.high()) notify()
    },
    async track<T>(dispatch: () => Promise<T>): Promise<T> {
      if (++pending === 1 && !python.size) notify()
      try {
        return await dispatch()
      } finally {
        if (--pending === 0 && !python.size) notify()
      }
    },

    // Forward only activity flags. A reader connecting during a long run
    // gets the current state immediately, including after a renderer reload.
    bind(send: (busy: boolean, kernelRunning: boolean, pressure: boolean) => void) {
      let workbenchBusy = false
      function update() {
        try {
          send(workbenchBusy || running(), running(), pressure.high())
        } catch {
          // A renderer can disappear during delivery. Never fail a kernel
          // operation or replace its result with a notification error.
        }
      }
      return {
        connect() {
          listeners.add(update)
          pressure.watch(python.size > 0)
          update()
        },
        disconnect() {
          listeners.delete(update)
          if (!listeners.size) pressure.watch(false)
          workbenchBusy = false
        },
        setWorkbenchBusy(value: boolean) {
          if (workbenchBusy === value) return
          workbenchBusy = value
          if (!running() && listeners.has(update)) update()
        },
      }
    },
  }
}
