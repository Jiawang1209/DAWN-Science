import { cpus } from 'node:os'

type Sample = { total: number; idle: number; count: number }
function sample(): Sample {
  const cores = cpus()
  let total = 0
  let idle = 0
  for (const { times: t } of cores) {
    total += t.user + t.sys + t.nice + t.irq + t.idle
    idle += t.idle
  }
  return { total, idle, count: cores.length }
}

// A local Python kernel is executing, but it could be waiting for I/O.
// Estimate machine contention, not Python's thread count. Never inspect
// code, spawn process probes, or change the priority of an analysis.
export function pythonPressure(changed: () => void, read = sample) {
  let timer: ReturnType<typeof setInterval> | undefined
  let previous: Sample | undefined
  let high = false
  function poll() {
    let next: Sample | undefined
    try {
      next = read()
    } catch {
      // Fall back to ordinary page yielding on an unavailable CPU counter.
    }
    const last = previous
    previous = next
    const elapsed = next && last && next.count === last.count ? next.total - last.total : 0
    const idle = next && last ? next.idle - last.idle : 0
    const valid = elapsed > 0 && idle >= 0 && idle <= elapsed
    const busy = valid && 1 - idle / elapsed >= (high ? 0.45 : 0.6)
    if (busy === high) return
    high = busy
    changed()
  }

  return {
    high: () => high,
    watch(enabled: boolean) {
      if (enabled === !!timer) return
      if (enabled) {
        poll()
        timer = setInterval(poll, 500)
        timer.unref?.()
      } else {
        clearInterval(timer)
        timer = undefined
        previous = undefined
        high = false
      }
    },
  }
}
