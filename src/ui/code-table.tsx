import { useState, useEffect } from 'react'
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
  const rows = (data?.rows ?? []).filter((row) =>
    row.some((x) => (x ?? 'NA').toLowerCase().includes(filter.toLowerCase())),
  )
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
      <div className="studio-row">
        <Button variant="ghost" size="sm" onClick={back}>
          {t("对象列表")}
        </Button>
        <strong>{name}</strong>
        {data ? (
          <>
            {data.total} × {data.width}
            <input
              className="control"
              value={filter}
              placeholder={t("筛选样本行")}
              onChange={(e) => {
                setFilter(e.target.value)
                setPage(0)
              }}
            />
            <Button size="sm" disabled={!page} onClick={() => setPage(page - 1)}>
              {t("样本上页")}
            </Button>
            {page + 1}/{Math.max(1, Math.ceil(rows.length / 20))}
            <Button size="sm" disabled={(page + 1) * 20 >= rows.length} onClick={() => setPage(page + 1)}>
              {t("样本下页")}
            </Button>
          </>
        ) : failed ? (
          t("样本不可用，请确认对象、内核及依赖")
        ) : (
          t("正在读取样本…")
        )}
      </div>
      {data ? (
        <>
          <p className="hint">
            {t("抽样范围为前 200 行、前 20 列，每格最多 120 字符")} · {t("样本缺失")}{' '}
            {data.rows.reduce((n, r) => n + r.filter((x) => x === null).length, 0)}
          </p>
          <div className="code-sample">
            <table>
              <thead>
                <tr>
                  {data.columns.map((label, i) => (
                    <th key={i}>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSort({ col: i, dir: col === i ? -dir : 1 })
                          setPage(0)
                        }}
                      >
                        {label} · {data.types[i]} {i === col ? (dir > 0 ? '↑' : '↓') : ''}
                      </Button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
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
