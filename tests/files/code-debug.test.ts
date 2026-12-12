import { it, expect } from 'vitest'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { debugSessions } from '../../src/files/code-debug.js'
import { readLocalCodeDocument } from '../../src/files/code-document.js'
it.runIf(process.env.TEST_JEDI)(
  'pauses at a real breakpoint, enters a function, steps out and finishes',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dap-'))
    const run = debugSessions(),
      python = process.env.TEST_JEDI,
      key = { sessionId: 's', ticket: 'test' }
    const poll = async () => {
      for (let i = 0; i < 180; i++) {
        const s = await run(dir, python, { action: 'state', ...key })
        if (s.state === 'failed') throw Error(s.output)
        if (s.state !== 'running' && s.state !== 'starting') return s
        await new Promise((r) => setTimeout(r, 75))
      }
      throw Error('timeout')
    }
    try {
      const path = join(dir, 'example.py')
      await writeFile(path, 'def f(a):\n    b=a+1\n    return b\nx=20\ny=f(x)\nprint(y)\n')
      const { version } = await readLocalCodeDocument(dir, path)
      await expect(run(dir, python, { ...key, action: 'start', path, version: 'stale', breaks: [5] })).rejects.toThrow()
      await run(dir, python, { ...key, action: 'start', path, version, breaks: [5] })
      const paused = await poll()
      expect(paused.frames[0]?.line, paused.output).toBe(5)
      expect(paused.locals.some((v) => v.name === 'x' && v.value === '20')).toBe(true)
      await run(dir, python, { ...key, action: 'stepIn' })
      expect((await poll()).frames[0]?.name).toBe('f')
      await run(dir, python, { ...key, action: 'next' })
      expect((await poll()).locals.some((v) => v.name === 'b')).toBe(true)
      await run(dir, python, { ...key, action: 'stepOut' })
      expect((await poll()).frames[0]?.name).toBe('<module>')
      await run(dir, python, { ...key, action: 'continue' })
      expect((await poll()).output).toContain('21')
    } finally {
      await run(dir, python, { ...key, action: 'stop' }).catch(() => {})
      await rm(dir, { recursive: true })
    }
  },
  45000,
)

it.runIf(process.env.TEST_JEDI)(
  'stops at entry, isolates tickets and rejects expired requests',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'dap-stop-'))
    const run = debugSessions(),
      python = process.env.TEST_JEDI
    const key = { sessionId: 'local', ticket: crypto.randomUUID() }
    try {
      const path = join(root, 'entry.py')
      await writeFile(path, 'print(100)\n')
      const { version } = await readLocalCodeDocument(root, path)
      const start = { ...key, action: 'start' as const, path, version, breaks: [] }
      await expect(run(root, undefined, start)).rejects.toThrow('interpreter')
      await run(root, python, start)
      await expect(run(root, python, { ...key, action: 'stop', ticket: crypto.randomUUID() })).rejects.toThrow(
        'unavailable',
      )
      await expect
        .poll(async () => (await run(root, python, { ...key, action: 'state' })).state, { timeout: 12000 })
        .toBe('paused')
      expect((await run(root, python, { ...key, action: 'stop' })).state).toBe('finished')
      await expect(run(root, python, { ...key, action: 'continue' })).rejects.toThrow('unavailable')
    } finally {
      await run(root, python, { ...key, action: 'stop' }).catch(() => {})
      await rm(root, { recursive: true })
    }
  },
  20000,
)
