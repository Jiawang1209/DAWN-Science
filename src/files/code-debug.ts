import { realpath } from 'node:fs/promises'
import { sep, resolve, relative, isAbsolute } from 'node:path'
import { framed } from './code-rpc.js'
import { readLocalCodeDocument } from './code-document.js'
import type { DebugInput, DebugResult } from '../protocol/code-assist.js'
import { UserFacingError } from '../errors.js'

type Start = Extract<DebugInput, { action: 'start' }>
function adapter(python: string, root: string, path: string, opts: Start) {
  const snapshot: DebugResult = { state: 'starting', frames: [], locals: [], output: '' }
  let seq = 0,
    thread = 0,
    ended = false
  const pending = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>()
  const add = (s: string) => (snapshot.output = (snapshot.output + s).slice(-6000))
  const fail = (e: unknown) => {
    if (!ended) {
      snapshot.state = 'failed'
      add(String(e))
      stop()
    }
  }
  const rpc = framed(
    python,
    ['-I', '-B', '-m', 'debugpy.adapter'],
    (p) => {
      if (p.type === 'response') {
        const id = Number(p.request_seq),
          w = pending.get(id)
        pending.delete(id)
        if (!p.success) w?.fail(Error(String(p.message)))
        else w?.ok(p.body)
        return
      }
      const data = p.body as { category: string; output: string; threadId: number } | undefined
      switch (p.event) {
        case 'initialized':
          void configure().catch(fail)
          break
        case 'output':
          if (data && ['stdout', 'stderr'].includes(data.category)) add(data.output)
          break
        case 'stopped':
          thread = data!.threadId
          void inspect().catch(fail)
          break
        case 'exited':
        case 'terminated':
          if (!ended) {
            snapshot.state = 'finished'
            stop()
          }
          break
      }
    },
    (e) => {
      for (const task of pending.values()) task.fail(e)
      pending.clear()
      if (!ended) {
        ended = true
        snapshot.state = 'failed'
        add(String(e))
      }
    },
  )
  function send<T = unknown>(command: string, args: Record<string, unknown>) {
    return new Promise<T>((resolve, reject) => {
      const id = ++seq
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(Error(command + ' timeout'))
      }, 15000)
      pending.set(id, {
        ok: (v) => {
          clearTimeout(timer)
          resolve(v as T)
        },
        fail: (e) => {
          clearTimeout(timer)
          reject(e)
        },
      })
      rpc.send({ type: 'request', seq: id, command, arguments: args })
    })
  }
  function stop() {
    if (ended) return
    ended = true
    if (snapshot.state !== 'failed') snapshot.state = 'finished'
    void send('disconnect', { terminateDebuggee: true })
      .catch(() => {})
      .finally(() => rpc.close())
    setTimeout(() => rpc.close(), 3000).unref()
  }
  async function configure() {
    const r = await send<{ breakpoints: { verified: boolean }[] }>('setBreakpoints', {
      source: { path },
      breakpoints: opts.breaks.map((line) => ({ line })),
    })
    if (r.breakpoints.some((b) => !b.verified)) throw Error('Unverified breakpoint')
    snapshot.state = 'running'
    await send('configurationDone', {})
  }
  async function inspect() {
    const { stackFrames } = await send<{
      stackFrames: { id: number; line: number; name: string; source?: { path?: string } }[]
    }>('stackTrace', { threadId: thread, levels: 12 })
    const frames = stackFrames.map((f) => ({ line: f.line, name: f.name, path: f.source?.path ?? '' }))
    const { scopes } = await send<{ scopes: { name: string; variablesReference: number }[] }>('scopes', {
      frameId: stackFrames[0]!.id,
    })
    const scope = scopes.find((s) => s.name === 'Locals') ?? scopes[0]
    const locals = scope
      ? (
          await send<{ variables: { name: string; value: string }[] }>('variables', {
            variablesReference: scope.variablesReference,
            count: 50,
          })
        ).variables
          .slice(0, 50)
          .map((v) => ({ name: v.name, value: v.value.slice(0, 240) }))
      : []
    if (!ended) Object.assign(snapshot, { state: 'paused', frames, locals })
  }
  void send('initialize', {
    adapterID: 'debugpy',
    clientID: 'dawn',
    linesStartAt1: true,
    columnsStartAt1: true,
    pathFormat: 'path',
    supportsRunInTerminalRequest: false,
  })
    .then(() => {
      if (!ended)
        return send('launch', {
          name: 'DAWN',
          type: 'debugpy',
          request: 'launch',
          program: path,
          cwd: root,
          python: [python],
          console: 'internalConsole',
          redirectOutput: true,
          stopOnEntry: !opts.breaks.length,
          justMyCode: true,
        })
    })
    .catch(fail)
  let expire: NodeJS.Timeout
  return {
    step(action: DebugInput['action']) {
      clearTimeout(expire)
      expire = setTimeout(stop, 60000)
      expire.unref()
      if (action === 'stop') stop()
      else if (snapshot.state === 'paused' && ['next', 'stepIn', 'stepOut', 'continue'].includes(action)) {
        Object.assign(snapshot, { state: 'running', frames: [], locals: [] })
        void send(action, { threadId: thread }).catch(fail)
      }
      return { ...snapshot }
    },
  }
}

export function debugSessions() {
  const jobs = new Map<string, { ticket: string; adapter: ReturnType<typeof adapter>; timer: NodeJS.Timeout }>()
  return async (root: string, python: string | undefined, q: DebugInput): Promise<DebugResult> => {
    const key = q.sessionId
    if (q.action === 'start') {
      if (!python) throw new UserFacingError('Python interpreter unavailable')
      const workspace = await realpath(root)
      const path = await realpath(resolve(workspace, q.path))
      const rel = relative(workspace, path)
      if (!rel || isAbsolute(rel) || rel.startsWith('..' + sep) || !path.endsWith('.py'))
        throw new UserFacingError('Script outside project')
      const file = await readLocalCodeDocument(workspace, path)
      if (file.path !== path.split(sep).join('/') || file.version !== q.version)
        throw new UserFacingError('Save the Python script inside the workspace first')
      if (jobs.has(key)) throw new UserFacingError('Another debug session is active')
      const timer = setTimeout(() => jobs.delete(key), 65000)
      timer.unref()
      jobs.set(key, { ticket: q.ticket, adapter: adapter(python, workspace, path, q), timer })
    }
    const job = jobs.get(key)
    if (!job || job.ticket !== q.ticket) throw new UserFacingError('Debug session unavailable')
    job.timer.refresh()
    const result = job.adapter.step(q.action)
    if (result.state === 'finished' || result.state === 'failed') {
      clearTimeout(job.timer)
      jobs.delete(key)
    }
    return result
  }
}
