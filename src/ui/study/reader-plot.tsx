import { useState } from 'react'
import { Button } from '../primitives.js'
import { x, goLabel, Modal } from './common.js'
import { safeCsv } from './synthesis-export.js'
import { downloadText } from './storage.js'
import type { StudyClip, StudyPaper } from './types.js'

type Point = { x: number; y: number }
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
  const axis = (idx: number, k: keyof Point) =>
    points[2 * idx + 1] &&
    plotAxis(points[2 * idx]![k], points[2 * idx + 1]![k], values[2 * idx]!, values[2 * idx + 1]!, scales[idx]!)
  const X = axis(0, 'x'),
    Y = axis(1, 'y')
  const enough = points.length >= 4
  const ready = !!X && !!Y
  const entries = points.slice(4).map((p) => ({ p, x: X?.(p.x), y: Y?.(p.y) }))
  const outside = entries.some((p) => p.x === undefined || p.y === undefined)
  const valid = ready && entries.length > 0 && !outside
  const revise = () => {
    check(false)
    report('')
  }
  const add = (p: Point) => {
    if (enough && !ready) return
    if (points.length >= 204) {
      report(x('单次最多 200 个数据点。', 'Up to 200 points per crop.'))
      return
    }
    if (ready && (X(p.x) === undefined || Y(p.y) === undefined)) {
      report(x('超出校准范围，请选取两轴刻度范围内的数据点。', 'Select a point between the calibrated ticks.'))
      return
    }
    revise()
    set([...points, p])
  }
  const step = !enough
    ? x('点击刻度 ', 'Click tick ') + ticks[points.length]
    : ready
      ? x('点击曲线取点', 'Select data points')
      : x('请核对刻度值和轴间距', 'Check axis values and spacing')
  const csvRows = entries.map(({ x: a, y: b, p }, i) => [
    String(i + 1),
    a === undefined ? '' : digits(a),
    b === undefined ? '' : digits(b),
    digits(p.x),
    digits(p.y),
  ])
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
    ]
    const data = csvRows.map((r) => [...r, ...heads, caption, String(clip.page), paper.title, paper.doi, calibration])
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
          '适用于水平和垂直坐标轴。按 X₁、X₂、Y₁、Y₂ 顺序点击四个刻度并填写数值。取点是近似估计，请保留误差来源。',
          'For axis-aligned plots. Click four tick marks in order and enter their values. Digitized points are estimates.',
        )}
      </p>
      <div className="study-plot">
        <div>
          <div className="study-reader-action-row">
            <strong aria-live="polite">{step}</strong>
            <Button
              size="xs"
              variant="ghost"
              disabled={!points.length}
              onClick={() => {
                revise()
                set(points.slice(0, -1))
              }}
            >
              {x('撤销上一点', 'Undo last point')}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={!points.length}
              onClick={() => {
                revise()
                set([])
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
            <img src={clip.image} alt={caption || title} draggable={false} />
            <span className="study-plot-cursor" style={{ left: cursor.x * 100 + '%', top: cursor.y * 100 + '%' }} />
            {points.map((p, i) => (
              <span key={i} className="study-plot-dot" style={{ left: p.x * 100 + '%', top: p.y * 100 + '%' }}>
                <b>{i < 4 ? ticks[i] : i - 3}</b>
              </span>
            ))}
          </button>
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
          {!!entries.length && (
            <div className="study-plot-rows">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    {heads.map((h, i) => (
                      <th key={i}>{h}</th>
                    ))}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {csvRows.map(([n, a, b], i) => (
                    <tr key={n}>
                      <td>{n}</td>
                      <td>{a || '—'}</td>
                      <td>{b || '—'}</td>
                      <td>
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => {
                            revise()
                            set(points.filter((_, j) => j !== 4 + i))
                          }}
                        >
                          {x('删除', 'Remove')}
                        </Button>
                      </td>
                    </tr>
                  ))}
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
              heads.join('\t'),
              ...csvRows.map((r) => r.slice(1, 3).join('\t')),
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
