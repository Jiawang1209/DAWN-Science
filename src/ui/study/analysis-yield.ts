// Cooperative scheduling at document/page boundaries only. The renderer
// never pauses or changes the priority of a workbench or kernel process.
export function studyActivity() {
  let busy = false
  let kernel = false
  let pressure = false
  const sleeping = new Set<() => void>()

  function update(active: boolean, running = false, high = false) {
    const wake = (kernel && !running) || (busy && !active) || (pressure && !high)
    pressure = high && running
    busy = active
    kernel = running
    if (wake) for (const finish of sleeping) finish()
  }

  function job(signal: AbortSignal) {
    let resumed = performance.now()
    return async (first: boolean) => {
      signal.throwIfAborted()
      // Count actual elapsed work since the last yield, excluding the delay
      // itself. Expensive pages back off longer, but the queue always advances.
      const elapsed = performance.now() - resumed
      const delay =
        pressure && !first
          ? Math.min(500, Math.max(250, elapsed * 24))
          : kernel
            ? first
              ? Math.min(64, Math.max(24, elapsed * 3))
              : Math.min(200, Math.max(100, elapsed * 10))
            : busy
              ? first
                ? 24
                : 100
              : 0
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timer)
          sleeping.delete(finish)
          signal.removeEventListener('abort', finish)
          resolve()
        }
        const timer = setTimeout(finish, delay)
        if (delay) {
          sleeping.add(finish)
          signal.addEventListener('abort', finish, { once: true })
        }
      })
      signal.throwIfAborted()
      resumed = performance.now()
    }
  }
  return { update, job, active: () => busy }
}
