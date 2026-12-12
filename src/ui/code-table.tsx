import { 返回图标, 搜索图标 } from './icons.js'
import { useMemo, useState, useEffect, useRef } from 'react'
import { z } from 'zod'
import { Button } from './primitives.js'
import { t, tf } from './i18n/index.js'
import type { CodeDocument, CodeEditorStore } from './state/code-editor.js'
const sample = z.object({
  spatial: z
    .object({
      kind: z.enum(['raster', 'extent']),
      crs: z.string(),
      boxes: z.array(z.array(z.number().nullable()).length(4)).max(200),
    })
    .nullish(),
  paged: z.boolean().optional(),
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
  const [attributes, setAttributes] = useState(false)
  const [failed, setFailed] = useState(false)
  const [column,setColumn] = useState(0)
  const [offset,setOffset] = useState(0)
  const [page, setPage] = useState(0)
  const [searching, setSearching] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState({ col: -1, dir: 1 })
  useEffect(() => {
    let live = true
    setData(undefined)
    setFailed(false)
    void store.variables!(doc.scope.sessionId!, doc.language as 'python' | 'R', name, undefined, offset, column)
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
  }, [doc.id, doc.language, name, offset, column])
  const query = filter.toLowerCase()
  const { col, dir } = sort
  const rows = useMemo(() => {
    const source = data?.rows ?? []
    const rows = query ? source.filter(row => row.some(x => (x ?? 'NA').toLowerCase().includes(query))) : source
    if (col < 0) return rows
    return [...rows].sort((a, b) => {
      const x = a[col], y = b[col]
      if (x == null || y == null) return Number(x == null) - Number(y == null)
      return dir * (x && y && Number.isFinite(Number(x)) && Number.isFinite(Number(y))
        ? Number(x) - Number(y) : x.localeCompare(y))
    })
  }, [data, query, col, dir])
  const pages = Math.ceil(rows.length / 20)
  const missing = useMemo(() => data?.rows.reduce((n, row) => row.reduce((m, x) => m + Number(x === null), n), 0) ?? 0, [data])
  const partial = data && (data.rows.length < data.total || data.columns.length < data.width)
  const paged = data?.paged && !filter && sort.col<0 && (offset>0 || data.total>200)
  const next = !!paged && data && offset+data.rows.length<data.total && data.rows.length===200 && offset<2_000_000_000
  const wide = data?.paged && (data.width > 20 || column > 0)
  const limits = data && wide ? tf("第 {0} 至 {1} 行，第 {2} 至 {3} 列，共 {4} 列。筛选与排序仅适用于本批次，每格最多 120 字符",offset+1,offset+data.rows.length,column+1,column+data.columns.length,data.width) : data?.paged && data.total>200 ? tf("当前批次为第 {0} 至 {1} 行，筛选与排序仅适用于本批次",offset+1,offset+data.rows.length) : t("抽样范围为前 200 行、前 20 列，每格最多 120 字符")
  function closeFilter() {
    setFilter('')
    setPage(0)
    setSearching(false)
    trigger.current?.focus()
  }
  const map = !!data?.spatial && !attributes
  return (
    <>
      <div className="sample-bar">
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("对象列表")}
          data-tooltip={t("对象列表") + ' · ' + limits}
          onClick={back}
        >
          <返回图标 />
        </Button>

        <strong data-tooltip={name}>{name}</strong>
        {data ? (
          <>
            {partial ? (
              <span tabIndex={0} data-tooltip={limits} aria-description={limits}>
                {t("仅预览")} {data.rows.length} × {data.columns.length}
              </span>
            ) : null}
            {missing > 0 ? (
              <span>
                {t("样本缺失")} {missing}
              </span>
            ) : null}
            {data.spatial ? (
              <Button variant="ghost" size="sm" onClick={() => setAttributes(!attributes)}>
                {map ? t("属性数据") : t("查看空间分布")}
              </Button>
            ) : null}
            {!map ? (
              <div className="sample-search">
                {searching ? (
                  <>
                    <input
                      className="control"
                      type="search"
                      autoFocus
                      value={filter}
                      aria-label={t("筛选样本行")}
                      placeholder={t("筛选样本行")}
                      onChange={(e) => {
                        setFilter(e.target.value)
                        setPage(0)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                          e.stopPropagation()
                          e.preventDefault()
                          closeFilter()
                        }
                      }}
                    />
                    {filter ? (
                      <span aria-live="polite">
                        {rows.length}/{data.rows.length}
                      </span>
                    ) : null}
                  </>
                ) : null}
                <Button
                  ref={trigger}
                  size="icon"
                  variant="ghost"
                  aria-pressed={searching}
                  aria-label={t("筛选样本行")}
                  data-tooltip={t("筛选样本行")}
                  onClick={() => (searching ? closeFilter() : setSearching(true))}
                >
                  <搜索图标 />
                </Button>
              </div>
            ) : null}
            {wide ? (
              <div className="sample-pages">
                <Button size="icon" variant="ghost" aria-label={t("上一组列")} data-tooltip={t("上一组列")}
                  disabled={!column || !!filter || col >= 0} onClick={() => setColumn(column - 20)}><返回图标 /></Button>
                <span data-tooltip={limits}>{column + 1}–{column + data.columns.length}/{data.width}</span>
                <Button size="icon" variant="ghost" aria-label={t("下一组列")} data-tooltip={t("下一组列")}
                  disabled={column + 20 >= data.width || column >= 2_000_000_000 || !!filter || col >= 0}
                  onClick={() => setColumn(column + 20)}><返回图标 /></Button>
              </div>
            ) : null}
            {!map && (pages > 1 || paged) ? (
              <div className="sample-pages">
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={t("样本上页")}
                  disabled={!page && !(paged && offset)}
                  onClick={() => { if(page)setPage(page-1);else {setOffset(offset-200);setPage(9)} }}
                >
                  <返回图标 />
                </Button>
                {(paged?offset/20:0)+page+1}/{paged?Math.ceil(data.total/20):pages}
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={t("样本下页")}
                  disabled={page + 1 >= pages && !next}
                  onClick={() => { if(page+1<pages)setPage(page+1);else {setOffset(offset+200);setPage(0)} }}
                >
                  <返回图标 />
                </Button>
              </div>
            ) : null}
          </>
        ) : failed ? (
          t("样本不可用，请确认对象、内核及依赖")
        ) : (
          t("正在读取样本…")
        )}
      </div>
      {map && data ? (
        <ObjectMap data={data} />
      ) : data ? (
        <>
          <div className="code-sample">
            <table>
              <thead>
                <tr>
                  {data.columns.map((label, i) => (
                    <th key={i} aria-sort={i !== col ? undefined : dir > 0 ? 'ascending' : 'descending'}>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSort({ col: col === i && dir < 0 ? -1 : i, dir: col === i ? -dir : 1 })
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
                {!rows.length ? (
                  <tr>
                    <td colSpan={data.width || 1}>{filter ? t("没有匹配内容") : t("空数据表")}</td>
                  </tr>
                ) : null}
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

// Coordinates stay in the source CRS. Raster swatches are in pixel order, never a basemap.
function ObjectMap({ data }: { data: z.infer<typeof sample> }) {
  const geo = data.spatial!
  if (geo.kind === 'raster') {
    const values = data.rows.flat().map((v) => (v === null ? NaN : Number(v)))
    const finite = values.filter(Number.isFinite)
    if (!finite.length) return <p className="hint">{t("没有有效空间值")}</p>
    const min = Math.min(...finite),
      max = Math.max(...finite),
      w = data.columns.length
    return (
      <figure className="object-map">
        <svg
          role="img"
          aria-label={t("首波段抽样")}
          viewBox={`0 0 ${w} ${data.rows.length}`}
          shapeRendering="crispEdges"
        >
          {values.map((n, i) =>
            Number.isFinite(n) ? (
              <rect
                key={i}
                x={i % w}
                y={Math.floor(i / w)}
                width={1}
                height={1}
                fill="currentColor"
                opacity={min === max ? 1 : 0.14 + (0.86 * (n - min)) / (max - min)}
              >
                <title>{n}</title>
              </rect>
            ) : null,
          )}
        </svg>
        <figcaption>
          {t("首波段抽样")} · {min} – {max} · {geo.crs}
        </figcaption>
      </figure>
    )
  }
  const boxes = geo.boxes.flatMap((b, i) =>
    b.every(Number.isFinite) ? [{ i, x: b[0]!, y: b[1]!, right: b[2]!, top: b[3]! }] : [],
  )
  if (!boxes.length) return <p className="hint">{t("没有有效空间值")}</p>
  const x0 = Math.min(...boxes.map((b) => b.x)),
    y1 = Math.max(...boxes.map((b) => b.top))
  const width = Math.max(...boxes.map((b) => b.right)) - x0,
    height = y1 - Math.min(...boxes.map((b) => b.y))
  const scale = Math.min(width ? 300 / width : Infinity, height ? 120 / height : Infinity, 1e12)
  return (
    <figure className="object-map">
      <svg role="img" aria-label={t("样本要素范围")} viewBox="0 0 320 140">
        {boxes.map((b) => {
          const x = (b.x - x0 - width / 2) * scale + 160,
            y = (y1 - b.top - height / 2) * scale + 70
          const w = (b.right - b.x) * scale,
            h = (b.top - b.y) * scale
          return w || h ? (
            <rect
              key={b.i}
              x={x}
              y={y}
              width={Math.max(w, 1)}
              height={Math.max(h, 1)}
              stroke="currentColor"
              fill="currentColor"
              fillOpacity=".12"
            >
              <title>{geo.boxes[b.i]!.join(', ')}</title>
            </rect>
          ) : (
            <circle key={b.i} cx={x} cy={y} r="3" fill="currentColor">
              <title>
                {b.x}, {b.y}
              </title>
            </circle>
          )
        })}
      </svg>
      <figcaption>
        {t("样本要素范围")} · {boxes.length} · {geo.crs}
      </figcaption>
    </figure>
  )
}
