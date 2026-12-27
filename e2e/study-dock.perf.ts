// Run after building, with DAWN_STUDY_PERF_PDFS, DAWN_E2E_PYTHON and DAWN_E2E_R:
// npm run perf:streaming -- e2e/study-dock.perf.ts
// Use DAWN_STUDY_PERF_COUNT to compare prefixes of the same set of distinct PDFs.
import { ecologyLoad } from './study-ecology-load.js'
import { readerTool } from './study-reader-tools.js'
import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import type { Locator, Page } from '@playwright/test'
import { test, expect, 在项目里开会话, 进坞 } from './fixtures.js'
import type { SessionSnapshot, TaskSummary } from '../src/protocol/index.js'
import { literatureChannels, projectPaperBytes, projectPaperLimit } from '../src/protocol/literature-window.js'

const workload = process.env.DAWN_STUDY_PERF_LOAD
const folder = process.env.DAWN_STUDY_PERF_PDFS
const python = process.env.DAWN_E2E_PYTHON
const r = process.env.DAWN_E2E_R
test.skip(!folder || !python || !r, 'Supply a PDF folder and both interpreters to run the dock benchmark')
test.use({ dawnOptions: { realKernels: true }, trace: 'off', screenshot: 'off', video: 'off' })

// Only numbered copies enter the test project. Never persist input names, excerpts, or native errors.
function prepare(directory: string, workspace: string) {
  const files = readdirSync(directory, { withFileTypes: true })
    .filter((f) => f.isFile() && /\.pdf$/i.test(f.name))
    .map((f) => f.name)
    .sort()
  const count = Number(process.env.DAWN_STUDY_PERF_COUNT ?? Math.min(files.length, projectPaperLimit))
  if (!Number.isInteger(count) || count < 1 || count > projectPaperLimit || count > files.length)
    throw Error('Invalid PDF count')
  let total = 0
  const hashes = new Set<string>()
  return files.slice(0, count).map((name, i) => {
    const source = join(directory, name)
    const bytes = statSync(source).size
    total += bytes
    if (!bytes || total > projectPaperBytes) throw Error('Invalid PDF batch size')
    const file = String(i + 1).padStart(2, '0') + '.pdf'
    const dest = join(workspace, file)
    copyFileSync(source, dest)
    const sha256 = createHash('sha256').update(readFileSync(dest)).digest('hex')
    if (hashes.has(sha256)) throw Error('Duplicate PDF')
    hashes.add(sha256)
    return { file, bytes, sha256 }
  })
}

// Host renderer only. Intervals are [epoch ms, elapsed ms]. rAF is the next frame
// callback, not a display presentation timestamp.
function observe() {
  type Timing = [number, number]
  const frames: Timing[] = [],
    longs: Timing[] = [],
    delays: Timing[] = [],
    methods: Timing[] = [],
    reopened: Timing[] = []
  const typing: [number, number, string][] = []
  const controller = new AbortController()
  const capture = { capture: true, signal: controller.signal }
  document.addEventListener(
    'click',
    (e) => {
      if (!(e.target instanceof Element)) return
      const button = e.target.closest('button')
      const t = performance.now()
      if (button?.getAttribute('aria-expanded') === 'false' && /^面板/.test(button.textContent?.trim() ?? '')) {
        requestAnimationFrame(function paint() {
          const ms = performance.now() - t
          if (document.querySelector('.dock-reading canvas[data-rendered=true]')) reopened.push([Date.now(), ms])
          else if (!controller.signal.aborted && ms < 3000) requestAnimationFrame(paint)
        })
      }
      if (button?.textContent?.trim() !== '深度解析') return
      requestAnimationFrame(function check() {
        const ms = performance.now() - t
        if (document.querySelector('.study-procedure')) methods.push([Date.now(), ms])
        else if (ms < 2000) requestAnimationFrame(check)
      })
    },
    capture,
  )
  document.addEventListener(
    'beforeinput',
    (e) => {
      if (!(e.target instanceof Element) || !(e instanceof InputEvent) || e.data !== 'x') return
      const kind = e.target.closest('textarea.composer-field') ? 'chat' : e.target.closest('.cm-content') ? 'IDE' : null
      const t = performance.now()
      if (kind) requestAnimationFrame(() => typing.push([Date.now(), performance.now() - t, kind]))
    },
    capture,
  )
  let last = performance.now(),
    prev = 0
  const timer = window.setInterval(() => {
    const t = performance.now()
    delays.push([Date.now(), t - last])
    last = t
  }, 20)
  let frame = requestAnimationFrame(function sample(t) {
    if (prev) frames.push([Date.now(), t - prev])
    prev = t
    frame = requestAnimationFrame(sample)
  })
  const observer = new PerformanceObserver((l) =>
    l.getEntries().forEach((x) => longs.push([Math.round(performance.timeOrigin + x.startTime), x.duration])),
  )
  observer.observe({ entryTypes: ['longtask'] })
  return () => {
    controller.abort()
    clearInterval(timer)
    cancelAnimationFrame(frame)
    observer.disconnect()
    return { frames, longs, delays, methods, typing, reopened }
  }
}

