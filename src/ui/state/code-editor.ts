import type { VariablesState } from '../panels.js'
import { acceptBlocks, type Revision } from '../code-revisions.js'
import { atom } from 'nanostores'
import { t } from '../i18n/index.js'
import { isAbsoluteFilePath, relativeFilePath } from '../file-navigation.js'
import { directReply, type ScriptDiffLine, scriptEditMarker, createLinkedScriptEditRequest, createScriptEditRequest, createScriptInsertRequest, scriptEditResult, splitLinkedScriptPrompt, type ScriptEditRequest } from '../code-editor-ai.js'

export type CodeOwner = { projectId?: string; sessionId?: string; connectionId?: string }
export interface EditorScope {
  key: string
  owner: CodeOwner
  sessionId?: string | undefined
  kind?: string | undefined
  label: string
  cwd?: string | undefined
}
export interface CodeSelection { from: number; to: number; text: string; fromLine?: number; toLine?: number; column?: number }
export interface CodeDocument {
  id: string
  scope: EditorScope
  draftPath?: string | undefined
  path?: string | undefined
  workspacePath?: string | undefined
  text: string
  savedText?: string | undefined
  version: string | null
  language: string
  saving: boolean
  running: boolean
  selection?: CodeSelection | undefined
  error?: string | undefined
  chatOnly?: boolean
  outputOpen: boolean
  lastEdit?:number
  reloadRevision?: number
  lastRun?: { stepRun?:boolean; elapsedMs?:number; snapshot: string; code: string; selection: boolean; from?: number; firstLine?: number; language: 'python' | 'R'; cellId?: string; error?: string } | undefined
}
export interface EditorServices {
  environment?: (sessionId:string, language:'python'|'R', instanceId:string) => Promise<import('../panels.js').EnvironmentState>
  sessionCells?: (sessionId: string) => readonly import('../../protocol/notebook-cells.js').Cell[]
  /** null while the session is inactive or the kernel is unavailable. */
  kernelRevision?: (sessionId:string,language:'python'|'R') => string | null
  analyze?: (q:import('../../protocol/code-assist.js').AssistInput)=>Promise<import('../../protocol/code-assist.js').AssistResult>
  searchScripts?: (sessionId:string,query:string,content:boolean)=>Promise<{matches:{path:string;line:number;snippet:string}[];truncated:boolean}>
  formatScript?: (sessionId:string,language:'python'|'R',text:string)=>Promise<string>
  variables?: (sessionId: string, language: 'python' | 'R',sample?:string,probe?:"inventory"|{symbol:string},offset?:number,column?:number) => Promise<VariablesState>
  suggest?: (sessionId: string, kind: 'inline' | 'selection' | 'project' | 'explain', context: string, ticket?: string) => Promise<string>
  debug?: (q:import('../../protocol/code-assist.js').DebugInput)=>Promise<import('../../protocol/code-assist.js').DebugResult>
  progress?: (sessionId:string,ticket:string,stop:boolean)=>Promise<{text:string}>
  read: (scope: EditorScope, path: string) => Promise<{ path: string; text: string; version: string }>
  save: (scope: EditorScope, path: string, text: string, expectedVersion: string | null, runSessionId?:string) => Promise<{ path: string; version: string; bytes: number }>
  run: (scope: EditorScope, language: 'python' | 'R', code: string, expectedCellId?:string, editor?: { script: string; version?: string } | { previewOnly: true }, stepRun?:boolean) => Promise<{ cellId: string }>
}

export function codeLanguage(language: string): string {
  if (/^(py|python|python3)$/i.test(language)) return 'python'
  if (/^r$/i.test(language)) return 'R'
  return language.toLowerCase() || 'text'
}
// The reader can resolve symlinks in the workspace root. Keep the project
// name used by analysis steps separately from the canonical path used for I/O.
export function matchesScript(doc: CodeDocument, script: string | undefined): boolean {
  if (!script || !doc.path) return false
  return doc.path === script || doc.workspacePath === script ||
    (!!doc.scope.cwd && relativeFilePath(doc.scope.cwd, doc.path) === script)
}

