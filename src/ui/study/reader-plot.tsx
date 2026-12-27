import { useRef, useState } from 'react'
import { Button } from '../primitives.js'
import { x, goLabel, Modal } from './common.js'
import { safeCsv } from './synthesis-export.js'
import { downloadText } from './storage.js'
import type { StudyClip, StudyPaper } from './types.js'

import {
  traceLimit,
  tracePlot,
  type TraceMode,
  type Detection,
  type TraceInfo,
  type Position,
  type TraceResult,
} from './plot-trace.js'
import './plot-track.css'
type Point = Position &
  Partial<Pick<Detection, 'diameter' | 'flags'>> & {
    series?: string
    trace?: TraceInfo
    batch?: number
    original?: Position
  }
type Scale = 'linear' | 'log'
const digits = (n: number) => String(Number(n.toPrecision(6)))

// Fit two independent axis-aligned axes. Points are measured in the
// displayed crop, so resizing the window doesn't change their coordinates.
export function plotAxis(p1: number, p2: number, a: string, b: string, scale: Scale) {
  if (![a, b].every((v) => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim()))) return
  const low = Number(a),
    high = Number(b)
  if (![low, high, p1, p2].every(Number.isFinite) || low === high || Math.abs(p2 - p1) < 0.02) return
  if (scale === 'log' && (low <= 0 || high <= 0)) return
  return (pixel: number) => {
    const t = (pixel - p1) / (p2 - p1)
    // Never extrapolate data beyond either pair of reference ticks.
    if (!Number.isFinite(t) || t < 0 || t > 1) return
    const y = scale === 'log' ? Math.exp((1 - t) * Math.log(low) + t * Math.log(high)) : (1 - t) * low + t * high
    return Number.isFinite(y) ? y : undefined
  }
}
const ticks = ['X₁', 'X₂', 'Y₁', 'Y₂']

