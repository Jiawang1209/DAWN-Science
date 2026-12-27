import type { LiteratureReference, StudyDataset } from '../../protocol/literature-window.js'
import { scopedDraft, type DraftLanguage, type MethodPair } from './method-model.js'
import { pythonFigure, rFigure } from './figure-recipe-scripts.js'

export const plotKinds = ['scatter', 'line', 'mean', 'bar', 'box', 'histogram'] as const
export const errorKinds = ['none', 'sd', 'se', 'ci95'] as const
export type FigureRecipe = {
  kind: (typeof plotKinds)[number]
  error: (typeof errorKinds)[number]
  x: string
  y: string
  group: string
  facet: string
  order: string
  fit: boolean
  flip: boolean
  save: boolean
  grid: boolean
  columns: number
  scale: number
  colors: string[]
  xlabel: string
  ylabel: string
  title: string
}
const palette = ['#137F75', '#C65D31', '#466CB0', '#916094', '#8B7A24', '#466B3A', '#B93F69', '#5D6168']

// These cues are selectors for an editable design, not measurements. Do not
// infer SE from a bare "error bars", OLS from "correlation" or significance
// annotations from an original figure's asterisks.
export function figureCues(text: string) {
  const s = text.slice(0, 16000).normalize('NFKC').replace(/\s+/g, ' ')
  const find = (re: RegExp) => s.match(re)?.[0] || ''
  const se = find(/\bstandard errors?(?: of (?:the )?mean)?\b|\b[sS]\.?\s?[eE]\.?(?:[mM]\.?)?(?![a-z])|标准误(?:差)?/i)
  const sd = find(/\bstandard deviations?\b|\bs\.?\s?d\.?(?![a-z])|标准差/i)
  const ci = find(/\b95\s*%\s*(?:confidence (?:intervals?|bands?)|C\.?I\.?s?)|95\s*%\s*置信区间/i)
  const defined = [se, sd, ci].filter(Boolean)
  const error: FigureRecipe['error'] = defined.length !== 1 ? 'none' : ci ? 'ci95' : sd ? 'sd' : 'se'
  const fit = find(
    /(?<!non[- ])\b(?:simple )?linear (?:regression|fits?|trends?)\b|\bleast[- ]squares (?:lines?|fits?)|(?<!非)线性(?:回归|拟合|趋势)/i,
  )
  const flip = find(/\bhorizontal (?:bars?|bar (?:plots?|charts?))\b|水平(?:柱|条|误差)|横向(?:柱|条)/i)
  const groups = find(/\([a-z]\s*[-–,]\s*[a-z]\)|\([a-z]\).{1,120}?\([b-z]\)|\bpanels?\s+[a-z]\b|分面|子图/i)
  const fallback = find(
    /\b(?:flowcharts?|schematic|maps? of|heat ?maps?|spatial distribution|ordination|structural equation model|conceptual diagram)\b|流程图|空间分布|热图|路径图/i,
  )
  const uncertainty = find(/\berror bars?\b|误差[棒线]|误差条/i)
  const mixedAxis = find(/\b(?:dual|right|secondary) (?:y[- ]?)?ax[ei]s\b|双[纵坐]标?轴|右[侧纵]轴/i)
  const letters = find(/\bdifferent letters\b|\basterisks?\b|显著性|不同字母/i)
  const matches: [FigureRecipe['kind'], string][] = [
    ['box', find(/\bbox(?:[- ]and[- ]whisker)?[- ]?(?:plots?|charts?)\b|箱[线须形]图/i)],
    ['histogram', find(/\bhistograms?\b|直方图/i)],
    ['bar', find(/\bbar[- ]?(?:plots?|charts?|graphs?)\b|柱[状形]图|条形图/i)],
    ['scatter', find(/\bscatter(?:[- ]?plots?| diagrams?)\b|散点图/i)],
    [
      'line',
      find(
        /\b(?:time series|line (?:graphs?|plots?|charts?)|seasonal (?:dynamics|variation)|diurnal changes|temporal (?:dynamics|variation)|over time)\b|折线图|时间序列|季节动态|逐年变化/i,
      ),
    ],
    ['mean', defined[0] || uncertainty],
    ['scatter', fit || find(/\b(?:relationships?|correlations?) between\b|相关关系|相关性/i)],
  ]
  const hit = matches.find(([, v]) => v)
  const kind = hit?.[0] ?? 'scatter'
  return {
    kind,
    error,
    fit,
    flip,
    groups,
    fallback,
    mixedAxis,
    letters,
    uncertainty,
    errorCue: defined.join(' / '),
    cue: hit?.[1] || '',
  }
}
export function figureRecipe(source: LiteratureReference): FigureRecipe {
  const cues = figureCues(source.text)
  return {
    kind: cues.kind,
    error: cues.error,
    x: '',
    y: '',
    group: '',
    facet: '',
    order: '',
    fit: !!cues.fit && cues.kind === 'scatter',
    flip: !!cues.flip && ['bar', 'box', 'mean'].includes(cues.kind),
    save: false,
    grid: true,
    columns: 2,
    scale: 1,
    colors: [...palette],
    xlabel: '',
    ylabel: '',
    title: '',
  }
}