export function pathLanguage(path: string): string { return codeLanguage(path.split('.').at(-1) ?? '') }

/** Browser-picked absolute identities stay intact; remote draft paths belong to the session cwd. */
export function editorDocumentPath(scope: EditorScope, path: string): string {
  if (!path || path.includes('\0')) throw new Error(t("请先填写脚本保存路径"))
  if (!scope.owner.connectionId || path.startsWith('/')) return path
  if (!scope.cwd?.startsWith('/')) throw new Error(t("远端工作区路径未知，无法读取交付文件"))
  return `${scope.cwd.replace(/\/+$/, '')}/${path}`
}

/** Window-lifetime drafts. No code text is written to global preference storage. */
export function createCodeEditorStore(services: EditorServices) {
  const $documents = atom<Readonly<Record<string, CodeDocument>>>({})
  const $active = atom<Readonly<Record<string, string>>>({})
  // One display preference per application window, shared across script documents.
  const $wordWrap = atom(true)
  const $linkedScripts = atom<Readonly<Record<string, { documentId: string; label: string }>>>({})
  const $editRequests = atom<readonly ScriptEditRequest[]>([])
  const $appliedEdits = atom<readonly ScriptEditRequest[]>([])
  const $editPreview = atom<{ request: ScriptEditRequest; code: string } | undefined>()
  const requests = new Map<string, number>()
  const ticket = (scope: string) => { const n = (requests.get(scope) ?? 0) + 1; requests.set(scope, n); return n }
  const put = (doc: CodeDocument) => $documents.set({ ...$documents.get(), [doc.id]: doc })
  const get = (id: string) => {
    const doc = $documents.get()[id]
    if (!doc) throw new Error(t("代码草稿不存在"))
    return doc
  }
  const patch = (id: string, fields: Partial<CodeDocument>) => put({ ...get(id), ...fields })
  const select = (scope: string, id: string) => $active.set({ ...$active.get(), [scope]: id })
  const message = (error: unknown) => error instanceof Error ? error.message : String(error)
  const editRequest = (requestId: string, scopeKey: string) => {
    const request = $editRequests.get().find(r => r.id === requestId)
    if (!request) throw new Error(t("这次脚本修改请求已失效，请重新带入对话"))
    const doc = get(request.documentId)
    if (request.scopeKey !== scopeKey || doc.scope.key !== scopeKey || doc.scope.sessionId !== request.sessionId) throw new Error(t("这份修改不属于当前脚本会话"))
    return { request, doc }
  }
  const checkEdit = (requestId: string, scopeKey: string) => {
    const { request, doc } = editRequest(requestId, scopeKey)
    if ($active.get()[scopeKey] !== doc.id) throw new Error(t("请先回到这次修改对应的原脚本"))
    if (doc.saving || doc.running) throw new Error(t("脚本正在保存或运行，请稍后应用修改"))
    if (doc.text !== request.baseline) throw new Error(request.source === 'linked' ? t("原脚本草稿已改变，请在对话中重新提出修改要求，避免覆盖后续修改") : t("原脚本草稿已改变，请重新带入对话，避免覆盖后续修改"))
    return { request, doc }
  }
  function recordApplied(request: ScriptEditRequest) {
    $appliedEdits.set([...$appliedEdits.get().slice(-31), request])
    $editRequests.set($editRequests.get().filter(r => r.id !== request.id))
  }
  const linkedScript = (scopeKey: string) => {
    const binding = $linkedScripts.get()[scopeKey]
    if (!binding) return undefined
    const document = $documents.get()[binding.documentId]
    if (!document || document.scope.key !== scopeKey || document.scope.kind !== 'native' || !document.scope.sessionId) return undefined
    return { document, label: document.path ?? binding.label }
  }
  // Draft snapshots live in this workbench only, never in shared preferences.
  const $versions = atom<Record<string, { text: string; at: number }[]>>({})
  function checkpoint(id: string, text = get(id).text) {
    const versions = $versions.get()
    const previous = versions[id] ?? []
    if (previous[0]?.text === text) return
    let room=4000000
    $versions.set({ ...versions, [id]: [{ text, at: Date.now() }, ...previous].slice(0, 20).filter((v,i)=>{
      room-=v.text.length
      return !i || room>=0
    }) })
  }
  type Execution = NonNullable<CodeDocument['lastRun']> & {id:string;at:number;label:string}
  // Only the mounted editor can offer repairs for its exact, current run.
  const $diagnostic = atom<{
    scope: string; cellId: string; outputId: string
    warnings: string[]; hints: string[]; line: number | undefined
    busy: boolean; disabled: boolean; repair: (custom: boolean) => void; stop: () => void
  } | undefined>()
  const $location=atom<{id:string;line:number}|undefined>()
  const $runs=atom<Execution[]>([])
  function remember(doc:CodeDocument,run:NonNullable<CodeDocument['lastRun']>){
    const record={...run,id:doc.id,at:Date.now(),label:doc.path??doc.draftPath??doc.language}
    let budget=4000000
    $runs.set([record,...$runs.get()].slice(0,30).filter(r=>{
      const cost=r.snapshot.length+(r.selection?r.code.length:0)
      if(cost>budget) return false
      budget-=cost
      return true
    }))
  }
  type Rows = readonly import('../panels.js').VariableRow[]
  const metadata = new Map<string, { expires: number; rows: Promise<Rows> }>()
  const activeRuns = new Map<string, number>()
  const kernelKey = (doc:CodeDocument, language:string) => JSON.stringify([doc.scope.sessionId,language])
  function invalidate(kernel:string) {
    for (const key of metadata.keys()) if (key.startsWith(kernel)) metadata.delete(key)
  }
  // All documents in this session share the interpreter, including object actions.
  // A rejected execution may already have changed the namespace.
  function beginRun(doc:CodeDocument, language:string) {
    const kernel = kernelKey(doc,language)
    invalidate(kernel)
    activeRuns.set(kernel,(activeRuns.get(kernel) ?? 0) + 1)
    return () => {
      const remaining = activeRuns.get(kernel)! - 1
      if (remaining) activeRuns.set(kernel,remaining)
      else activeRuns.delete(kernel)
    }
  }
  return {
    async objects(id: string,symbol?:string) {
      const doc = get(id)
      if (!services.variables || !doc.scope.sessionId || doc.scope.kind !== 'native' || doc.running ||
        (doc.language !== 'python' && doc.language !== 'R')) return []
      const kernel = kernelKey(doc,doc.language)
      if (activeRuns.has(kernel)) return []
      const sessionId = doc.scope.sessionId, language = doc.language
      const revision = services.kernelRevision?.(sessionId,language)
      if (revision === null) return []
      const key = kernel + JSON.stringify([doc.scope.key,symbol,revision])
      const cached = metadata.get(key)
      if (cached && cached.expires > Date.now()) return cached.rows
      metadata.delete(key)
      if (metadata.size >= 8) metadata.delete(metadata.keys().next().value!)
      const rows: Promise<Rows> = services.variables(sessionId,language,undefined,symbol ? {symbol} : undefined)
        .then(result => {
          const entry = metadata.get(key)
          if (entry?.rows !== rows) return []
          if (!result?.supported || services.kernelRevision?.(sessionId,language) !== revision) {
            metadata.delete(key)
            return []
          }
          entry.expires = Date.now() + 5000
          return result.variables
        }).catch(() => {
          if (metadata.get(key)?.rows === rows) metadata.delete(key)
          return []
        })
      metadata.set(key, { expires: Date.now() + 30000, rows })
      return rows
    },
    disk(id:string){const d=get(id);return services.read(d.scope,d.path!)},
    debug:services.debug,progress:services.progress,analyze:services.analyze,
    searchScripts: services.searchScripts, formatScript: services.formatScript,
    environment:services.environment, $diagnostic, $location, $runs, $versions, checkpoint, variables: services.variables,
    async suggest(id: string, kind: 'inline' | 'selection' | 'project' | 'explain', payload: unknown,ticket?:string) {
      const doc = get(id)
      if (!services.suggest || doc.scope.kind !== 'native' || !doc.scope.sessionId) throw new Error(t("代码建议需要当前会话的内置模型"))
      const context = JSON.stringify(payload)
      if (context.length > (kind === 'inline' ? 16000 : 160000)) throw new Error(t("代码上下文过大，请减少文件或缩小范围"))
      return ticket?services.suggest(doc.scope.sessionId,kind,context,ticket):services.suggest(doc.scope.sessionId, kind, context)
    },
    setDraftPath(id: string, draftPath: string) {
      const doc = get(id)
      patch(id, { draftPath })
      if ($linkedScripts.get()[doc.scope.key]?.documentId === id) {
        $linkedScripts.set({ ...$linkedScripts.get(), [doc.scope.key]: { documentId: id, label: draftPath } })
      }
    },
    activate(scope: string, id: string) {
      if (get(id).scope.key !== scope) throw new Error(t("这份修改不属于当前脚本会话"))
      ticket(scope)
      if(get(id).chatOnly)patch(id,{chatOnly:false})
      select(scope, id)
      if (linkedScript(scope)) {
        const doc = get(id)
        $linkedScripts.set({ ...$linkedScripts.get(), [scope]: { documentId: id, label: doc.path ?? doc.draftPath ?? (doc.language === 'R' ? 'analysis.R' : 'analysis.py') } })
      }
    },
    applyBatch(scope: string, sources: CodeDocument[], revisions: Revision[]) {
      const next = { ...$documents.get() }
      for (const source of sources) {
        const doc = get(source.id)
        if (doc.scope.key !== scope || doc.text !== source.text || doc.path !== source.path || doc.draftPath !== source.draftPath || doc.saving || doc.running)
          throw new Error(t("文件内容或状态已变，请重新生成建议"))
      }
      for (const revision of revisions) {
        const doc = get(revision.id)
        if (!sources.some(source => source.id === doc.id) || doc.text !== revision.before) throw new Error(t("文件内容或状态已变，请重新生成建议"))
        if (revision.after === revision.before) continue
        next[doc.id] = { ...doc, text: revision.after, selection: undefined, reloadRevision: (doc.reloadRevision ?? 0) + 1 }
      }
      for (const revision of revisions) if (revision.after !== revision.before) checkpoint(revision.id)
      $documents.set(next)
    },
    $documents, $active, $wordWrap, $linkedScripts, $editRequests, $appliedEdits, $editPreview,
    linkScript(id: string, label: string) {
      const doc = get(id)
      if (doc.scope.kind !== 'native' || !doc.scope.sessionId) throw new Error(t("当前会话不支持关联脚本"))
      $linkedScripts.set({ ...$linkedScripts.get(), [doc.scope.key]: { documentId: id, label: doc.path ?? label } })
    },
    unlinkScript(scopeKey: string) {
      const next = { ...$linkedScripts.get() }
      delete next[scopeKey]
      $linkedScripts.set(next)
    },
    linkedScript,
    openLinkedScript(scopeKey: string) {
      const linked = linkedScript(scopeKey)
      if (!linked) throw new Error(t("关联的脚本草稿不存在，请重新关联"))
      ticket(scopeKey)
      select(scopeKey, linked.document.id)
    },
    prepareLinkedEdit(scopeKey: string, text: string, reviewOnly = false) {
      // Match actual retained one-shot snapshots, not marker-looking prose in a question.
      const canonical = (value: string) => value.replace(/\r\n?/g, '\n')
      const userText = canonical(text)
      const runs=userText.match(/<!-- dawn-run:[\w-]+ -->/g)
      if(runs){
        if(runs.length!==1 || userText.includes('<!-- dawn-script-edit:')) throw new Error(t("输入框已有脚本请求，请先发送或清空，再带入新的代码"))
        return text
      }
      const attached = $editRequests.get().filter(request => request.source !== 'linked' && request.scopeKey === scopeKey && userText.includes(scriptEditMarker(request.id)))
      if (userText.includes('<!-- dawn-plot:')) {
        const plot = attached[0]
        if (attached.length !== 1 || (plot?.source !== 'plot' && plot?.source !== 'selection' && plot?.source !== 'literature')) throw new Error(t("附件已失效，请移除后重新选择"))
        checkEdit(plot.id, scopeKey)
      }
      // A partially edited attachment must never fall through to the newly focused pane.
      if (attached.some(request => !userText.includes(canonical(request.prompt)))) throw new Error(t("脚本上下文已改动，请清空后重新带入选区"))
      if (attached.length > 1 || attached.some(request => {
        const prompt = canonical(request.prompt)
        return userText.indexOf(prompt) !== userText.lastIndexOf(prompt)
      })) throw new Error(t("输入框已有脚本请求，请先发送或清空，再带入新的代码"))
      // A dismissed or read-only reference must not silently attach future drafts.
      const selection = attached[0]
      if (reviewOnly) {
        if (!selection || !userText.includes('<!-- dawn-plot:')) throw new Error(t("附件已失效，请移除后重新选择"))
        // Mixing a paper with a conventional selection/plot is a one-turn review.
        // Neither a persistent script link nor an automatic redraw may be created.
        if (selection.source !== 'literature') {
          const { redrawCellId: _redraw, ...snapshot } = selection
          $editRequests.set($editRequests.get().map(r => r === selection ? { ...snapshot, source: 'literature' } : r))
        }
        return text
      }
      if (selection?.source === 'selection' && userText.includes('<!-- dawn-plot:')) {
        const doc = get(selection.documentId)
        if (doc.scope.kind === 'native' && doc.scope.sessionId) this.linkScript(doc.id, selection.label)
      }
      if (!$linkedScripts.get()[scopeKey]) return text
      for (const ending of userText.matchAll(/<!-- dawn-linked-script-end:[A-Za-z0-9_-]{1,128} -->/g)) {
        if (splitLinkedScriptPrompt(userText.slice(0, ending.index + ending[0].length))) throw new Error(t("请只填写本轮要求，脚本草稿会自动附上"))
      }
      if (attached.length) return text
      const linked = linkedScript(scopeKey)
      if (!linked) throw new Error(t("关联的脚本草稿不存在，请重新关联"))
      const doc = linked.document
      if (doc.saving || doc.running) throw new Error(t("脚本正在保存或运行，请稍后带入对话"))
      const request = createLinkedScriptEditRequest(doc, linked.label, text, undefined, doc.scope.sessionId ? services.sessionCells?.(doc.scope.sessionId) : undefined)
      $editRequests.set([...$editRequests.get().slice(-31), request])
      return request.prompt
    },
    prepareEdit(id: string, label: string, action: 'edit' | 'insert' | 'plot' | 'selection' | 'literature' = 'edit', selection?:CodeSelection, redrawCellId?:string, studyReview?:ScriptEditRequest['studyReview']) {
      const doc = get(id)
      if (doc.saving || doc.running) throw new Error(t("脚本正在保存或运行，请稍后带入对话"))
      if (action === 'literature') {
        if ($editPreview.get()) throw Error(t("请先完成当前差异审阅"))
        const request = createScriptEditRequest(selection ? {...doc, selection} : doc, label, undefined, true)
        request.source = 'literature'
        if (studyReview) request.studyReview = studyReview
        $editRequests.set([...$editRequests.get().slice(-31), request])
        return request
      }
      const create = action === 'insert' ? createScriptInsertRequest : createScriptEditRequest
      const request = create(selection?{...doc,selection}:doc, doc.path ?? label)
      if (action === 'selection') request.source = 'selection'
      if (action === 'plot') {
        request.source = 'plot'
        if (redrawCellId && doc.lastRun?.cellId === redrawCellId) {
          request.redrawCellId = redrawCellId
          request.prompt = t("仅当数据引用保持不变且只调整简单绘图样式时，自动重绘一次。") + '\n\n' + request.prompt
        }
      }
      $editRequests.set([...$editRequests.get().filter(r => r.documentId !== id || r.source === 'linked').slice(-31), request])
      $editPreview.set(undefined)
      return request
    },
    applyReply(requestId: string, scopeKey: string, text: string, commit: (after: string, lines: ScriptDiffLine[]) => void) {
      if ($editPreview.get()) return
      const { request, doc } = checkEdit(requestId, scopeKey)
      if (doc.language !== request.language || (request.source === 'linked' && linkedScript(scopeKey)?.document.id !== doc.id)) return
      const result = directReply(request, text)
      if (!result) return
      commit(result.after, result.lines)
      if (get(doc.id).text === result.after) recordApplied(request)
    },
    reviewEdit(requestId: string, scopeKey: string, code: string, language: string) {
      const { request, doc } = editRequest(requestId, scopeKey)
      if (!['', 'text', 'plain', 'plaintext'].includes(language.toLowerCase()) && codeLanguage(language) !== request.language) throw new Error(t("AI 回复的代码语言与原脚本不一致"))
      ticket(scopeKey)
      select(scopeKey, doc.id)
      $editPreview.set({ request, code })
    },
    returnToEditedDocument(requestId: string, scopeKey: string) {
      const request = $appliedEdits.get().find(r => r.id === requestId)
      if (!request || request.scopeKey !== scopeKey || get(request.documentId).scope.key !== scopeKey) throw new Error(t("这份修改不属于当前脚本会话"))
      ticket(scopeKey)
      select(scopeKey, request.documentId)
    },
    closeEditReview() { $editPreview.set(undefined) },
    editProblem(requestId: string, scopeKey: string) {
      try { checkEdit(requestId, scopeKey); return undefined }
      catch (error) { return message(error) }
    },
    applyEdit(requestId: string, scopeKey: string, code: string, mode: 'document' | 'selection', commit: (before: string, after: string) => void, omitted: readonly number[] = []) {
      const { request, doc } = checkEdit(requestId, scopeKey)
      if ($editPreview.get()?.request.id !== requestId || $editPreview.get()?.code !== code) throw new Error(t("请先查看这份修改的差异"))
      const after = acceptBlocks(doc.text, scriptEditResult(request, code, mode), omitted)
      if (after === doc.text) throw new Error(t("AI 回复与原脚本相同，没有可应用的修改"))
      checkpoint(doc.id)
      commit(doc.text, after)
      if (get(doc.id).text !== after) throw new Error(t("编辑器未应用修改，已保留原请求"))
      recordApplied(request)
      $editPreview.set(undefined)
    },
    current(scope: string) { const id = $active.get()[scope]; return id ? $documents.get()[id] : undefined },
    adoptFailure(scope:EditorScope,cell:import('../../protocol/notebook-cells.js').Cell) {
      if(!cell.language || !cell.languageKnown || cell.orphan || cell.interrupted || cell.status!=='error' || cell.who!=='agent')
        throw new Error(t("脚本状态已改变，请重试"))
      const id=this.openSource(scope,'failed-'+cell.id,cell.code,cell.language,false)
      const doc=get(id)
      if(doc.text!==cell.code || doc.running || doc.saving || (doc.lastRun && doc.lastRun.cellId!==cell.id))
        throw new Error(t("脚本状态已改变，请重试"))
      patch(id,{lastRun:{cellId:cell.id,snapshot:cell.code,code:cell.code,language:cell.language,selection:false,firstLine:1}})
      return get(id)
    },
    openSource(scope: EditorScope, source: string, text: string, language: string, activate=true) {
      if(activate) ticket(scope.key)
      const id = JSON.stringify([scope.key, 'source', source])
      if (!$documents.get()[id]) {
        // Discard only untouched background copies. Visible drafts and edits are never evicted.
        if (!activate) {
          const next = {...$documents.get()}
          let count=1,remaining=4000000-text.length
          let changed=false
          for(const copy of Object.values(next).reverse()){
            if(!copy.chatOnly || copy.running || copy.saving || $versions.get()[copy.id] || copy.path ||
                copy.lastRun?.snapshot!==copy.text || $editRequests.get().some(r=>r.documentId===copy.id))continue
            remaining-=copy.text.length
            if(++count>30 || remaining<0){delete next[copy.id]; changed=true}
          }
          if(changed)$documents.set(next)
        }
        const lang = codeLanguage(language)
        const previous = Object.values($documents.get()).filter(d => d.scope.key === scope.key)
        const ext = lang === 'python' ? 'py' : lang === 'R' ? 'R' : 'txt'
        const draftPath = previous.length ? 'draft-' + (previous.length + 1) + '.' + ext : ext === 'txt' ? 'script.txt' : 'analysis.' + ext
        put({ id, scope, text, chatOnly:!activate, draftPath, version: null, language: lang, saving: false, running: false, outputOpen: false })
      }
      if(activate) {
        if(get(id).chatOnly) patch(id,{chatOnly:false})
        select(scope.key,id)
      }
      return id
    },
    // The same absolute path can be open in several conversations on this machine.
    prepareRelocation(connectionId: string | undefined, source: string) {
      const affected = Object.values($documents.get()).filter(doc =>
        doc.scope.owner.connectionId === connectionId && doc.path && relativeFilePath(source, doc.path) !== undefined)
      if (affected.some(doc => doc.running || doc.saving || doc.text !== doc.savedText))
        throw new Error(t("请先保存脚本并等待运行结束，再移动或重命名"))
      return (relocate: (path: string) => string) => {
        if (!affected.length) return
        const docs = { ...$documents.get() }
        for (const original of affected) {
          const doc = docs[original.id]
          if (!doc?.path || doc.path !== original.path) continue
          const path = relocate(doc.path)
          docs[doc.id] = { ...doc, path, language: pathLanguage(path), workspacePath: relativeFilePath(doc.scope.cwd ?? "", path) ?? path }
        }
        $documents.set(docs)
      }
    },
    async openFile(scope: EditorScope, path: string, activate=true) {
      const request = activate ? ticket(scope.key) : requests.get(scope.key)
      const initial = new Map(Object.values($documents.get()).filter(d => d.scope.key === scope.key).map(d => [d.id, d]))
      const loaded = await services.read(scope, path)
      const existing = Object.values($documents.get()).find(d => d.scope.key === scope.key && d.path === loaded.path)
      // A relocated document keeps its editor identity, even if the old path is reused.
      const key = JSON.stringify([scope.key, 'file', loaded.path])
      const id = existing?.id ?? ($documents.get()[key] ? crypto.randomUUID() : key)
      if (requests.get(scope.key) !== request) return id
      // Never replace dirty or in-flight drafts when a file is opened again.
      if (!existing || (initial.get(id) === existing && !existing.saving && !existing.running && existing.text === existing.savedText)) {
        const workspacePath = isAbsoluteFilePath(path) ? existing?.workspacePath : path
        put({ id, scope, path: loaded.path, workspacePath, text: loaded.text, savedText: loaded.text, version: loaded.version, language: pathLanguage(loaded.path), saving: false, running: false, outputOpen: existing?.outputOpen ?? false, lastRun: existing?.lastRun, reloadRevision: existing ? (existing.reloadRevision ?? 0) + 1 : 0 })
      }
      if (activate && requests.get(scope.key) === request) select(scope.key, id)
      return id
    },
    edit(id: string, text: string, selection?:CodeSelection) {
      if (!$versions.get()[id] && get(id).text) checkpoint(id)
      patch(id, { text, ...(selection?{selection,lastEdit:selection.fromLine??1}:{}) })
    },
    async reload(id: string) {
      const before = get(id)
      if (!before.path) throw new Error(t("请先填写脚本保存路径"))
      const loaded = await services.read(before.scope, before.path)
      if (get(id) !== before || get(id).saving || get(id).running) throw new Error(t("读取期间草稿已变化，未替换代码"))
      checkpoint(id)
      patch(id, { text: loaded.text, savedText: loaded.text, path: loaded.path, version: loaded.version, selection: undefined, error: undefined, reloadRevision: (get(id).reloadRevision ?? 0) + 1 })
    },
    setSelection(id: string, selection: CodeSelection) { patch(id, { selection }) },
    toggleOutput(id: string) { patch(id, { outputOpen: !get(id).outputOpen }) },
    async save(id: string, newPath?: string, forRun=false) {
      const before = get(id)
      if (before.saving) return
      const path = before.path ?? newPath?.trim()
      if (!path) throw new Error(t("请先填写脚本保存路径"))
      if (!before.path && (isAbsoluteFilePath(path) || /^[a-z][a-z0-9+.-]*:/i.test(path) || path.split(/[\\/]/).some(part => part === '..' || part === '.'))) throw new Error(t("新脚本请使用工作区内相对路径"))
      patch(id, { saving: true, error: undefined })
      try {
        const session = forRun && before.path && before.version && before.scope.owner.connectionId &&
          before.language==='python' && before.scope.sessionId
        const result = session ? await services.save(before.scope,path,before.text,before.version,session)
          : await services.save(before.scope, path, before.text, before.version)
        if (before.savedText !== undefined) checkpoint(id, before.savedText)
        checkpoint(id, before.text)
        patch(id, { path: result.path, workspacePath: before.path ? before.workspacePath : path, version: result.version, savedText: before.text, saving: false, language: before.path ? get(id).language : pathLanguage(result.path) })
      } catch (error) { patch(id, { saving: false, error: message(error) }); throw error }
    },
    async runObjectAction(id:string,language:'python'|'R',code:string){
      const doc=get(id)
      if(doc.running||doc.scope.kind!=='native'||!doc.scope.sessionId||$active.get()[doc.scope.key]!==id)
        throw Error(t("脚本状态已改变，请重试"))
      const finish = beginRun(doc,language)
      try{return await services.run(doc.scope,language,code)}
      finally{finish()}
    },
    async run(id: string, selection?: CodeSelection, expectedCellId?:string, stepRun=false) {
      const before = get(id)
      if (before.running) return
      if (before.scope.kind !== 'native' || !before.scope.sessionId) throw new Error(t("当前会话不支持共享内核运行，可编辑和保存脚本"))
      if (before.language !== 'python' && before.language !== 'R') throw new Error(t("选区运行支持 Python 和 R，其他脚本可编辑保存"))
      const selected = Boolean(selection && selection.to > selection.from)
      const code = selected ? selection!.text : before.text
      if (!code.trim()) throw new Error(t("没有可运行的代码"))
      const started=performance.now()
      const lastRun: NonNullable<CodeDocument['lastRun']> = { ...(stepRun?{stepRun:true}:{}), snapshot: before.text, code, selection: selected, ...(selected ? { from: selection!.from } : {}), firstLine: selected ? selection!.fromLine ?? 1 : 1, language: before.language }
      const finish = beginRun(before,before.language)
      try {
        patch(id, { running: true, error: undefined, lastRun })
        // A fragment or unsaved file is exploratory, even if it writes a known output.
        const exploratory = selected || (before.path && before.savedText !== code)
        const script = before.path && !exploratory ? {
          script: before.path,
          ...(before.scope.owner.connectionId && before.language === 'python' && before.version && !expectedCellId
            ? {version: before.version} : {}),
        } : undefined
        const result = stepRun ? await services.run(before.scope,before.language,code,expectedCellId,
          exploratory ? {previewOnly:true} : script,true)
          : exploratory || before.path
          ? await services.run(before.scope, before.language, code, expectedCellId, exploratory ? {previewOnly:true} : script)
          : expectedCellId ? await services.run(before.scope, before.language, code, expectedCellId)
          : await services.run(before.scope, before.language, code)
        remember(before,{...lastRun,elapsedMs:Math.round(performance.now()-started),cellId:result.cellId})
        patch(id, { running: false, lastRun: { ...lastRun, cellId: result.cellId } })
        return result.cellId
      } catch (error) {
        remember(before,{...lastRun,elapsedMs:Math.round(performance.now()-started),error:message(error)})
        patch(id, { running: false, error: message(error), lastRun: { ...lastRun, error: message(error) } })
        throw error
      } finally { finish() }
    },
  }
}
export type CodeEditorStore = ReturnType<typeof createCodeEditorStore>
