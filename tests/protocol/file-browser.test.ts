import { describe, expect, it } from 'vitest'
import { OPERATIONS, 只读模式该拦 } from '../../src/protocol/operations.js'
import { WORKBENCH_PROTOCOL_VERSION } from '../../src/protocol/version.js'

describe('user browser protocol', () => {
  it('limits dock commands to one owner with explicit remote scope and safe rename components', () => {
    const request = OPERATIONS.manageBrowserEntry.request
    const command = { action: 'rename', source: '/project/a', name: 'b' }
    expect(request.safeParse({ projectId: 'p', command }).success).toBe(true)
    expect(request.safeParse({ connectionId: 'ssh', remoteRoot: '/project', command }).success).toBe(true)
    expect(request.safeParse({ connectionId: 'ssh', command }).success).toBe(false)
    expect(request.safeParse({ projectId: 'p', sessionId: 's', command }).success).toBe(false)
    expect(request.safeParse({ sessionId: 's', command: { ...command, name: '../escape' } }).success).toBe(false)
    expect(只读模式该拦('manageBrowserEntry')).toBe(true)
  })

  it('requires the observed session and an absolute remote project path', () => {
    const operation = OPERATIONS.setRemoteProject
    const selection = { sessionId: "s", connectionId: "c", path: "/data/实验 1", expectedCwd: "/home/u", expectedProject: null }
    expect(operation.request.safeParse(selection).success).toBe(true)
    for (const bad of [{ path: "data" }, { path: "/data\n" }, { projectId: "local" }, { sessionId: "" }, { connectionId: "" }, { expectedCwd: undefined }])
      expect(operation.request.safeParse({ ...selection, ...bad }).success).toBe(false)
    expect(只读模式该拦("setRemoteProject")).toBe(true)
  })

  it('validates the directory owner and binds remote setup to the session and preview', () => {
    const create = OPERATIONS.createBrowserDirectory.request
    const folder = { connectionId: 'ssh', path: '/home/user', name: 'project' }
    expect(create.safeParse(folder).success).toBe(true)
    const serverProject = { description: '  server project  ' }
    expect(create.parse({ ...folder, serverProject }).serverProject?.description).toBe('server project')
    expect(create.safeParse({ projectId:'p', path:'/tmp', name:'local', serverProject }).success).toBe(false)
    expect(create.safeParse({ ...folder, serverProject:{ description:'x'.repeat(4001) } }).success).toBe(false)
    expect(create.safeParse({ ...folder, name: '../escape' }).success).toBe(false)
    expect(create.safeParse({ ...folder, projectId: 'local' }).success).toBe(false)
    expect(只读模式该拦('createBrowserDirectory')).toBe(true)
    const init = OPERATIONS.initScienceLayout.request
    expect(init.safeParse({ remoteSessionId: 's', revision: 'r' }).success).toBe(true)
    expect(init.safeParse({ remoteSessionId: 's' }).success).toBe(false)
    expect(init.safeParse({ remoteSessionId: 's', projectId: 'p', revision: 'r' }).success).toBe(false)
    expect(init.safeParse({ remoteSessionId: 's', path: '/', revision: 'r' }).success).toBe(false)
  })
  it('only accepts a session for report generation', () => {
    expect(只读模式该拦("interpretAnalysis")).toBe(true)
    expect(只读模式该拦("generateAnalysisReport")).toBe(true)
    expect(OPERATIONS).not.toHaveProperty('deepAnalysisReport')
    const request = OPERATIONS.generateAnalysisReport.request
    expect(request.safeParse({sessionId:'s'}).success).toBe(true)
    expect(request.safeParse({sessionId:'s',path:'elsewhere'}).success).toBe(false)
    expect(request.safeParse({sessionId:'s',evidence:'injected text'}).success).toBe(false)
  })
  it('registers the browser operations with one explicit owner', () => {
    expect(WORKBENCH_PROTOCOL_VERSION).toBe('8.86')
    for (const op of ['browseDirectory', 'readBrowserFile', 'searchBrowserFiles'] as const) {
      const request = OPERATIONS[op].request
      const fields = { path: '/tmp/data.txt', ...(op === 'searchBrowserFiles' ? { query: 'data' } : {}) }
      for (const owner of [{ projectId: 'p' }, { sessionId: 's' }, { connectionId: 'c' }]) expect(request.safeParse({ ...owner, ...fields }).success).toBe(true)
      expect(request.safeParse(fields).success).toBe(false)
      expect(request.safeParse({ projectId: 'p', sessionId: 's', ...fields }).success).toBe(false)
      expect(OPERATIONS[op].mutating).toBe(false)
    }
    expect(OPERATIONS.browseDirectory.request.parse({ connectionId: 'c', initialPath: '/home/user/project' })).toEqual({ connectionId: 'c', initialPath: '/home/user/project', path: '' })
    expect(OPERATIONS.readBrowserFile.request.safeParse({ projectId: 'p', path: '' }).success).toBe(false)
  })
  it('requires actual modification metadata on browser entries like legacy listings', () => {
    const listing = { path: '/workspace', parentPath: '/', projectPath: '/workspace', ignored: 0, omitted: 0 }
    const entry = { name: 'result.txt', kind: 'file' }
    expect(OPERATIONS.browseDirectory.response.safeParse({ ...listing, entries: [entry] }).success).toBe(false)
    expect(OPERATIONS.browseDirectory.response.safeParse({ ...listing, entries: [{ ...entry, modifiedAt: '2026-11-15T00:00:00.000Z' }] }).success).toBe(true)
  })

  it('requires local absolute paths for system opening and blocks it in read-only mode', () => {
    expect(OPERATIONS.openBrowserFile.request.safeParse({ sessionId: 's', path: '/tmp/file.txt' }).success).toBe(true)
    expect(OPERATIONS.openBrowserFile.request.safeParse({ projectId: 'p', path: 'C:/data/file.txt' }).success).toBe(true)
    expect(OPERATIONS.openBrowserFile.request.safeParse({ projectId: 'p', path: '//server/share/file.txt' }).success).toBe(true)
    expect(OPERATIONS.openBrowserFile.request.safeParse({ projectId: 'p', path: 'file.txt' }).success).toBe(false)
    expect(OPERATIONS.openBrowserFile.request.safeParse({ connectionId: 'c', path: '/tmp/file.txt' }).success).toBe(false)
    expect(OPERATIONS.openBrowserFile.mutating).toBe(false)
    expect(只读模式该拦('openBrowserFile')).toBe(true)
  })
})

