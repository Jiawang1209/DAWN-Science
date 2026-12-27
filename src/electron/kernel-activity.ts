/** Track only explicitly dispatched kernel runs. Their promises outlive the
 * selected session, an editor tab, and sometimes the workbench renderer. */
export function createKernelActivity() {
  let pending = 0
  const listeners = new Set<() => void>()
  function notify() {
    for (const update of listeners) update()
  }

  return {
    async track<T>(dispatch: () => Promise<T>): Promise<T> {
      if (++pending === 1) notify()
      try {
        return await dispatch()
      } finally {
        if (--pending === 0) notify()
      }
    },

    // Forward only activity flags. A reader connecting during a long run
    // gets the current state immediately, including after a renderer reload.
    bind(send: (busy: boolean, kernelRunning: boolean) => void) {
      let workbenchBusy = false
      function update() {
        try {
          send(workbenchBusy || pending > 0, pending > 0)
        } catch {
          // A renderer can disappear during delivery. Never fail a kernel
          // operation or replace its result with a notification error.
        }
      }
      return {
        connect() {
          listeners.add(update)
          update()
        },
        disconnect() {
          listeners.delete(update)
          workbenchBusy = false
        },
        setWorkbenchBusy(value: boolean) {
          if (workbenchBusy === value) return
          workbenchBusy = value
          if (!pending && listeners.has(update)) update()
        },
      }
    },
  }
}