// Small, bounded local crop only. Group near colours while ignoring paper,
// grayscale text, transparent pixels and anti-aliased fringes.
export function cropColors(img: Pick<ImageData, 'data' | 'width' | 'height'>) {
  const bins = new Map<number, number[]>()
  const stride = Math.max(1, Math.ceil((img.width * img.height) / 180000))
  for (let i = 0; i < img.data.length; i += 4 * stride) {
    const r = img.data[i]!,
      g = img.data[i + 1]!,
      b = img.data[i + 2]!
    if (img.data[i + 3]! < 200 || Math.max(r, g, b) - Math.min(r, g, b) < 34 || Math.min(r, g, b) > 210) continue
    const k = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4)
    const prev = bins.get(k) ?? [0, 0, 0, 0]
    bins.set(k, [prev[0]! + 1, prev[1]! + r, prev[2]! + g, prev[3]! + b])
  }
  const found: number[][] = []
  for (const values of [...bins.values()].sort((a, b) => b[0]! - a[0]!)) {
    if (values[0]! < 3 || found.length === 6) break
    const rgb = values.slice(1).map((n) => Math.round(n / values[0]!))
    if (!found.some((c) => c.reduce((s, v, i) => s + (v - rgb[i]!) ** 2, 0) < 72 ** 2)) found.push(rgb)
  }
  return found.map((rgb) => '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join(''))
}

export function figurePairs(v: FigureRecipe): MethodPair[] {
  return [
    { variable: 'X', column: v.x },
    ...(v.kind === 'histogram' ? [] : [{ variable: 'Y', column: v.y }]),
    ...(v.group ? [{ variable: 'Group', column: v.group }] : []),
    ...(v.facet ? [{ variable: 'Panel', column: v.facet }] : []),
  ]
}
export const summarize = (r: FigureRecipe) => r.kind === 'bar' || r.kind === 'mean'
export const figurePackages = (language: DraftLanguage) =>
  language === 'R' ? ['ggplot2'] : ['numpy', 'matplotlib', 'scipy']
export function categoryOrder(v: FigureRecipe) {
  if (!(summarize(v) || v.kind === 'box') || !v.order?.trim()) return []
  const values = v.order.split(',').map((s) => s.trim())
  if (values.length > 24 || values.some((s) => !s || s.includes('\0')) || new Set(values).size !== values.length)
    return null
  return values
}
export function figureSummary(v: FigureRecipe) {
  const order = categoryOrder(v)
  return [
    v.kind,
    summarize(v) ? (v.error === 'none' ? 'mean' : 'mean ± ' + v.error) : '',
    v.kind === 'scatter' && v.fit ? 'OLS' : '',
    v.flip && (summarize(v) || v.kind === 'box') ? 'horizontal' : '',
    order?.length ? 'X · ' + order.join(' → ') : '',
    v.group ? 'Group · ' + v.group : '',
    v.facet ? 'Panels · ' + v.facet + ' × ' + v.columns : '',
    v.save ? 'PNG · 300 dpi' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
export function figureScript(
  data: StudyDataset,
  v: FigureRecipe,
  language: DraftLanguage,
  source: LiteratureReference,
  destination: 'project' | 'cli' = 'project',
) {
  const order = categoryOrder(v)
  if (!order) return ''
  const names = figurePairs(v).map((p) => p.column)
  if (
    !plotKinds.includes(v.kind) ||
    !errorKinds.includes(v.error) ||
    !Number.isInteger(v.columns) ||
    v.columns < 1 ||
    v.columns > 4 ||
    !Number.isFinite(v.scale) ||
    v.scale < 0.5 ||
    v.scale > 2 ||
    names.some((n) => !n || !data.columns.some((c) => c.name === n)) ||
    new Set(names).size !== names.length ||
    v.colors.length !== 8 ||
    v.colors.some((c) => !/^#[a-f0-9]{6}$/i.test(c)) ||
    [data.name, ...names, v.title, v.xlabel, v.ylabel].some((s) => s.includes('\0')) ||
    (destination === 'project' &&
      (!data.name ||
        data.name.startsWith('~') ||
        /[\\:\x00-\x1f]/.test(data.name) ||
        data.name.split('/').some((p) => !p || p.startsWith('.'))))
  )
    return ''
  // No caption, title or data value is an executable expression. Keep source
  // attribution inside a literal and retain selected dataset fingerprint.
  const id = source.text.match(/(?:fig(?:ure)?\.?|图)\s*(?:S[. ]?)?\d+[a-z]?/i)?.[0]
  const origin = [source.title.slice(0, 500), 'p. ' + source.page, id]
    .filter(Boolean)
    .join(' · ')
    .replace(/[\x00-\x1f\u2028\u2029]/g, ' ')
  const body = (language === 'Python' ? pythonFigure : rFigure)(data, v, origin, destination === 'project', order)
  const draft = scopedDraft(
    language,
    '# Adapted visual design. All plotted values come from the reviewed dataset.',
    body.split('\n'),
  )
  return draft.length <= 16000 ? draft : ''
}
