import { useEffect, useState } from 'react'
import type { EditorState } from '@codemirror/state'
import { ensureSyntaxTree } from '@codemirror/language'
import { Button } from './primitives.js'
import { t } from './i18n/index.js'
import type { CodeDocument, CodeEditorStore } from './state/code-editor.js'
import { scriptName } from './code-revisions.js'

export function identifiers(state: EditorState, language: string) {
  const tree = ensureSyntaxTree(state, state.doc.length, 100)
  if (!tree) throw new Error(t("脚本仍在解析，请稍后重试"))
  const result: { name: string; from: number; to: number; line: number }[] = []
  tree.iterate({
    enter(n) {
      if (/string|comment/i.test(n.name)) return false
      if (!/^variableName$/i.test(n.name)) return
      const before = state.sliceDoc(Math.max(0, n.from - 80), n.from)
      if (language === 'R' && /(?:[$@]|::+)\s*$/.test(before)) return
      if (
        /^\s*=(?!=)/.test(state.sliceDoc(n.to, n.to + 24)) &&
        (n.node.parent?.name === 'ArgList' || (language === 'R' && /[(,]\s*$/.test(before)))
      )
        return
      result.push({ name: state.sliceDoc(n.from, n.to), from: n.from, to: n.to, line: state.doc.lineAt(n.from).number })
    },
  })
  return result
}

export function imports(state: EditorState, language: string) {
  const names = new Set(identifiers(state, language).map((n) => n.name))
  const text = state.sliceDoc()
  const choices =
    language === 'R'
      ? ([
          ['ggplot', 'ggplot2'],
          ['aes', 'ggplot2'],
          ['mutate', 'dplyr'],
          ['summarise', 'dplyr'],
          ['st_read', 'sf'],
        ] as const)
      : ([
          ['np', 'numpy'],
          ['pd', 'pandas'],
          ['plt', 'matplotlib.pyplot'],
          ['sns', 'seaborn'],
        ] as const)
  const rows = new Set<string>()
  for (const [key, pkg] of choices) {
    if (!names.has(key)) continue
    if (language === 'R') {
      if (!text.includes('library(' + pkg + ')') && !text.includes('require(' + pkg + ')'))
        rows.add('library(' + pkg + ')')
    } else if (!new RegExp('(?:as |^\\s*)' + key + '(?:\\s*=|\\b$)', 'm').test(text))
      rows.add('import ' + pkg + ' as ' + key)
  }
  if (!rows.size) throw new Error(t("没有可建议的常用导入"))
  let line = 1
  while (line <= state.doc.lines && /^\s*(#|$)/.test(state.doc.line(line).text)) line++
  if (language === 'python') {
    const tree = ensureSyntaxTree(state, state.doc.length, 100)
    for (let n = tree?.topNode.firstChild; n; n = n.nextSibling) {
      if (n.name === 'Comment') continue
      if (n.firstChild?.name !== 'String' && !/^from __future__ import/.test(state.sliceDoc(n.from, n.from + 22))) break
      line = state.doc.lineAt(n.to).number + 1
    }
  }
  const pos = line <= state.doc.lines ? state.doc.line(line).from : state.doc.length
  return state.sliceDoc(0, pos) + [...rows, ''].join(state.lineBreak) + state.sliceDoc(pos)
}

type Hit = { path: string; line: number; snippet: string; id?: string }
export function ProjectSearch({
  doc,
  docs,
  store,
  go,
  fail,
}: {
  doc: CodeDocument
  docs: CodeDocument[]
  store: CodeEditorStore
  go: (id: string, line: number) => void
  fail: (e: unknown) => void
}) {
  const [query, setQuery] = useState('')
  const [content, setContent] = useState(false)
  const [result, setResult] = useState<{ matches: Hit[]; truncated: boolean }>()
  const local = !!doc.scope.sessionId && !doc.scope.owner.connectionId && !!store.searchScripts
  useEffect(() => {
    let live = true
    setResult(undefined)
    const timer = setTimeout(async () => {
      const q = query.trim().toLowerCase()
      const matches: Hit[] = []
      let truncated = false
      for (const [i, d] of docs.entries()) {
        const path = d.path ?? scriptName(d, i)
        if (!content && path.toLowerCase().includes(q)) matches.push({ id: d.id, path, line: 1, snippet: '' })
        if (content && q) {
          if (d.text.length > 2000000) {
            truncated = true
            continue
          }
          let line = 0
          for (const row of d.text.split(/\r?\n/)) {
            line++
            const pos = row.toLowerCase().indexOf(q)
            if (pos >= 0) matches.push({ id: d.id, path, line, snippet: row.slice(Math.max(0, pos - 30), pos + 110) })
            if (matches.length >= 100) {
              truncated = true
              break
            }
          }
        }
        if (matches.length >= 100) break
      }
      if (local && q && matches.length < 100)
        try {
          const disk = await store.searchScripts!(doc.scope.sessionId!, q, content)
          matches.push(...disk.matches.filter((m) => !docs.some((d) => d.path === m.path)))
          truncated ||= disk.truncated || matches.length > 100
        } catch (e) {
          if (live) fail(e)
        }
      if (live) setResult({ matches: matches.slice(0, 100), truncated })
    }, 200)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query, content, docs])
  async function visit(hit: Hit) {
    try {
      const id = hit.id ?? (await store.openFile(doc.scope, hit.path))
      if (hit.id) store.activate(doc.scope.key, id)
      if (store.current(doc.scope.key)?.id === id) go(id, hit.line)
    } catch (e) {
      fail(e)
    }
  }
  return (
    <>
      <div className="studio-row">
        <input
          autoFocus
          className="control"
          placeholder={local ? t("项目文件名或脚本内容") : t("仅在打开的稿件中查找")}
          maxLength={160}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && result?.matches[0]) void visit(result.matches[0])
          }}
        />
        <label>
          <input type="checkbox" checked={content} onChange={(e) => setContent(e.target.checked)} />
          {t("查找正文")}
        </label>
      </div>
      <div className="studio-list">
        {result?.matches.map((m, i) => (
          <Button key={i} size="sm" variant="ghost" onClick={() => void visit(m)}>
            {m.path}
            {content ? ' · L' + m.line + ' ' + m.snippet : ''}
          </Button>
        ))}
        {result?.truncated
          ? t("只展示部分匹配，部分文件可能已跳过")
          : result && !result.matches.length
            ? t("未找到匹配脚本")
            : null}
      </div>
    </>
  )
}
