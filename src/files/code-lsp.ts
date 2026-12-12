import { realpathSync, existsSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { framed } from './code-rpc.js'
import type { AssistInput, AssistResult } from '../protocol/code-assist.js'
import { UserFacingError } from '../errors.js'
type Location = {
  uri?: string
  targetUri?: string
  range?: { start: { line: number; character: number } }
  targetRange?: Location['range']
  message?: string
}
export async function queryLanguageServer(root: string, path: string, q: AssistInput, exe: string) {
  const r = q.language === 'R',
    uri = pathToFileURL(path).href
  const bins = ['basedpyright-langserver', 'pyright-langserver'].map((x) =>
    join(dirname(exe), x + (process.platform === 'win32' ? '.exe' : '')),
  )
  const bin = r ? exe : (bins.find((p) => existsSync(p)) ?? 'pyright-langserver')
  const result: AssistResult = {
    engine: r ? 'R languageserver' : 'Pyright',
    docs: '',
    signature: '',
    names: [],
    definitions: [],
    references: [],
    edits: [],
    issues: [],
  }
  function locations(entries: Location[] | Location | null, diagnostic = false) {
    return (Array.isArray(entries) ? entries : entries ? [entries] : []).slice(0, 100).flatMap((entry) => {
      try {
        const dest = diagnostic ? path : realpathSync(fileURLToPath(entry.uri ?? entry.targetUri ?? ''))
        if (!dest.startsWith(root + sep) || !/\.(py|r)$/i.test(dest)) return []
        const start = (entry.range ?? entry.targetRange)!.start
        return [
          {
            path: dest.split(sep).join('/'),
            line: start.line + 1,
            column: start.character,
            label: entry.message?.slice(0, 400) ?? '',
          },
        ]
      } catch {
        return []
      }
    })
  }
  let seq = 0
  const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  const rpc = framed(
    bin,
    r ? ['--vanilla', '--slave', '-e', 'languageserver::run()'] : ['--stdio'],
    (p) => {
      if (p.method === 'textDocument/publishDiagnostics') {
        const args = p.params as { uri: string; diagnostics: Location[] }
        if (args.uri === uri) result.issues = locations(args.diagnostics, true)
      } else if (p.method && p.id != null) {
        const settings = { pythonPath: exe, analysis: { diagnosticMode: 'openFilesOnly' } }
        const response =
          p.method === 'workspace/configuration'
            ? (p.params as { items: { section: string }[] }).items.map((i) => (i.section === 'python' ? settings : {}))
            : null
        rpc.send({ jsonrpc: '2.0', id: p.id, result: response })
      } else if (typeof p.id === 'number') {
        const w = waiting.get(p.id)
        waiting.delete(p.id)
        if (p.error && p.id === 1) w?.reject(Error('Initialization failed'))
        else w?.resolve(p.result)
      }
    },
    (e) => {
      for (const w of waiting.values()) w.reject(e)
      waiting.clear()
    },
  )
  function call<T>(method: string, params: unknown) {
    return new Promise<T>((resolve, reject) => {
      const id = ++seq
      waiting.set(id, { resolve: (v) => resolve(v as T), reject })
      rpc.send({ jsonrpc: '2.0', id, method, params })
    })
  }
  const timer = setTimeout(() => rpc.close(Error('Language server timeout')), 15000)
  try {
    await call('initialize', {
      processId: process.pid,
      rootUri: pathToFileURL(root).href,
      capabilities: { workspace: { configuration: true } },
    })
    const notify = (method: string, params: unknown) => rpc.send({ jsonrpc: '2.0', method, params })
    notify('initialized', {})
    notify('workspace/didChangeConfiguration', { settings: { python: { pythonPath: exe } } })
    notify('textDocument/didOpen', { textDocument: { uri, languageId: r ? 'r' : 'python', version: 1, text: q.text } })
    const pos = { textDocument: { uri }, position: { line: q.line - 1, character: q.column } }
    const [defs, refs, help, signature, items] = await Promise.all([
      call<Location[]>('textDocument/definition', pos),
      call<Location[]>('textDocument/references', { ...pos, context: { includeDeclaration: true } }),
      call<{ contents: { value: string } | string }>('textDocument/hover', pos),
      call<{ signatures: { label: string }[] }>('textDocument/signatureHelp', pos),
      call<{ items: { label: string }[] } | { label: string }[]>('textDocument/completion', pos),
    ])
    result.definitions = locations(defs)
    result.references = locations(refs)
    result.docs = (typeof help?.contents === 'string' ? help.contents : (help?.contents?.value ?? '')).slice(0, 1500)
    result.signature = signature?.signatures?.[0]?.label ?? ''
    result.names = (Array.isArray(items) ? items : (items?.items ?? [])).slice(0, 100).map((item) => item.label)
    return result
  } catch (e) {
    throw new UserFacingError(result.engine + ' · ' + String(e))
  } finally {
    clearTimeout(timer)
    rpc.close()
  }
}
