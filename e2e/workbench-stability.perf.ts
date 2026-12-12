import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { test, expect } from './fixtures.js'

test.use({ dawnOptions: { realKernels:true } })

test('switching projects keeps drafts, outputs and live kernels isolated', async ({ dawn }, info) => {
  const { app, page, dir } = dawn
  const minutes = Number(process.env.DAWN_STABILITY_MINUTES)
  test.skip(!process.env.DAWN_E2E_PYTHON || !process.env.DAWN_E2E_R || !Number.isFinite(minutes),
    'Set DAWN_E2E_PYTHON, DAWN_E2E_R and DAWN_STABILITY_MINUTES (0 for smoke, 480 for endurance)')
  expect(minutes).toBeGreaterThanOrEqual(0)
  expect(minutes).toBeLessThanOrEqual(480)
  test.setTimeout(minutes * 60000 + 180000)
  const projects = await page.evaluate(async ({dir, python, r}) => {
    async function call(op:string, data:Record<string,unknown>) {
      const response = await window.dawn!.invoke(op,data)
      if (!response.ok) throw Error(JSON.stringify(response.error))
      return response.data as any
    }
    const agentId = (await call('getProviders',{})).agents[0].agentId
    const projects = []
    for (const language of ['python','R'] as const) {
      const name = 'stability-' + language
      await call('setInterpreter',{language,path:language === 'R' ? r : python})
      const {workspace} = await call('createProject',{parentDirectory:dir,name,scienceLayout:false})
      const {sessionId} = await call('createTask',{workspace,agentId})
      projects.push({name,sessionId,language})
    }
    return projects
  },{dir,python:process.env.DAWN_E2E_PYTHON,r:process.env.DAWN_E2E_R})
  await page.reload()
  const started = Date.now()
  const log = info.outputPath('stability.jsonl')
  const pids = new Map<string,number>()
  const warm: number[] = []
  let round = 0
  do {
    const switches = []
    for (const {name,sessionId,language} of projects) {
      const start = Date.now()
      const project = page.locator('.proj-list .proj-item').filter({hasText:name})
      if (!await project.locator('.proj-session-list').count()) await project.locator('.row').first().click()
      await project.locator('.proj-session-list .sess-item .row').first().click()
      const chat = page.locator('main.main .conversation')
      await expect(chat).toHaveAttribute('data-quote-session-id',sessionId)
      const box = chat.locator('.composer textarea')
      await expect(box).toHaveValue(round ? name + '-' + round : '')
      switches.push(Date.now()-start)
      await box.fill(name + '-' + (round+1))
      const base = language === 'R' ? 200000 : 100000
      const print = language === 'R' ? 'cat(counter, Sys.getpid(), "\\n")' : 'print(counter, __import__("os").getpid())'
      const code = (round ? '' : 'counter = ' + base + '\n') + 'counter = counter + 1\n' + print
      const result = await page.evaluate(req => window.dawn!.invoke('runInKernel',req),{language,sessionId,code})
      expect(result.ok).toBe(true)
      const output = chat.locator('.kout-text').last()
      await expect(output).toHaveText(new RegExp('^' + (base+round+1) + ' +[0-9]+\\s*$'),{timeout:30000})
      const pid = Number((await output.innerText()).trim().split(/\s+/)[1])
      expect(pid).toBeGreaterThan(1)
      if (round) expect(pid).toBe(pids.get(language))
      else pids.set(language,pid)
      await expect(chat.locator('.kout-text').filter({hasText:language === 'R' ? /^1\d{5} / : /^2\d{5} /})).toHaveCount(0)
      await expect(box).toHaveValue(name + '-' + (round+1))
    }
    const processes = await app.evaluate(({app}) => app.getAppMetrics().map(m => ({
      type:m.type,pid:m.pid,workingSetKiB:m.memory.workingSetSize,
    })))
    const kernels = Array.from(pids, ([language,pid]) => {
      if (process.platform === 'win32') return {language,pid}
      const rssKiB = Number(execFileSync('ps', ['-o','rss=', '-p', String(pid)], {encoding:'utf8'}).trim())
      expect(rssKiB).toBeGreaterThan(0)
      return {language,pid,rssKiB}
    })
    if (round) warm.push(...switches)
    appendFileSync(log,JSON.stringify({kernels,round:++round,elapsedMs:Date.now()-started,switches,processes})+'\n')
    const remaining = minutes*60000-(Date.now()-started)
    if (remaining > 0) await page.waitForTimeout(Math.min(30000,minutes*60000/10,remaining))
  } while (round < 5 || Date.now()-started < minutes*60000)
  expect(new Set(pids.values()).size).toBe(2)
  await dawn.重开()
  for (const pid of pids.values()) {
    await expect.poll(() => {
      try { process.kill(pid,0); return true }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false; throw error }
    }, {timeout:15000}).toBe(false)
  }
  warm.sort((a,b) => a-b)
  const p95Ms = warm[Math.ceil(warm.length * 0.95) - 1]
  appendFileSync(log,JSON.stringify({switches:warm.length,p95Ms,rounds:round,kernelsReleased:pids.size})+'\n')
})