export function PlotReader({
  paper,
  clip,
  caption,
  close,
  save,
}: {
  paper: StudyPaper
  clip: StudyClip
  caption: string
  close: () => void
  save: (text: string) => void
}) {
  const [points, set] = useState<Point[]>([])
  const [values, enter] = useState(['', '', '', ''])
  const [scales, scale] = useState<Scale[]>(['linear', 'linear'])
  const [labels, label] = useState(['', ''])
  const [verified, check] = useState(false)
  const [cursor, move] = useState<Point>({ x: 0.5, y: 0.5 })
  const [problem, report] = useState('')
  const [mode, choose] = useState<'manual' | TraceMode>('manual')
  const [series, rename] = useState('A')
  const [samples, count] = useState(25)
  const [tolerance, adjust] = useState(48)
  const [suppressGrid, grid] = useState(true)
  const [preview, propose] = useState<TraceResult>()
  const [excluded, exclude] = useState<number[]>([])
  const [moving, correct] = useState(-1)
  const [hilite, hilight] = useState(-1)
  const image = useRef<HTMLImageElement>(null)
  const nextId = useRef(1)
  const currentSeries = series.trim() || 'A'
  const axis = (idx: number, k: keyof Position) =>
    points[2 * idx + 1] &&
    plotAxis(points[2 * idx]![k], points[2 * idx + 1]![k], values[2 * idx]!, values[2 * idx + 1]!, scales[idx]!)
  const X = axis(0, 'x'),
    Y = axis(1, 'y')
  const enough = points.length >= 4
  const ready = !!X && !!Y
  const entries = points.slice(4).map((p) => ({ p, x: X?.(p.x), y: Y?.(p.y) }))
  const outside = entries.some((p) => p.x === undefined || p.y === undefined)
  const valid = ready && entries.length > 0 && !outside && !preview && moving === -1
  const revise = () => {
    check(false)
    report('')
  }
  const clearPreview = () => {
    propose(undefined)
    exclude([])
    correct(-1)
    hilight(-1)
    revise()
  }
  const analyze = (seed: Position) => {
    clearPreview()
    if (mode === 'manual') return
    const source = image.current
    if (!source?.naturalWidth) {
      report(x('图像还未就绪。', 'The plot is still loading.'))
      return
    }
    try {
      const canvas = document.createElement('canvas')
      const ratio = Math.min(1, traceLimit / Math.max(source.naturalWidth, source.naturalHeight))
      const w = (canvas.width = Math.round(source.naturalWidth * ratio))
      const h = (canvas.height = Math.round(source.naturalHeight * ratio))
      const ctx = canvas.getContext('2d', { alpha: false })
      if (!ctx) throw new Error()
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(source, 0, 0, w, h)
      const result = tracePlot(ctx.getImageData(0, 0, w, h), points, seed, {
        mode,
        samples,
        tolerance,
        suppressGrid: mode === 'line' && suppressGrid,
      })
      if (!result) {
        report(
          mode === 'line'
            ? x(
                '未找到连续轨迹。请点在线上，尝试调整色差、关闭网格过滤或改用手动。',
                'No continuous stroke. Click the line, adjust tolerance, disable the grid filter or use manual mode.',
              )
            : x(
                '未识别到同类实心圆点。可调整色差、放大原页重截或手动标点。',
                'No matching filled circles. Try a different tolerance, a sharper crop or manual selection.',
              ),
        )
        return
      }
      propose(result)
    } catch {
      report(x('无法读取图像像素，请改用手动标点。', 'Cannot access pixels. Use manual mode.'))
    }
  }
  const candidates = preview?.points.filter((_, i) => !excluded.includes(i)) ?? []
  const capacity = 200 - entries.length
  function accept() {
    if (!preview || !ready || !candidates.length || candidates.length > capacity) return
    const batch = nextId.current++
    set([...points, ...candidates.map((p) => ({ ...p, batch, series: currentSeries, trace: preview.info }))])
    clearPreview()
  }
  const add = (p: Position) => {
    if (enough && !ready) return
    if (ready && (X(p.x) === undefined || Y(p.y) === undefined)) {
      report(x('超出校准范围，请选取两轴刻度范围内的数据点。', 'Select a point between the calibrated ticks.'))
      return
    }
    revise()
    if (!enough) {
      set([...points, p])
      return
    }
    if (moving >= 0) {
      const relocate = <T extends Point>(pt: T) => ({
        ...pt,
        ...p,
        original: pt.original ?? { x: pt.x, y: pt.y },
      })
      if (preview) propose({ ...preview, points: preview.points.map((pt, i) => (i === moving ? relocate(pt) : pt)) })
      else set(points.map((pt, i) => (i === moving + 4 ? relocate(pt) : pt)))
      correct(-1)
      hilight(-1)
      return
    }
    if (mode !== 'manual') {
      if (preview) {
        report(
          x(
            '请先采用或取消当前候选。修正单点可在表格里选「移点」。',
            'Accept or discard this preview first. To reposition a point, choose Move in its row.',
          ),
        )
        return
      }
      analyze(p)
      return
    }
    if (!capacity) {
      report(x('单次最多 200 个数据点。', 'Up to 200 points per crop.'))
      return
    }
    set([...points, { ...p, series: currentSeries }])
  }
  const step = !enough
    ? x('点击刻度 ', 'Click tick ') + ticks[points.length]
    : !ready
      ? x('请核对刻度值和轴间距', 'Check axis values and spacing')
      : moving >= 0
        ? x('点击修正点位 #', 'Reposition #') + (moving + 1)
        : preview
          ? x('核对标记后采用候选', 'Check the points, then accept')
          : mode === 'manual'
            ? x('点击曲线取点', 'Select data points')
            : mode === 'line'
              ? x('点击一条线追踪', 'Click a line to trace it')
              : x('点击实心圆点的中心', 'Click a filled circle')
  const flags = (p: Point) =>
    (p.flags ?? [])
      .map(
        (f) =>
          ({
            gap: x('断线附近', 'Near gap'),
            edge: x('水平边线', 'Horizontal edge'),
            crossing: x('多线靠近', 'Nearby lines'),
            broad: x('笔画变宽', 'Wider stroke'),
            shape: x('形状差异', 'Shape differs'),
          })[f],
      )
      .join(' · ')
  const displayed: Point[] = preview?.points ?? points.slice(4)
  const lastBatch = entries.at(-1)?.p.batch
  const fmt = (v: number | undefined) => (v === undefined ? '' : digits(v))
  const csvRows = entries.map(({ x: a, y: b, p }, i) => [String(i + 1), fmt(a), fmt(b), digits(p.x), digits(p.y)])
  const calibration = JSON.stringify({
    crop: clip.rects?.[0],
    ticks: points.slice(0, 4).map((pt, i) => [ticks[i], values[i], digits(pt.x), digits(pt.y)]),
    scales,
  })
  const heads = [labels[0]?.trim() || 'X', labels[1]?.trim() || 'Y']
  const title = x('图中估读', 'Digitized estimate')
  const download = () => {
    if (!valid || !verified) return
    const header = [
      'Point',
      'X_estimate',
      'Y_estimate',
      'Relative_X',
      'Relative_Y',
      'X_label',
      'Y_label',
      'Figure',
      'Page',
      'Paper',
      'DOI',
      'Calibration',
      'Series',
      'Method',
      'Batch',
      'Review_flags',
      'Repositioned_from_relative_xy',
      'Detected_width_px',
      'Trace_settings',
      'Paper_ID',
    ]
    const data = csvRows.map((r, i) => {
      const p = entries[i]!.p
      return [
        ...r,
        ...heads,
        caption,
        String(clip.page),
        paper.title,
        paper.doi,
        calibration,
        p.series!,
        p.trace?.mode ?? 'manual',
        String(p.batch ?? ''),
        p.flags?.join('|') ?? '',
        p.original ? JSON.stringify([p.original.x, p.original.y]) : '',
        fmt(p.diameter),
        p.trace ? JSON.stringify(p.trace) : '',
        paper.id,
      ]
    })
    downloadText(
      paper.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 72) + '-p' + clip.page + '-points.csv',
      'text/csv;charset=utf-8',
      safeCsv([header, ...data]),
    )
  }
  return (
    <Modal title={x('曲线取点', 'Read plotted values')} close={close}>
      <p className="hint">
        {goLabel(clip.page)} ·{' '}
        {x(
          '依次点击水平轴 X₁、X₂ 和垂直轴 Y₁、Y₂，填入刻度值。各系列共用刻度和单位。双纵轴请分开校准并导出。',
          'Click X₁, X₂, Y₁ and Y₂ in order and enter tick values. Series share axes and units. Calibrate and export dual axes separately.',
        )}
      </p>
      <div className="study-plot" data-tracing={mode !== 'manual'}>
        <div>
          <div className="study-reader-action-row">
            <strong aria-live="polite">{step}</strong>
            <Button
              size="xs"
              variant="ghost"
              disabled={!points.length || !!preview || moving >= 0}
              onClick={() => {
                clearPreview()
                set(points.slice(0, -1))
                if (points.length === 4) choose('manual')
              }}
            >
              {x('撤销上一点', 'Undo last point')}
            </Button>
            {lastBatch !== undefined && !preview && (
              <Button
                size="xs"
                variant="ghost"
                disabled={moving >= 0}
                onClick={() => {
                  clearPreview()
                  set(points.filter((p) => p.batch !== lastBatch))
                }}
              >
                {x('撤销上批', 'Undo batch')}
              </Button>
            )}
            <Button
              size="xs"
              variant="ghost"
              disabled={!points.length}
              onClick={() => {
                clearPreview()
                set([])
                choose('manual')
              }}
            >
              {x('重新校准', 'Reset points')}
            </Button>
          </div>
          <button
            type="button"
            className="study-plot-image"
            aria-label={x('图中标点', 'Plot selection')}
            onClick={(e) => {
              if (e.detail === 0) {
                add(cursor)
                return
              }
              const box = e.currentTarget.getBoundingClientRect()
              if (!box.width || !box.height) return
              add({ x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height })
            }}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
              e.preventDefault()
              const step = e.shiftKey ? 0.02 : 0.002
              const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
              const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
              const clamp = (n: number) => Math.max(0, Math.min(1, n))
              move((p) => ({ x: clamp(p.x + dx), y: clamp(p.y + dy) }))
            }}
          >
            <img ref={image} src={clip.image} alt={caption || title} draggable={false} />
            <span className="study-plot-cursor" style={{ left: cursor.x * 100 + '%', top: cursor.y * 100 + '%' }} />
            {ready && (
              <span
                className="plot-calibration"
                style={{
                  left: Math.min(points[0]!.x, points[1]!.x) * 100 + '%',
                  top: Math.min(points[2]!.y, points[3]!.y) * 100 + '%',
                  width: Math.abs(points[0]!.x - points[1]!.x) * 100 + '%',
                  height: Math.abs(points[2]!.y - points[3]!.y) * 100 + '%',
                }}
              />
            )}
            {points.map((p, i) => (
              <span
                key={i}
                className="study-plot-dot"
                data-active={!preview && i >= 4 && (moving === i - 4 || (moving === -1 && hilite === i - 4))}
                data-muted={i >= 4 && !!preview}
                data-check={!!p.flags?.length}
                style={{ left: p.x * 100 + '%', top: p.y * 100 + '%' }}
              >
                {(i < 4 || (!preview && (entries.length <= 12 || hilite === i - 4 || moving === i - 4))) && (
                  <b>{i < 4 ? ticks[i] : i - 3}</b>
                )}
              </span>
            ))}
            {preview?.points.map((p, i) => (
              <span
                key={'candidate-' + i}
                className="study-plot-dot plot-candidate"
                data-muted={excluded.includes(i)}
                data-check={!!p.flags.length}
                data-active={moving === i || (moving === -1 && hilite === i)}
                style={{ left: p.x * 100 + '%', top: p.y * 100 + '%' }}
              >
                {(preview.points.length <= 12 || hilite === i || moving === i) && <b>{i + 1}</b>}
              </span>
            ))}
          </button>
          {enough && (
            <div className="plot-track">
              <div className="plot-track-controls">
                {(['manual', 'line', 'markers'] as const).map((k) => (
                  <Button
                    key={k}
                    size="xs"
                    aria-pressed={mode === k}
                    variant={mode === k ? 'primary' : 'ghost'}
                    onClick={() => {
                      if (k === mode) return
                      clearPreview()
                      choose(k)
                    }}
                  >
                    {k === 'manual'
                      ? x('手动取点', 'Manual')
                      : k === 'line'
                        ? x('追踪曲线', 'Trace line')
                        : x('识别圆点', 'Find dots')}
                  </Button>
                ))}
                <label className="plot-track-series">
                  {x('系列', 'Series')}
                  <input
                    className="control"
                    maxLength={48}
                    value={series}
                    aria-label={x('当前系列', 'Current series')}
                    onChange={(e) => {
                      revise()
                      rename(e.target.value)
                    }}
                  />
                </label>
              </div>
              {mode !== 'manual' && (
                <>
                  <div className="plot-track-controls">
                    <label>
                      {x('色差', 'Tolerance')}
                      <select
                        className="control"
                        value={tolerance}
                        onChange={(e) => {
                          adjust(Number(e.target.value))
                          clearPreview()
                        }}
                      >
                        {[18, 32, 48, 68, 90].map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                    {mode === 'line' && (
                      <>
                        <label>
                          {x('采样上限', 'Sample limit')}
                          <select
                            className="control"
                            value={samples}
                            onChange={(e) => {
                              count(Number(e.target.value))
                              clearPreview()
                            }}
                          >
                            {[6, 10, 15, 25, 50, 100, 200].map((v) => (
                              <option key={v} value={v}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="study-check">
                          <input
                            type="checkbox"
                            checked={suppressGrid}
                            onChange={(e) => {
                              grid(e.target.checked)
                              clearPreview()
                            }}
                          />
                          {x('过滤网格', 'Mask grid')}
                        </label>
                      </>
                    )}
                  </div>
                  <div className="hint">
                    {mode === 'line'
                      ? x(
                          '按颜色和走向追踪一段线。遇断线或同色交叉请分段核对，水平曲线可关网格过滤。采样点不代表独立观测。',
                          'Follow one stroke by colour and direction. Check gaps and crossings. Disable grid masking for flat curves. Samples are not independent observations.',
                        )
                      : x(
                          '匹配相近大小、颜色的实心圆。注意图例、同色系列和落在刻度边界外的圆心。',
                          'Matches filled dots of similar size and colour. Check legends, same-colour groups and points outside the calibrated range.',
                        )}
                  </div>
                </>
              )}
              {preview && (
                <div className="plot-track-review">
                  <div className="plot-track-controls" aria-live="polite">
                    <span className="plot-swatch" style={{ backgroundColor: preview.info.rgb }} />
                    <strong>
                      {x('候选', 'Candidates')} {candidates.length} / {preview.points.length}
                    </strong>
                    {preview.info.coverage !== undefined && (
                      <span
                        title={x('有匹配线条的像素列占横轴范围的比例', 'Fraction of columns containing matched pixels')}
                      >
                        {x('横轴覆盖 ', 'X coverage ')}
                        {Math.round(preview.info.coverage * 100)}%
                      </span>
                    )}
                    <span>
                      {x('提醒 ', 'Flags ')}
                      {preview.points.filter((p) => p.flags.length).length}
                    </span>
                  </div>
                  <div className="plot-track-controls">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={moving >= 0 || !preview.points.some((p) => p.flags.length)}
                      onClick={() =>
                        exclude([
                          ...new Set([...excluded, ...preview.points.flatMap((p, i) => (p.flags.length ? [i] : []))]),
                        ])
                      }
                    >
                      {x('排除提醒点', 'Exclude flagged')}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={moving >= 0 || !excluded.length}
                      onClick={() => exclude([])}
                    >
                      {x('恢复全部', 'Restore all')}
                    </Button>
                    <Button
                      size="xs"
                      disabled={moving >= 0 || !ready || !candidates.length || candidates.length > capacity}
                      variant="primary"
                      onClick={accept}
                    >
                      {x('采用候选', 'Accept points')}
                    </Button>
                    <Button size="xs" variant="ghost" onClick={clearPreview}>
                      {x('取消候选', 'Discard')}
                    </Button>
                  </div>
                  {candidates.length > capacity && (
                    <p className="caveat">
                      {x('还可添加 ', 'Remaining capacity ')}
                      {capacity}
                      {x(' 点，请先排除部分候选。', ' points. Exclude some candidates first.')}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="hint">
            {x(
              '可用方向键移动光标，Shift 加速，回车取点。',
              'Arrow keys move the cursor, Shift moves faster, Enter selects.',
            )}
          </div>
        </div>
        <div>
          {['X', 'Y'].map((name, i) => (
            <div key={name} className="study-plot-axis">
              <input
                className="control"
                aria-label={name + x(' 变量与单位', ' variable and unit')}
                placeholder={name + x(' 变量与单位', ' variable and unit')}
                value={labels[i]}
                maxLength={80}
                onChange={(e) => {
                  revise()
                  label(labels.map((v, j) => (j === i ? e.target.value : v)))
                }}
              />
              <select
                className="control"
                aria-label={name + x(' 轴类型', ' scale')}
                value={scales[i]}
                onChange={(e) => {
                  revise()
                  scale(scales.map((v, j) => (j === i ? (e.target.value as Scale) : v)))
                }}
              >
                <option value="linear">{x('线性', 'Linear')}</option>
                <option value="log">{x('对数', 'Log')}</option>
              </select>
              {[2 * i, 2 * i + 1].map((j) => (
                <label key={j}>
                  {ticks[j]}
                  {points[j] ? ' ✓' : ''}
                  <input
                    className="control"
                    aria-label={ticks[j]}
                    value={values[j]}
                    maxLength={24}
                    onChange={(e) => {
                      revise()
                      enter(values.map((v, k) => (k === j ? e.target.value : v)))
                    }}
                  />
                </label>
              ))}
            </div>
          ))}
          {enough && !ready && (
            <p className="caveat">
              {x(
                '刻度应为不同数值，间隔至少为图幅的 2%。对数轴只能填正值。',
                'Use distinct values at least 2% of the image apart. A log scale requires positive values.',
              )}
            </p>
          )}
          {problem && (
            <p role="alert" className="caveat">
              {problem}
            </p>
          )}
          {!!displayed.length && (
            <div className="study-plot-rows" key={preview ? 'preview' : 'accepted'}>
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{x('系列', 'Series')}</th>
                    {heads.map((h, i) => (
                      <th key={i}>{h}</th>
                    ))}
                    <th>{preview ? x('待核对', 'Preview') : x('已加入', 'Added')}</th>
                  </tr>
                </thead>
                <tbody>
                  {displayed.map((p, i) => {
                    const dropped = !!preview && excluded.includes(i)
                    const active = moving === i
                    return (
                      <tr
                        key={i}
                        data-dropped={dropped}
                        data-moving={active}
                        onMouseEnter={() => hilight(i)}
                        onMouseLeave={() => hilight(-1)}
                        onFocus={() => hilight(i)}
                        onBlur={() => hilight(-1)}
                      >
                        <td>{i + 1}</td>
                        <td>{p.series ?? currentSeries}</td>
                        <td>{fmt(X?.(p.x)) || '—'}</td>
                        <td>{fmt(Y?.(p.y)) || '—'}</td>
                        <td>
                          <div className="plot-buttons">
                            <Button
                              size="xs"
                              variant="ghost"
                              disabled={dropped || (moving >= 0 && !active) || !ready}
                              onClick={() => {
                                revise()
                                correct(active ? -1 : i)
                                move({ x: p.x, y: p.y })
                              }}
                            >
                              {active ? x('取消', 'Cancel') : x('移点', 'Move')}
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              disabled={moving >= 0}
                              onClick={() => {
                                revise()
                                hilight(-1)
                                if (preview) exclude(dropped ? excluded.filter((v) => v !== i) : [...excluded, i])
                                else set(points.filter((_, j) => j !== 4 + i))
                              }}
                            >
                              {preview ? (dropped ? x('恢复', 'Restore') : x('排除', 'Exclude')) : x('删除', 'Remove')}
                            </Button>
                          </div>
                          {p.original && <small>{x('已移点', 'Moved')}</small>}
                          {!!p.flags?.length && <small className="plot-check">{flags(p)}</small>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      <label className="study-check">
        <input type="checkbox" checked={verified} disabled={!valid} onChange={(e) => check(e.target.checked)} />
        {x('已核对坐标轴、单位与估读点', 'I checked the axes, units and points')} · {entries.length}
      </label>
      <div className="study-actions">
        <Button size="sm" variant="secondary" disabled={!valid || !verified} onClick={download}>
          {x('导出取点 CSV', 'Export points CSV')}
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={!valid || !verified}
          onClick={() => {
            const txt = [
              title + ' · ' + goLabel(clip.page),
              [...heads, x('系列', 'Series'), x('方法', 'Method'), x('提醒', 'Flags')].join('\t'),
              ...csvRows.map((r, i) => {
                const p = entries[i]!.p
                return [
                  ...r.slice(1, 3),
                  p.series,
                  p.trace?.mode ?? 'manual',
                  flags(p) + (p.original ? ' ' + x('已移点', 'Moved') : ''),
                ].join('\t')
              }),
              calibration,
            ].join('\n')
            save(txt)
          }}
        >
          {x('将估读值写入批注', 'Add estimates to note')}
        </Button>
      </div>
    </Modal>
  )
}
