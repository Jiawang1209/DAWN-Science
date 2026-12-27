import { useEffect, useState } from 'react'
import type { LiteratureReference, StudyDataset } from '../../protocol/literature-window.js'
import { Button } from '../primitives.js'
import { x } from './common.js'
import {
  categoryOrder,
  cropColors,
  errorKinds,
  figureCues,
  figurePairs,
  figureRecipe,
  plotKinds,
  summarize,
  type FigureRecipe,
} from './figure-recipe.js'
import './figure-recipe.css'

const types = {
  scatter: ['散点图', 'Scatter plot'],
  line: ['折线图 · 同一横坐标取均值', 'Line · mean per x'],
  mean: ['均值点与误差线', 'Mean with error bars'],
  bar: ['均值柱形图', 'Mean bars'],
  box: ['箱线图', 'Box plot'],
  histogram: ['直方图 · 20 个区间', 'Histogram · 20 bins'],
} as const
const errors = {
  none: ['不画误差线', 'No error bars'],
  sd: ['样本标准差 SD', 'Sample SD'],
  se: ['均值标准误 SE', 'Standard error'],
  ci95: ['均值 95% t 置信区间', '95% t interval for the mean'],
} as const
const label = (t: readonly [string, string]) => x(t[0], t[1])
function useSwatches(src?: string) {
  const [colors, set] = useState<string[]>()
  useEffect(() => {
    set(undefined)
    if (!src?.startsWith('data:image/png;base64,') || src.length > 6000000) return
    const img = new Image()
    let active = true
    img.onerror = () => {
      if (active) set([])
    }
    img.onload = () => {
      if (!active) return
      try {
        const ratio = Math.min(1, 440 / Math.max(img.naturalWidth, img.naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio))
        canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio))
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          set([])
          return
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        set(cropColors(ctx.getImageData(0, 0, canvas.width, canvas.height)))
      } catch {
        set([])
      }
    }
    img.src = src
    return () => {
      active = false
      img.onload = img.onerror = null
    }
  }, [src])
  return colors
}

