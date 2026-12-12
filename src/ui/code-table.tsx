import { 返回图标, 搜索图标 } from "./icons.js"
import { useState, useEffect, useRef } from 'react'
import { z } from 'zod'
import { Button } from './primitives.js'
import { t } from './i18n/index.js'
import type { CodeDocument, CodeEditorStore } from './state/code-editor.js'
const sample = z.object({
  total: z.number(),
  width: z.number(),
  columns: z.array(z.string()).max(20),
  types: z.array(z.string()).max(20),
  rows: z.array(z.array(z.string().nullable()).max(20)).max(200),
})
export function TableSample({
  doc,
  name,
  store,
  back,
}: {
  doc: CodeDocument
  name: string
  store: CodeEditorStore
  back: () => void
}) {
  const [data, setData] = useState<z.infer<typeof sample>>()
  const [failed, setFailed] = useState(false)
  const [page, setPage] = useState(0)
  const [searching, setSearching] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState({ col: -1, dir: 1 })
  useEffect(() => {
    let live = true
    void store.variables!(doc.scope.sessionId!, doc.language as 'python' | 'R', name)
      .then((result) => {
        if (!live) return
        if (!result?.supported) throw Error()
        setData(sample.parse(JSON.parse(result.variables[0]!.preview)))
      })
      .catch(() => {
        if (live) setFailed(true)
      })
    return () => {
      live = false
    }
  }, [doc.id, doc.language, name])
  const query = filter.toLowerCase()
  const rows = (data?.rows ?? []).filter(row =>
    !query || row.some(x => (x ?? 'NA').toLowerCase().includes(query)),
  )
  const pages = Math.ceil(rows.length / 20)
  const missing = data?.rows.reduce((n, row) => n + row.filter(x => x === null).length, 0) ?? 0
  const partial = data && (data.rows.length < data.total || data.columns.length < data.width)
  const limits = t("抽样范围为前 200 行、前 20 列，每格最多 120 字符")
  function closeFilter() {
    setFilter('')
    setPage(0)
    setSearching(false)
    trigger.current?.focus()
  }
  const { col, dir } = sort
  if (col >= 0)
    rows.sort((a, b) => {
      const x = a[col],
        y = b[col]
      if (x == null || y == null) return Number(x == null) - Number(y == null)
      return (
        dir *
        (x && y && Number.isFinite(Number(x)) && Number.isFinite(Number(y))
          ? Number(x) - Number(y)
          : x.localeCompare(y))
      )
    })
  return (
    <>
      <div className="sample-bar">
        <Button variant="ghost" size="icon" aria-label={t("对象列表")} data-tooltip={t("对象列表")} onClick={back}>
          <返回图标 />
        </Button>
        <strong title={name}>{name}</strong>
        {data ? (
          <>
            <span tabIndex={0} data-tooltip={limits} aria-description={limits}>
              {data.total} × {data.width}
              {partial ? ' · ' + t("仅预览") + ' ' + data.rows.length + ' × ' + data.columns.length : ''}
            </span>
            {missing > 0 ? <span>{t("样本缺失")} {missing}</span> : null}
            <div className="sample-search">
              {searching ? <>
                <input className="control" type="search" autoFocus value={filter}
                  aria-label={t("筛选样本行")} placeholder={t("筛选样本行")}
                  onChange={e => {setFilter(e.target.value); setPage(0)}}
                  onKeyDown={e => {
                    if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                      e.stopPropagation()
                      e.preventDefault()
                      closeFilter()
                    }
                  }} />
                {filter ? <span aria-live="polite">{rows.length}/{data.rows.length}</span> : null}
              </> : null}
              <Button ref={trigger} size="icon" variant="ghost" aria-pressed={searching}
                aria-label={t("筛选样本行")} data-tooltip={t("筛选样本行")}
                onClick={() => searching ? closeFilter() : setSearching(true)}>
                <搜索图标 />
              </Button>
            </div>
            {pages > 1 ? <div className="sample-pages">
              <Button size="icon" variant="ghost" aria-label={t("样本上页")} disabled={!page} onClick={() => setPage(page - 1)}>
                <返回图标 />
              </Button>
              {page + 1}/{pages}
              <Button size="icon" variant="ghost" aria-label={t("样本下页")} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
                <返回图标 />
              </Button>
            </div> : null}
          </>
        ) : failed ? (
          t("样本不可用，请确认对象、内核及依赖")
        ) : (
          t("正在读取样本…")
        )}
      </div>
      {data ? (
        <>
          <div className="code-sample">
            <table>
              <thead>
                <tr>
                  {data.columns.map((label, i) => (
                    <th key={i} aria-sort={i !== col ? undefined : dir > 0 ? "ascending" : "descending"}>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSort({ col: i, dir: col === i ? -dir : 1 })
                          setPage(0)
                        }}
                      >
                        {label} <span>{data.types[i]}</span> {i === col ? (dir > 0 ? '↑' : '↓') : ''}
                      </Button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {!rows.length ? <tr><td colSpan={data.width || 1}>{filter ? t("没有匹配内容") : t("空数据表")}</td></tr> : null}
                {rows.slice(page * 20, page * 20 + 20).map((row, i) => (
                  <tr key={i}>
                    {row.map((value, j) => (
                      <td key={j}>{value ?? 'NA'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </>
  )
}
