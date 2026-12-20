import { $activeSessionId } from './state/view.js'
import { $kernels, $笔记本cells } from './state/transcript.js'
import type { WorkbenchClient } from './client.js'
import type { VariablesState } from './panels.js'
import { createCodeEditorStore, editorDocumentPath, type EditorScope } from './state/code-editor.js'

export function createEditorClient(client: WorkbenchClient, onRun: (scope:EditorScope, redraw: boolean) => void) {
  return createCodeEditorStore({
    environment: (sessionId, language, instanceId) =>
      client.get<import('./panels.js').EnvironmentState>('getEnvironment', {sessionId, kernel:{language, instanceId}}),
    sessionCells: id => $activeSessionId.get() === id ? $笔记本cells.get() : [],
    kernelRevision(sessionId, language) {
      if ($activeSessionId.get() !== sessionId) return null
      const kernel = $kernels.get()?.find(k => k.language === language)
      if (kernel && kernel.state !== 'idle') return null
      const last = $笔记本cells.get().findLast(c => c.languageKnown && c.language === language)
      return JSON.stringify([kernel?.kernelInstanceId, last?.id, last?.status])
    },
    debug:q=>client.get('debugCode',q),
    analyze:q=>client.get('analyzeCode',q),
    searchScripts: (sessionId,query,content) => client.get('searchScripts',{sessionId,query,content}),
    formatScript: async (sessionId,language,text) => (await client.get<{text:string}>('formatScript',{sessionId,language,text})).text,
    variables: (sessionId, language,sample,probe,sampleOffset,sampleColumn) => client.get<Exclude<VariablesState, undefined>>('listVariables', { sessionId, language, editor: probe??true,...(sample?{sample}:{}),...(sampleOffset?{sampleOffset}:{}),...(sampleColumn?{sampleColumn}:{}) }),
    progress:(sessionId,ticket,stop)=>client.get('codeProgress',{sessionId,ticket,stop}),
    suggest: async (sessionId, kind, context,ticket) => (await client.get<{ text: string }>('suggestCode', { sessionId, kind, context,...(ticket?{ticket}:{}) })).text,
    read: (scope, path) => client.get('readCodeDocument', { ...scope.owner, path: editorDocumentPath(scope, path) }),
    save: (scope, path, text, expectedVersion, runSessionId) => client.get('saveCodeDocument', {
      ...scope.owner, path: editorDocumentPath(scope, path), text, expectedVersion, ...(runSessionId ? {runSessionId} : {}),
    }),
    run: (scope, language, code, expectedCellId, editor, stepRun) => {
      if (!stepRun) onRun(scope, !!expectedCellId)
      return client.get('runInKernel', { sessionId: scope.sessionId!, language, code,
        ...(editor && "script" in editor ? {inputPaths: [editor.script], ...(editor.version ? {scriptVersion:editor.version} : {})} : editor ?? {}),
        ...(expectedCellId ? {expectedCellId} : {}) })
    },
  })
}
