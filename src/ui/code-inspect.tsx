import { useEffect, useState, type RefObject } from 'react'
import type { EditorView } from '@codemirror/view'
import type { AssistResult } from '../protocol/code-assist.js'
import type { CodeDocument, CodeEditorStore } from './state/code-editor.js'
import { Button } from './primitives.js'
import { t } from './i18n/index.js'
import { scriptEditDiff } from './code-editor-ai.js'
import type { PreparedRevision } from './code-revisions.js'

export function Inspect({
  doc,
  docs,
  store,
  editor,
  go,
  review,
}: {
  doc: CodeDocument
  docs: CodeDocument[]
  store: CodeEditorStore
  editor: RefObject<EditorView | null>
  go: (id: string, line: number) => void
  review: (sources: CodeDocument[], changes: PreparedRevision[]) => void
}) {
  const [result, setResult] = useState<AssistResult>()
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [request, setRequest] = useState({ lsp: false, rename: '', selection: doc.selection, text: doc.text })
  useEffect(() => {
    let live = true
    const view = editor.current,
      state = view?.state
    if (
      !state ||
      !store.analyze ||
      !doc.scope.sessionId ||
      doc.scope.owner.connectionId ||
      !['python', 'R'].includes(doc.language)
    )
      return
    setError('')
    setResult(undefined)
    const head = state.selection.main.head,
      line = state.doc.lineAt(head)
    const timer = setTimeout(
      () => {
        void store.analyze!({
          sessionId: doc.scope.sessionId!,
          language: doc.language as 'R' | 'python',
          path: doc.path ?? doc.draftPath ?? '',
          text: doc.text,
          line: line.number,
          column: head - line.from,
          lsp: request.lsp && request.selection === doc.selection && request.text === doc.text,
          ...(request.rename && request.selection === doc.selection && request.text === doc.text
            ? { rename: request.rename }
            : {}),
        })
          .then((data) => {
            if (!live || editor.current?.state.doc !== state.doc) return
            setResult(data)
            if (!request.rename || request.selection !== doc.selection || request.text !== doc.text) return
            const sources: CodeDocument[] = []
            const changes = data.edits.map((edit) => {
              const target = docs.find((d) => d.path === edit.path)
              if (!target || target.text !== edit.before)
                throw Error(t("请先打开涉及的脚本并核对未保存的修改") + ' ' + edit.path)
              sources.push(target)
              return { ...edit, label: edit.path, id: target.id, lines: scriptEditDiff(edit.before, edit.after) }
            })
            if (!changes.length) throw Error(t("代码没有变化"))
            review(sources, changes)
          })
          .catch((e) => {
            if (live) setError(String(e))
          })
      },
      request.rename && request.selection === doc.selection ? 0 : 550,
    )
    return () => {
      clearTimeout(timer)
      live = false
    }
  }, [doc.id, doc.path, doc.draftPath, doc.text, doc.selection, request])
  async function visit(hit: AssistResult['definitions'][number]) {
    try {
      const id =
        docs.find((d) => d.path === hit.path)?.id ??
        (!doc.path && hit.path.endsWith('/' + doc.draftPath) ? doc.id : await store.openFile(doc.scope, hit.path))
      store.activate(doc.scope.key, id)
      go(id, hit.line)
    } catch (e) {
      setError(String(e))
    }
  }
  return (
    <div className="studio-list">
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setRequest({ lsp: true, rename: '', selection: doc.selection, text: doc.text })}
      >
        LSP · {doc.language === 'R' ? 'languageserver' : 'Pyright'}
      </Button>
      {error ? <span className="field-error">{error}</span> : null}
      {!result && !error ? t("正在分析光标位置…") : null}
      {result ? (
        <>
          <strong>
            {result.engine} · {result.signature}
          </strong>
          {result.issues.map((n, i) => (
            <Button key={i} variant="ghost" size="sm" onClick={() => go(doc.id, n.line)}>
              L{n.line} · {n.label}
            </Button>
          ))}
          {result.docs ? (
            <details>
              <summary>{t("符号说明")}</summary>
              <pre className="code-object-preview">{result.docs}</pre>
            </details>
          ) : null}
          {result.names.length ? (
            <details>
              <summary>
                {t("候选名称")} · {result.names.length}
              </summary>
              {result.names.map((name, i) => (
                <Button
                  size="sm"
                  variant="ghost"
                  key={i}
                  onClick={() => {
                    const view = editor.current
                    if (!view || view.state.sliceDoc() !== doc.text || view.state.selection.ranges.length !== 1) return
                    const { from, to } = view.state.selection.main
                    const prefix =
                      from === to
                        ? (view.state.sliceDoc(view.state.doc.lineAt(from).from, from).match(/[\p{L}_\d]+$/u)?.[0] ??
                          '')
                        : ''
                    view.dispatch({
                      changes: { from: from - prefix.length, to, insert: name },
                      selection: { anchor: from - prefix.length + name.length },
                      userEvent: 'input.complete',
                    })
                    view.focus()
                  }}
                >
                  {name}
                </Button>
              ))}
            </details>
          ) : null}
          {doc.path && result.engine.startsWith('Jedi') ? (
            <div className="studio-row">
              <input
                className="control"
                placeholder={t("新名称")}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Button
                size="sm"
                disabled={!name}
                onClick={() => setRequest({ lsp: false, rename: name, selection: doc.selection, text: doc.text })}
              >
                {t("检查跨文件改名")}
              </Button>
            </div>
          ) : null}
          {[result.definitions, result.references].map((hits, k) =>
            hits.length ? (
              <details key={k} open={!k}>
                <summary>
                  {k ? t("项目引用位置") : t("项目定义位置")} · {hits.length}
                </summary>
                {hits.map((hit, i) => (
                  <Button size="sm" variant="ghost" key={i} onClick={() => void visit(hit)}>
                    {hit.path} · L{hit.line} · {hit.label}
                  </Button>
                ))}
              </details>
            ) : null,
          )}
        </>
      ) : null}
    </div>
  )
}