describe('code document protocol', () => {
  it('requires one explicit owner, full text and expected version; blocks saves in readonly mode', () => {
    expect(WORKBENCH_PROTOCOL_VERSION).toBe('8.86')
    for (const owner of [{ projectId: 'p' }, { sessionId: 's' }, { connectionId: 'c' }]) {
      expect(OPERATIONS.readCodeDocument.request.safeParse({ ...owner, path: '/tmp/x.py' }).success).toBe(true)
      expect(OPERATIONS.saveCodeDocument.request.safeParse({ ...owner, path: 'x.py', text: '', expectedVersion: null }).success).toBe(true)
    }
    for (const op of ['readCodeDocument', 'saveCodeDocument'] as const) {
      const fields = op === 'saveCodeDocument' ? { text: '', expectedVersion: null } : {}
      expect(OPERATIONS[op].request.safeParse({ path: 'x', ...fields }).success).toBe(false)
      expect(OPERATIONS[op].request.safeParse({ projectId: 'p', sessionId: 's', path: 'x', ...fields }).success).toBe(false)
    }
    expect(OPERATIONS.saveCodeDocument.request.safeParse({ projectId: 'p', path: 'x', text: '' }).success).toBe(false)
    expect(OPERATIONS.saveCodeDocument.request.safeParse({ projectId: 'p', path: 'x', text: '', expectedVersion: 'x' }).success).toBe(true)
    const rerun={path:'/work/a.py',text:'',expectedVersion:'a'.repeat(64),runSessionId:'s'}
    expect(OPERATIONS.saveCodeDocument.request.safeParse({...rerun,connectionId:'c'}).success).toBe(true)
    expect(OPERATIONS.saveCodeDocument.request.safeParse({...rerun,projectId:'p'}).success).toBe(false)
    expect(OPERATIONS.saveCodeDocument.request.safeParse({...rerun,connectionId:'c',expectedVersion:null}).success).toBe(false)
    expect(只读模式该拦('saveCodeDocument')).toBe(true)
    expect(只读模式该拦('readCodeDocument')).toBe(false)
  })
})