export function FigureRecipeForm({
  source,
  data,
  value: v,
  onChange,
}: {
  source: LiteratureReference
  data?: StudyDataset | undefined
  value: FigureRecipe
  onChange: (v: FigureRecipe) => void
}) {
  const cues = figureCues(source.text)
  const swatches = useSwatches(source.image)
  const update = (p: Partial<FigureRecipe>) => onChange({ ...v, ...p })
  const summary = summarize(v)
  const category = summary || v.kind === 'box'
  const keys = figurePairs(v)
    .map((p) => p.column)
    .filter(Boolean)
  const axis = (key: 'x' | 'y' | 'group' | 'facet', name: string, required = false) => (
    <label>
      {name}
      <select
        className="control"
        aria-label={name}
        value={v[key]}
        onChange={(e) => update({ [key]: e.target.value, ...(key === 'x' ? { order: '' } : {}) })}
      >
        <option value="">{required ? x('请选择列', 'Select column') : x('不使用', 'None')}</option>
        {data?.columns.map((c) => (
          <option key={c.name} value={c.name} disabled={c.name !== v[key] && keys.includes(c.name)}>
            {c.name} · {c.inferred}
          </option>
        ))}
      </select>
    </label>
  )
  const check = (key: 'fit' | 'flip' | 'save' | 'grid', name: string) => (
    <label className="study-check">
      <input type="checkbox" checked={v[key]} onChange={(e) => update({ [key]: e.target.checked })} />
      {name}
    </label>
  )
  const caption = (key: 'xlabel' | 'ylabel' | 'title', name: string, hint: string) => (
    <label>
      {name}
      <input
        className="control"
        maxLength={90}
        value={v[key]}
        placeholder={hint}
        onChange={(e) => update({ [key]: e.target.value })}
      />
    </label>
  )
  return (
    <section className="study-figure-recipe">
      <div className="recipe-cues">
        <strong>{x('参考图形 · 用项目数据重绘', 'Visual reference · plot project data')}</strong>
        <small>
          {cues.cue
            ? x('图注线索', 'Caption cues') +
              ' · ' +
              [...new Set([cues.cue, cues.errorCue, cues.fit, cues.flip].filter(Boolean))].join(' / ')
            : x('图注不足以判断类型，请对照原图选择。', 'Insufficient cues. Choose a design from the source figure.')}
        </small>
        {cues.groups && (
          <small>
            {x(
              '可能有多个子图。可按一列分面，或分别映射各面板的变量。',
              'Possible multiple panels. Facet by a column or remap each panel separately.',
            )}
          </small>
        )}
        {(cues.mixedAxis || cues.fallback) && (
          <small className="caveat">
            {x(
              '可能含双轴、地图或特殊布局，请仅借用适用的图层与配色。',
              'Possible dual axes, map or special layout. Reuse suitable layers or colours only.',
            )}
          </small>
        )}
        {cues.letters && (
          <small>
            {x('原图显著性标记不沿用，请针对当前数据另做检验。', 'Test the new data before annotating significance.')}
          </small>
        )}
      </div>
      <div className="recipe-grid">
        <label>
          {x('图形类型', 'Chart type')}
          <select
            className="control"
            value={v.kind}
            onChange={(e) => {
              const kind = e.target.value as FigureRecipe['kind']
              update({
                kind,
                ...(kind === 'histogram' ? { y: '' } : {}),
                ...(!['box', 'bar', 'mean'].includes(kind) ? { flip: false } : {}),
              })
            }}
          >
            {plotKinds.map((k) => (
              <option value={k} key={k}>
                {label(types[k])}
              </option>
            ))}
          </select>
        </label>
        {summary && (
          <label>
            {x('误差定义', 'Error definition')}
            <select
              className="control"
              value={v.error}
              onChange={(e) => update({ error: e.target.value as FigureRecipe['error'] })}
            >
              {errorKinds.map((k) => (
                <option value={k} key={k}>
                  {label(errors[k])}
                </option>
              ))}
            </select>
          </label>
        )}
        {v.facet && (
          <label>
            {x('分面列数', 'Panels per row')}
            <select className="control" value={v.columns} onChange={(e) => update({ columns: Number(e.target.value) })}>
              {[1, 2, 3, 4].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {data && (
        <div className="recipe-grid">
          {axis('x', x('绘图横轴', 'Plot X'), true)}
          {v.kind !== 'histogram' && axis('y', x('绘图纵轴', 'Plot Y'), true)}
          {axis('group', x('绘图分组', 'Series'))}
          {axis('facet', x('绘图分面', 'Facets'))}
        </div>
      )}
      {data && category && v.x && (
        <label>
          {x('分类顺序', 'Category order')}
          <input
            className="control"
            aria-label={x('分类顺序', 'Category order')}
            maxLength={800}
            placeholder="None,Few,Many"
            value={v.order}
            onChange={(e) => update({ order: e.target.value })}
          />
          {categoryOrder(v) === null ? (
            <small role="alert">{x('分类不能为空或重复，最多 24 类。', 'Up to 24 unique, nonempty levels.')}</small>
          ) : (
            <small>
              {x(
                '按英文逗号分隔全部横轴类别，留空按首次出现排序。横向图从上到下排列。',
                'Enter all X categories separated by commas. Blank keeps first-seen order. Horizontal plots read top to bottom.',
              )}
            </small>
          )}
        </label>
      )}
      {data && (
        <small>
          {x(
            '仅使用选中列的完整行，按首次出现顺序区分组别。最多 8 组、12 个面板。',
            'Uses complete selected rows in first-seen group order. Up to 8 groups, 12 panels.',
          )}
        </small>
      )}
      {summary && (
        <small>
          {x(
            '输入逐条观测，按横轴、分组及分面计算均值。每组不足两条时省略误差线。请核实重复独立性及误差定义。',
            'Use raw observations. Means by X, group and panel. No error bars for n < 2. Check independence and error definition.',
          )}
        </small>
      )}
      {v.kind === 'line' && (
        <small>
          {x(
            '横轴应为数值。相同横坐标取组内均值后按横轴排序连线。',
            'Use numeric X. Average repeated X within groups, sort and join.',
          )}
        </small>
      )}
      {data && keys.some((k) => data.columns.find((c) => c.name === k)?.missing === data.rowsRead) && (
        <small className="caveat">
          {x('有列在预览范围内全部缺失。', 'A mapped column is entirely missing in the preview.')}
        </small>
      )}
      <div className="recipe-checks">
        {v.kind === 'scatter' && check('fit', x('线性拟合', 'Linear fit'))}
        {category && check('flip', x('交换坐标轴', 'Flip axes'))}
        {check('grid', x('浅色网格', 'Light grid'))}
        {check('save', x('另存图片', 'Save PNG'))}
      </div>
      {v.kind === 'scatter' && v.fit && (
        <small>
          {x(
            '按分组和面板做普通最小二乘拟合，输出截距及斜率。至少 3 对观测，X 需有变化。',
            'OLS per group and panel. Prints intercept and slope for ≥3 pairs and varying X.',
          )}
        </small>
      )}
      {v.save && (
        <small>
          {x(
            '运行时以唯一文件名 dawn-figure-*.png 写入当前工作目录，300 dpi。',
            'Running writes a unique dawn-figure-*.png to the working directory at 300 dpi.',
          )}
        </small>
      )}
      {swatches !== undefined &&
        (swatches.length ? (
          <div className="recipe-checks">
            <small>{x('框选图取色', 'Sampled from crop')}</small>
            {swatches.map((c) => (
              <span key={c} className="recipe-dot" title={c} style={{ background: c }} />
            ))}
            <Button
              variant="outline"
              size="xs"
              onClick={() => update({ colors: [...swatches, ...v.colors.slice(swatches.length)] })}
            >
              {x('采用候选色', 'Use sampled colours')}
            </Button>
          </div>
        ) : (
          <small>
            {x('图中彩色像素不足，可在下方设置配色。', 'No distinct colour detected. Adjust series colours below.')}
          </small>
        ))}
      <details>
        <summary>{x('轴标题、配色与字号', 'Labels, colours and scale')}</summary>
        <div className="recipe-grid">
          {caption('title', x('图标题', 'Chart title'), x('可不填', 'Optional'))}
          <label>
            {x('文字与标记比例', 'Text and symbol scale')}
            <select className="control" value={v.scale} onChange={(e) => update({ scale: Number(e.target.value) })}>
              {[0.8, 1, 1.2, 1.4].map((n) => (
                <option key={n} value={n}>
                  {n}×
                </option>
              ))}
            </select>
          </label>
          {caption('xlabel', x('X 轴标题', 'X label'), v.x)}
          {caption('ylabel', x('Y 轴标题', 'Y label'), v.kind === 'histogram' ? 'Count' : v.y)}
        </div>
        <div className="recipe-checks">
          {v.colors.map((c, i) => (
            <input
              key={i}
              type="color"
              title={c}
              aria-label={x('系列颜色 ', 'Series colour ') + (i + 1)}
              value={c}
              onChange={(e) => update({ colors: v.colors.map((x, k) => (i === k ? e.target.value : x)) })}
            />
          ))}
          <Button variant="ghost" size="xs" onClick={() => update({ colors: figureRecipe(source).colors })}>
            {x('重置配色', 'Reset colours')}
          </Button>
        </div>
      </details>
    </section>
  )
}
