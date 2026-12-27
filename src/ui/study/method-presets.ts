import type { DraftLanguage, DraftMode, MethodPair } from './method-model.js'

export type AdvancedMode = 'mixed' | 'meta' | 'spatial' | 'sem'
export type MethodSettings = { precision: 'se' | 'variance'; neighbors: number }
export const defaultSettings: MethodSettings = { precision: 'se', neighbors: 4 }

export const advancedModes: AdvancedMode[] = ['mixed', 'meta', 'spatial', 'sem']
export function isAdvanced(mode: DraftMode): mode is AdvancedMode {
  return advancedModes.some((m) => m === mode)
}

type Localize = (zh: string, en: string) => string

export function presetName(mode: AdvancedMode, x: Localize) {
  switch (mode) {
    case 'mixed':
      return x('线性混合效应模型', 'Linear mixed effects')
    case 'meta':
      return x('随机效应 Meta 分析', 'Random-effects meta-analysis')
    case 'spatial':
      return x('空间自相关 · 全局 Moran’s I', 'Spatial autocorrelation · global Moran’s I')
    case 'sem':
      return x('结构方程 · 中介路径', 'SEM · mediation paths')
  }
}

export function preset(mode: AdvancedMode, settings: MethodSettings, x: Localize) {
  const name = presetName(mode, x)
  switch (mode) {
    case 'mixed':
      return {
        name,
        roles: [x('响应变量 Y', 'Response Y'), x('数值解释变量 X', 'Numeric predictor X'), x('分组编号', 'Group ID')],
        equation: 'Y ~ X + (1 | group)　·　REML',
        check: x(
          '连续响应、组间独立，至少 3 个有重复观测的组。只设随机截距，组内残差假定独立同方差。',
          'Continuous response and independent groups. At least 3 groups with repeated observations. Random intercept only, with independent equal-variance residuals.',
        ),
      }
    case 'meta':
      return {
        name,
        roles: [
          x('效应量 yi', 'Effect yi'),
          settings.precision === 'se' ? x('标准误 SE', 'Standard error SE') : x('抽样方差 vi', 'Sampling variance vi'),
          x('独立研究编号', 'Independent study ID'),
        ],
        equation: 'DerSimonian–Laird　·　' + (settings.precision === 'se' ? 'vi = SE²' : 'vi') + '　·　95% CI',
        check: x(
          '同一效应尺度和方向，每项独立研究一行。输入标准误或抽样方差，勿填标准差。拒绝重复编号或缺失值。小样本需复核正态近似区间。',
          'Same effect scale and direction. One row per independent study. Supply SE or sampling variance, never SD. Missing values and duplicate IDs are rejected. Review normal-approximation intervals with few studies.',
        ),
      }
    case 'spatial':
      return {
        name,
        roles: [x('观测值 Z', 'Value Z'), x('投影横坐标 X', 'Projected X'), x('投影纵坐标 Y', 'Projected Y')],
        equation:
          x('行标准化近邻权重', 'Row-standardized kNN') +
          '　·　k = ' +
          settings.neighbors +
          '　·　' +
          x('999 次置换', '999 permutations'),
        check: x(
          '两个坐标须为同一投影和长度单位。排除经纬度和重复点。并列邻居全部保留，按随机期望做双侧置换检验。完整点位上限 3,000。',
          'Use projected coordinates in the same linear units. No lon/lat or duplicate points. Ties are included. Two-sided permutations around the randomization expectation. Up to 3,000 complete points.',
        ),
      }
    case 'sem':
      return {
        name,
        roles: [x('结果 Y', 'Outcome Y'), x('解释变量 X', 'Predictor X'), x('中介变量 M', 'Mediator M')],
        equation: 'M ~ aX　·　Y ~ c′X + bM　·　' + x('间接效应', 'Indirect effect') + ' a × b',
        check: x(
          '仅连续观测变量、独立样本、线性路径。输出未标准化的直接、间接和总效应。模型恰好识别，不能依据拟合优度推断因果关系。',
          'Continuous observed variables, independent observations and linear paths. Reports unstandardized direct, indirect and total effects. This just-identified model cannot establish causality from model fit.',
        ),
      }
  }
}

export function presetPackages(mode: AdvancedMode, lang: DraftLanguage): string[] {
  if (lang === 'Python') return mode === 'mixed' ? ['numpy', 'statsmodels'] : ['numpy']
  switch (mode) {
    case 'mixed':
      return ['nlme']
    case 'sem':
      return ['lavaan']
    case 'spatial':
      return ['withr']
    case 'meta':
      return []
  }
}

export function geographicCoordinates(pairs: MethodPair[]) {
  const angular = /(?:^|[^a-z])(?:lon|long|lat|longitude|latitude|deg(?:ree)?s?|radians?)(?:[^a-z]|$)|°|经度|纬度|经纬/i
  return pairs.slice(1).some((p) => angular.test(p.column) || angular.test(p.variable))
}
