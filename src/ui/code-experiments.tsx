import { useState, useEffect } from 'react'
import type { Cell } from '../protocol/notebook-cells.js'
import type { CodeDocument, CodeEditorStore } from './state/code-editor.js'
import { KernelPlotGallery } from './kernel-plot-gallery.js'
import { runSummary } from './code-analysis.js'
import { Button } from './primitives.js'
import { t } from './i18n/index.js'

type Fields = { title: string; params: string; dataset: string; split: string; metric: string; value: string }
type Snapshot = Fields & {
  key: string
  at: number
  path: string
  language: string
  text: string
  output: string
  cell: string
  executed: string
  line: number
}
export function delta(a: Fields, b: Fields) {
  if (
    !a.dataset ||
    !a.split ||
    !a.metric ||
    a.dataset !== b.dataset ||
    a.split !== b.split ||
    a.metric !== b.metric ||
    !a.value.trim() ||
    !b.value.trim()
  )
    return
  const result = Number(a.value) - Number(b.value)
  if (Number.isFinite(result)) return Number(result.toPrecision(10))
}

// A single transaction per read-modify-write prevents lost updates across windows.
function versions(scope: string, change?: Snapshot | string) {
  return new Promise<Snapshot[]>((resolve, reject) => {
    const request = indexedDB.open('dawn-experiments', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('versions')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('versions', change ? 'readwrite' : 'readonly')
      const table = tx.objectStore('versions'),
        read = table.get(scope)
      let rows: Snapshot[] = []
      tx.onabort = () => reject(tx.error ?? Error(t("已达本会话上限，请先移除旧版本")))
      tx.oncomplete = () => resolve(rows)
      read.onsuccess = () => {
        rows = read.result ?? []
        if (!change) return
        rows = typeof change === 'string' ? rows.filter((r) => r.key !== change) : [change, ...rows]
        if (rows.length > 15 || new Blob([JSON.stringify(rows)]).size > 4 * 1024 * 1024) {
          tx.abort()
          return
        }
        table.put(rows, scope)
      }
      db.close()
    }
  })
}

export function Experiments({
  doc,
  store,
  cells,
  runs,
}: {
  doc: CodeDocument
  store: CodeEditorStore
  cells: readonly Cell[]
  runs: ReturnType<CodeEditorStore['$runs']['get']>
}) {
  const scope = JSON.stringify([doc.scope.key, doc.scope.sessionId])
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [adding, setAdding] = useState(false)
  const [list, setList] = useState<Snapshot[]>([])
  const [err, error] = useState('')
  const [busy, setBusy] = useState(false)
  const [remove, setRemove] = useState('')
  const [source, choose] = useState('')
  const [fields, setFields] = useState<Fields>({ title: '', params: '', dataset: '', split: '', metric: '', value: '' })
  const labels = {
    title: t("实验名称"),
    params: t("参数与随机种子"),
    dataset: t("数据版本"),
    split: t("评估划分"),
    metric: t("指标与单位"),
    value: t("指标值"),
  }
  useEffect(() => {
    let live = true
    versions(scope).then(
      (rows) => {
        if (live) setList(rows)
      },
      (e) => {
        if (live) error(String(e))
      },
    )
    return () => {
      live = false
    }
  }, [scope])
  async function save(change: Snapshot | string) {
    setBusy(true)
    error('')
    try {
      setList(await versions(scope, change))
      setRemove('')
      if (typeof change !== 'string') {
        setFields({ ...fields, title: '', value: '' })
        setAdding(false)
        choose('')
      }
    } catch (e) {
      error(String(e))
    } finally {
      setBusy(false)
    }
  }
  const id = (r: (typeof runs)[number]) => r.cellId ?? String(r.at)
  const run = runs.find((r) => id(r) === source)
  function mark() {
    if (source && !run) return
    const result = run?.cellId ? cells.find((c) => c.id === run.cellId) : undefined
    void save({
      ...fields,
      title: fields.title.trim(),
      dataset: fields.dataset.trim(),
      split: fields.split.trim(),
      metric: fields.metric.trim(),
      key: crypto.randomUUID(),
      at: run?.at ?? Date.now(),
      path: run?.label ?? doc.path ?? doc.draftPath ?? doc.language,
      language: run?.language ?? doc.language,
      text: run?.snapshot ?? doc.text,
      executed: run?.code ?? '',
      line: run?.firstLine ?? 1,
      cell: run?.cellId ?? '',
      output: result ? runSummary(result) : (run?.error ?? ''),
    })
  }
  return (
    <div className="studio-list">
      <span>{t("本机保存脚本与输出摘要 · 每个会话最多 15 条，共 4 MiB")}</span>
      {list.length && !adding ? (
        <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
          {t("新增实验记录")}
        </Button>
      ) : (
        <div className="studio-row">
          <select
            className="control"
            aria-label={t("实验来源")}
            value={source}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">{t("当前草稿快照")}</option>
            {runs.map((r) => (
              <option value={id(r)} key={id(r)}>
                {new Date(r.at).toLocaleTimeString()} · L{r.firstLine} · {r.code.slice(0, 35)}
              </option>
            ))}
          </select>
          {(Object.keys(labels) as (keyof Fields)[]).map((k) => (
            <input
              className="control"
              key={k}
              style={{ width: 145 }}
              maxLength={300}
              placeholder={labels[k]}
              aria-label={labels[k]}
              value={fields[k]}
              onChange={(e) => setFields({ ...fields, [k]: e.target.value })}
            />
          ))}
          <Button
            size="sm"
            disabled={
              busy ||
              !fields.title.trim() ||
              (!!source && !run) ||
              (!!fields.value.trim() && !Number.isFinite(Number(fields.value)))
            }
            onClick={mark}
          >
            {t("标记实验")}
          </Button>
        </div>
      )}
      {err ? <span role="alert">{err}</span> : null}
      {list.map((r, i) => {
        const d = i ? delta(list[0]!, r) : undefined
        const result = expanded.has(r.key) && r.cell ? cells.find((c) => c.id === r.cell) : undefined
        return (
          <details key={r.key} onToggle={e => {
            const open = e.currentTarget.open
            setExpanded(keys => {
              const next = new Set(keys)
              if (open) next.add(r.key)
              else next.delete(r.key)
              return next
            })
          }}>
            <summary>
              {[
                r.title,
                r.metric,
                r.value,
                new Date(r.at).toLocaleString(),
                i ? (d === undefined ? t("缺少共同评价口径") : t("最新版本减此版本") + ' ' + d) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </summary>
            {expanded.has(r.key) && <>
            <pre className="code-object-preview">
              {[
                r.path,
                r.params,
                r.dataset,
                r.split,
                r.executed ? 'L' + r.line : '',
                (r.executed || r.text).slice(0, 4000),
                r.output,
              ]
                .filter(Boolean)
                .join('\n')}
            </pre>
            {result && result.outputs.some((o) => o.output.kind === 'display' || o.output.kind === 'result') ? (
              <KernelPlotGallery cells={[result]} />
            ) : null}
            <div className="studio-row">
              <Button
                size="sm"
                onClick={() =>
                  store.activate(doc.scope.key, store.openSource(doc.scope, crypto.randomUUID(), r.text, r.language))
                }
              >
                {t("从实验新建草稿")}
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => (remove === r.key ? void save(r.key) : setRemove(r.key))}
              >
                {remove === r.key ? t("确认移除此记录") : t("移除实验版本")}
              </Button>
            </div>
            </>}
          </details>
        )
      })}
    </div>
  )
}