test('multi-paper dock impact on typing, editing and warm kernels', async ({ dawn }, info) => {
  const { page, app, workspace } = dawn
  let phase = 'prepare'
  const stages: [string, number][] = []
  const mark = (name: string) => {
    phase = name
    stages.push([name, Date.now()])
  }
  const report = {
    stages,
    samples: [] as { phase: string; kind: string; t: number; ms: number; file?: string }[],
    actions: [] as { file: string; hash: string; length: number; pages: number }[],
    errors: 0,
    missedSamples: 0,
    passed: false,
  }
  page.on('pageerror', () => {
    report.errors++
  })
  const measure = async (kind: string, act: () => Promise<unknown>, file?: string) => {
    const t = Date.now(),
      start = performance.now()
    await act()
    report.samples.push({ phase, kind, t, ms: performance.now() - start, ...(file ? { file } : {}) })
  }
  const invoke = async <T = void>(op: string, req: unknown): Promise<T> => {
    const result = await page.evaluate(({ op, req }) => window.dawn!.invoke(op, req), { op, req })
    if (!result.ok) throw Error(op)
    return result.data as T
  }

  try {
    const corpus = prepare(folder!, workspace)
    const count = corpus.length
    Object.assign(report, { corpus })
    await page.setViewportSize({ width: 1560, height: 1010 })
    const script =
      'from math import sqrt\n' +
      Array.from({ length: 320 }, (_, i) => 'obs_' + i + ' = sqrt(' + i + ')').join('\n') +
      '\n# standalone-check '
    const path = join(workspace, 'model.py')
    writeFileSync(path, script)
    await invoke('setInterpreter', { language: 'R', path: r })
    await invoke('setInterpreter', { language: 'python', path: python })
    await 在项目里开会话(page)
    const sessionId = (await invoke<TaskSummary[]>('listTasks', {}))[0]?.sessionId
    if (!sessionId) throw Error('No active session')
    const snap = () => invoke<SessionSnapshot>('subscribeSession', { sessionId })
    const run = (language: 'R' | 'python', code: string) => invoke('runInKernel', { sessionId, language, code })
    const instances = (s: SessionSnapshot) => s.kernels?.map((k) => [k.language, k.kernelInstanceId]).sort()
    await run('python', 'import math\nperf_check = sum(range(10001))')
    await run('R', 'perf_check <- sum(0:10000)')
    if (workload && !['control', 'papers'].includes(workload)) throw Error('Unknown workload')
    if (process.env.DAWN_STUDY_PERF_PYTHON && !['forest', 'mantel'].includes(process.env.DAWN_STUDY_PERF_PYTHON))
      throw Error('Unknown Python workload')
    const load = workload ? ecologyLoad(workspace, run) : undefined
    const activity: { busy: boolean; kernel: boolean; pressure: boolean; t: number }[] = []
    const signals: Promise<unknown>[] = []
    if (load) {
      mark('warmup')
      await load.warm()
      Object.assign(report, {
        workload,
        pythonLoad: process.env.DAWN_STUDY_PERF_PYTHON === 'mantel' ? 'mantel' : 'forest',
        jobs: load.jobs,
        activity,
      })
      // A hidden renderer can retire before the slow kernel finishes. Record
      // transitions as they arrive, including the first one on a cold load.
      app.on('window', (win) => {
        signals.push(
          (async () => {
            await win.exposeFunction(
              'recordTestActivity',
              (busy: boolean, kernel: boolean, pressure: boolean, t: number) => {
                activity.push({ busy, kernel, pressure, t })
              },
            )
            await win.waitForFunction(() => !!window.literature, null, { timeout: 10000 })
            await win.evaluate(() => {
              const record = (
                window as typeof window & {
                  recordTestActivity: (busy: boolean, kernel: boolean, pressure: boolean, t: number) => Promise<void>
                }
              ).recordTestActivity
              window.literature!.onAnalysisBusy((busy, kernel, high) => {
                void record(busy, !!kernel, !!high, Date.now())
              })
            })
          })().catch(() => {}),
        )
      })
    }
    const initial = instances(await snap())
    expect(initial).toHaveLength(2)
    const chat = page.locator('main.main textarea.composer-field')
    const editor = page.getByRole('textbox', { name: '脚本代码编辑器', exact: true })
    const button = (name: string, scope: Page | Locator = page) =>
      scope.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
    const ide = () => page.keyboard.press('ControlOrMeta+Shift+l')
    const dock = page.locator('.dock-reading')
    const reader = dock.locator('.study-reader')
    const ready = () => expect(reader.locator('canvas[data-rendered=true]').first()).toBeVisible({ timeout: 12000 })
    await chat.fill('分析草稿 ')
    await 进坞(page, '文件')
    await button('刷新当前文件夹和文件内容').click()
    await page.locator('.tree-row').filter({ hasText: 'model.py' }).first().click()
    await button('编辑脚本').click()
    await expect(editor).toBeVisible()

    const debug = await page.context().newCDPSession(page)
    const imports = await app.evaluateHandle(({ app }, channel) => {
      const events: { busy: boolean; t: number }[] = []
      app.on('web-contents-created', (_, wc) =>
        wc.ipc.on(channel, (_event, _id, busy: boolean) => events.push({ busy, t: Date.now() })),
      )
      return events
    }, literatureChannels.dockImport)
    const vitals = await page.evaluateHandle(observe)
    // Electron process working sets in MiB, including GPU and helpers. Their sum
    // can count shared pages twice and excludes the separate R/Python processes.
    const snapshot = async (tag?: string) => {
      const m = await app.evaluate(({ app, BrowserWindow }) => {
        const names = new Map(
          BrowserWindow.getAllWindows().map(
            (w) =>
              [
                w.webContents.getOSProcessId(),
                w.webContents.getURL().includes('study.html') ? 'study' : 'host',
              ] as const,
          ),
        )
        return app.getAppMetrics().map((p) => ({
          pid: p.pid,
          t: names.get(p.pid) ?? p.type,
          m: p.memory.workingSetSize / 1024,
          cpu: p.cpu.percentCPUUsage,
        }))
      })
      const h = await debug.send('Runtime.getHeapUsage')
      return {
        time: Date.now(),
        tag,
        phase,
        workers: page.workers().length,
        win: app.windows().length,
        rss: m.reduce((a, b) => a + b.m, 0),
        host: m.find((x) => x.t === 'host')?.m,
        study: m.find((x) => x.t === 'study')?.m ?? 0,
        heap: h.usedSize / 1048576,
        buffers: h.backingStorageSize / 1048576,
        m,
      }
    }
    const mem: Awaited<ReturnType<typeof snapshot>>[] = []
    const memory = async (tag?: string) => {
      const item = await snapshot(tag)
      mem.push(item)
      return item
    }
    let sampling: Promise<void> | undefined
    const timer = setInterval(() => {
      sampling ??= memory()
        .then(
          () => {},
          () => {
            report.missedSamples++
          },
        )
        .finally(() => {
          sampling = undefined
        })
    }, 300)

    const type = async (el: Locator, kind: 'chat' | 'IDE', n = 24) => {
      await el.focus()
      await el.press('ControlOrMeta+a')
      await el.press('ArrowRight')
      for (let i = 0; i < n; i++) {
        await measure(kind, () => page.keyboard.insertText('x'))
        await pause(28)
      }
    }
    const compute = async (n = 4) => {
      for (let i = 0; i < n; i++) {
        await measure('python', () =>
          run('python', 'assert perf_check==50005000\nprint("PY_PERF",sum(i*i for i in range(10001)))'),
        )
        await pause(55)
        await measure('R', () =>
          run('R', 'stopifnot(perf_check==50005000);cat("R_PERF",sprintf("%.0f",sum((0:10000)^2)))'),
        )
        await pause(100)
      }
    }
    const pair = () => Promise.all([compute(), type(chat, 'chat').then(() => type(editor, 'IDE'))])
    const edit = async () => {
      await type(chat, 'chat')
      await type(editor, 'IDE')
    }
    const analyze = async () => {
      const b = await readerTool(reader, '深度解析')
      await measure('method', async () => {
        await b.click()
        await reader.locator('.study-procedure').waitFor({ timeout: 8000 })
      })
    }
    const panel = page.getByRole('button', { name: /^面板/ }).first()
    const close = async () => {
      await panel.click()
      await expect(dock).toHaveCount(0)
    }

    try {
      await compute(1)
      await pause(1000)
      mark('baseline')
      const before = await memory('before')
      if (load) await edit()
      else await pair()
      await memory('base')
      if (load && workload === 'control') {
        mark('import')
        await Promise.all([load.pair('import'), edit()])
        mark('deep')
        await Promise.all([load.pair('deep'), type(chat, 'chat', 6 * Math.ceil(count / 4))])
        mark('reading')
        await type(chat, 'chat')
        await edit()
        const clean = readFileSync(path, 'utf8') === script
        const after = await snap()
        expect(instances(after)).toEqual(initial)
        expect(clean).toBe(true)
        await expect(editor).toContainText('standalone-check ' + 'x'.repeat(72))
        expect(await chat.inputValue()).toBe('分析草稿 ' + 'x'.repeat(96 + 6 * Math.ceil(count / 4)))
        expect(report.errors).toBe(0)
        expect(dawn.requests).toHaveLength(0)
        expect(app.windows().length).toBe(before.win)
        report.passed = true
        return
      }
      mark('choose')
      await 进坞(page, '文件')
      for (const { file } of corpus)
        await page
          .locator('.tree-row[data-file-kind=pdf]')
          .filter({ hasText: file })
          .click({ modifiers: ['ControlOrMeta'] })
      await memory('selected')
      mark('import')
      const importWork = load?.pair('import').then(
        () => true,
        () => false,
      )
      if (load) await pause(450)
      await button('在文献坞精读').click()
      await ide()
      await expect(editor).toBeVisible()
      if (load) await edit()
      else await pair()
      await expect
        .poll(async () => (await imports.jsonValue()).some((i) => !i.busy), { timeout: 130000, intervals: [220, 340] })
        .toBe(true)
      if (load) expect(await importWork).toBe(true)
      await memory('imported')
      mark('show')
      await 进坞(page, '文献')
      await expect(dock.getByRole('tab')).toHaveCount(count)
      await ready()
      await memory('ready')
      mark('deep')
      const deepWork = load?.pair('deep').then(
        () => true,
        () => false,
      )
      if (load) await pause(350)
      for (const [i, { file }] of corpus.entries()) {
        const tab = dock.getByRole('tab', { name: file, exact: true })
        await measure(
          'showPaper',
          async () => {
            await tab.click()
            await expect(tab).toHaveAttribute('aria-selected', 'true')
            await ready()
          },
          file,
        )
        await analyze()
        const text = await reader.locator('.study-procedure').innerText()
        const hash = createHash('sha256').update(text).digest('hex').slice(0, 12)
        const pages = Number(await reader.getByRole('spinbutton', { name: 'PDF 页码' }).getAttribute('max'))
        report.actions.push({ file, hash, length: text.length, pages })
        if (i % 4 === 0) {
          await type(chat, 'chat', 6)
          if (!load) await compute(1)
        }
        if (i % 5 === 4) await memory('deep' + (i + 1))
      }
      mark('search')
      await button('文献提问', dock).click()
      if (count > 1) await button('跨篇比较', dock).click()
      await dock
        .getByLabel('文献问题')
        .fill('比较这些论文的科学问题、实验设计及统计方法。soil carbon grassland biomass sampling methods')
      await measure('search', async () => {
        await button('查找原文', dock).click()
        await expect(button('加入会话草稿', dock)).toBeVisible({ timeout: 40000 })
      })
      await memory('query')
      await button('文献提问', dock).click()
      const dismiss = button('关闭对照区', reader)
      if (await dismiss.isVisible()) await dismiss.click()
      mark('reading')
      if (load) {
        await type(chat, 'chat')
        expect(await deepWork).toBe(true)
        await Promise.all(signals)
        for (const phase of ['import', 'deep']) {
          const tasks = load.jobs.filter((j) => j.phase === phase)
          const start = Math.min(...tasks.map((j) => j.start))
          const end = Math.max(...tasks.map((j) => j.end))
          const seen = activity.filter((s) => s.t < end)
          // A renderer already reporting active at task start needn't send a second notification.
          expect(seen.some((s) => s.kernel && s.busy && s.t >= start - 1500)).toBe(true)
          expect(seen.filter((s) => s.t > start + 300 && !s.kernel)).toEqual([])
        }
      } else await Promise.all([compute(), type(chat, 'chat')])
      await memory('preClose')
      mark('close')
      await close()
      const closed = Date.now()
      const releases = []
      const checkpoints = load ? [0, 1000, 3000, 6000] : [0, 1000, 3000, 6000, 12000, 20000]
      for (const t of checkpoints) {
        await pause(Math.max(0, t - (Date.now() - closed)))
        const item = await memory('close' + t)
        if (t === checkpoints.at(-1)) releases.push(item)
      }
      mark('reopen')
      for (let i = 1; i <= (load ? 0 : 3); i++) {
        await measure('reopen', async () => {
          await panel.click()
          await ready()
          await expect(dock.getByRole('tab')).toHaveCount(count)
        })
        await analyze()
        await memory('open' + i)
        await close()
        await pause(3500)
        releases.push(await memory('shut' + i))
      }
      await ide()
      await expect(editor).toBeVisible()
      // Allow the dock width transition to finish before selecting the script tail.
      await page.locator('.body').evaluate(async (el) => {
        await Promise.all(el.getAnimations().map((animation) => animation.finished.catch(() => {})))
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      })
      mark('after')
      if (load) await edit()
      else await pair()
      await memory('final')

      const after = await snap()
      const output = after.items
        .flatMap((x) => (x.type === 'kernelOutput' && x.output.kind === 'stream' ? [x.output.text] : []))
        .join('')
      const py = (output.match(/PY_PERF\s+333383335000/g) ?? []).length
      const r = (output.match(/R_PERF\s+333383335000/g) ?? []).length
      const requests = dawn.requests.length
      const unchanged = readFileSync(path, 'utf8') === script
      Object.assign(report, { results: { py, r, requests, unchanged } })
      const rounds = Math.ceil(count / 4)
      expect([py, r]).toEqual(load ? [1, 1] : [17 + rounds, 17 + rounds])
      expect(instances(after)).toEqual(initial)
      expect(unchanged).toBe(true)
      await expect(editor).toContainText('standalone-check ' + 'x'.repeat(72))
      expect(await chat.inputValue()).toBe('分析草稿 ' + 'x'.repeat(96 + 6 * rounds))
      for (const item of releases) {
        expect(item.win).toBe(before.win)
        expect(item.study).toBe(0)
        expect(item.workers).toBe(before.workers)
      }
      expect(report.errors).toBe(0)
      expect(requests).toBe(0)
      report.passed = true
    } finally {
      clearInterval(timer)
      await sampling
      const events = await imports.jsonValue().catch(() => [])
      const observations = await vitals.evaluate((stop) => stop()).catch(() => null)
      const reopenStart = stages.find(([name]) => name === 'reopen')?.[1] ?? Infinity
      if (observations) observations.reopened = observations.reopened.filter(([at]) => at >= reopenStart)
      Object.assign(report, { mem, imports: events, vitals: observations })
      await debug.detach().catch(() => {})
    }
  } catch {
    // Do not rethrow Playwright snapshots, the OS error text or user-provided paths.
    const failure = Error('Dock benchmark failed at ' + phase)
    failure.stack = failure.message
    throw failure
  } finally {
    mark('end')
    writeFileSync(info.outputPath('study-dock.json'), JSON.stringify(report))
  }
})
