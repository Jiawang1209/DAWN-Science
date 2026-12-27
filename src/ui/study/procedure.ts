import { searchStudyStructure, type StudyHit } from './structure.js'
import type { StudyPaper } from './types.js'

// Text cues are only a reading aid. A user explicitly chooses an adaptation
// before the separate dataset editor sees anything. No code is read from a PDF.
export const procedureKinds = [
  'algorithm',
  'parameter',
  'design',
  'sampling',
  'variable',
  'prepare',
  'test',
  'validation',
  'software',
  'formula',
  'figure',
] as const
export type ProcedureKind = (typeof procedureKinds)[number]
export type ProcedureAlgorithm =
  | 'audit'
  | 'linear'
  | 'group'
  | 'mixed'
  | 'forest'
  | 'correlation'
  | 'anova'
  | 'diversity'
  | 'meta'
  | 'sem'
  | 'spatial'
export interface ProcedureEvidence extends StudyHit {
  id: string
  kind: ProcedureKind
  kinds: ProcedureKind[]
  algorithms: ProcedureAlgorithm[]
  variables: string[]
  parameters: string[]
  samplingUnits: string[]
  score: number
  formulaGroup?: string
}
export interface ProcedureSelection {
  paperId: string
  page: number
  text: string
  algorithm: ProcedureAlgorithm
  evidence: ProcedureEvidence[]
  variables: string[]
  parameters: string[]
  samplingUnits: string[]
  checks: string[]
}
export type Procedure = {
  evidence: ProcedureEvidence[]
  algorithms: ProcedureAlgorithm[]
  limited: boolean
}
export const maxProcedureChars = 4200
export const maxProcedureQuotes = 8
export const procedureText = (s: string) =>
  s
    .replace(/(?<=\p{Ll})-\n(?=\p{Ll})/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
const normalized = (text: string) =>
  procedureText(text)
    .normalize('NFKC')
    .replace(/[‐‑–—−]/g, '-')
const distinct = (items: string[]) => [...new Set(items)]
function find(text: string, pattern: RegExp) {
  return distinct(Array.from(text.matchAll(pattern), (m) => m[0].trim()))
}
const algorithms: [ProcedureAlgorithm, RegExp][] = [
  [
    'forest',
    /\brandom\s*forests?\b|\bRF (?:model|algorithm|regress\w*|classifier)|\b(?:ntree|mtry|IncMSE)\b|随机森林/i,
  ],
  [
    'mixed',
    /\b(?:linear |generalized linear )?mixed[- ](?:effects? |linear )?model|\b(?:LMMs?|GLMMs?|lmer|glmer|lme)\b|混合(?:效应|线性)?模型|线性混合效应/i,
  ],
  [
    'correlation',
    /\b(?:Pearson|Spearman|Kendall)(?:'s|’s)?\b.{0,32}(?:correlat|rank|\br\b|test|coefficien)|\bcorrelation (?:analys[ie]s|coefficients?|test)|相关(?:分析|性分析|系数|检验)/i,
  ],
  [
    'diversity',
    /\bShannon(?:['’]s)?(?:[- ](?:Wiener|Weaver))?(?:[- ](?:index|diversity|entropy)|\s*[(（]|\s*多样性)|香农(?:指数|多样性)/i,
  ],
  ['anova', /\bANOVAs?\b|\banalys[ie]s of variance\b|方差分析/i],
  ['sem', /\b(?:structural equation model\w*|piecewise[- ]?SEMs?|lavaan|psem)\b|结构方程/i],
  [
    'meta',
    /\bmeta[- ]?analys(?:[ie]s|tic)\b|\bmeta[- ]?regression\b|\b(?:weighted )?(?:log )?response ratio\b|荟萃分析|整合分析|元分析|Meta[- ]?分析/i,
  ],
  ['spatial', /\bMoran['’]?s? I\b|全局莫兰/i],
  [
    'linear',
    /\b(?:multiple |simple |ordinary |stepwise )?linear (?:least.squares )?regression|\bordinary least squares\b|\blm\s*\(|线性回归|最小二乘回归/i,
  ],
  [
    'group',
    /\b(?:student['’]?s |welch['’]?s |two[- ]sample )?t[- ]tests?\b|\b(?:Wilcoxon|Mann-Whitney)\b|组间比较|(?:^|[^a-z])[tT]\s*检验/i,
  ],
]
const otherAlgorithm =
  /\b(?:SVR|SVM|XGBoost|GLM|GAM|MANOVA|PERMANOVA|logistic regression|non[- ]?linear (?:regression|model)|support vector (?:machine|regression)|boosted regression|principal component analysis|generalized (?:additive|linear) model|PCA|NMDS|Bayesian model)\b|广义线性|非线性回归|主成分分析|支持向量机/i
const action =
  /\b(?:we|our study|this study) (?:also |then |first |further |subsequently )?(?:us(?:e|ed)|fit|test|measur|appl|assess|estimat|compar|perform|conduct|calculat|model|analy[sz]|classif|obtain|examin|quantif|develop|construct|select|carri|chose|adopt)|\b(?:was|were|are|is) (?:also |then |first |further |subsequently )?(?:us(?:e|ed)|fit|test|measur|appl|assess|estimat|compar|perform|conduct|calculat|model|analy[sz]|classif|carried out|determin|optimiz|set|built)|\b(?:using|fitting|employing|conducting) (?:an? |the )?|采用|基于|我们|本(?:研究|试验|实验)|拟合|通过|使用|利用|选用|计算|建立|设定|选取/i
const prior =
  /^(?:in (?:a |the )?(?:recent|earlier|previous|prior)|previous(?:ly)?\b|earlier studies|according to\b|[A-Z][\p{L}.'’\-]+ (?:et al\.|(?:and|&) \p{L}+)\s*\(?\d{4}|[\p{L}]{2,30}\s*\(\d{4}\)|.{1,46}(?:等人?|等学者)[（(]?\d{4}|已有研究|前人|既往研究)|\b(?:did not|do not|was not|were not|rather than|not using|not used|not employ|instead of|future (?:work|studies)|previous studies (?:have |had )?used)\b|未(?:使用|采用)|不(?:采用|使用)|而非|以往研究/iu
const aim =
  /\b(?:could be|may be|can be|has been widely|is commonly|is widely|aim(?:s|ed)? to|hypothesi[sz]|e\.g\.,?\s*(?:a |the )?random forest)\b|例如|可采用|广泛(?:应用|使用)|假设/i
const design =
  /\b(?:[a-z]+[- ]block|randomi[sz](?:ed|ation)|paired (?:samples?|design|plots?|sites?)|factorial|split[- ]plot|design|control (?:group|plots?|sites?|treatment)|treatment[s]? (?:were|consisted|and|included)|exclosures?|replicat\w*|random (?:effect|intercept)|repeated[- ]measure\w*|inclusion criteria|inclusion and exclusion|eligib\w* criteria|sampling design)\b|随机区组|随机(?:分组|选择|选取|布设)|试验设计|实验设计|设置.{1,21}处理|对照(?:组|区|样地)|重复测量|重复观测|纳入标准/i
const unitPattern =
  /\b(?:quadrats?|plots?|transects?|sites?|paddocks?|stations?|subplots?|blocks?|transect lines?|experimental units?|sampling units?|sampling points?|individuals?|replicates?|pixels?|cores?|samples?|observations?|studies|experiments?|flocks?|animals?)\b|样方|样带|样地|样点|区组|重复|观测站|实验单元|试验单元|样本|牧区|个体|像元/gi
const sampling =
  /\b(?:sampled|samples? (?:were|of|from|at)|sampling|survey(?:ed|s)?|harvested|randomly selected|collected|measured (?:at|in|from|using)|each (?:plot|site|paddock|treatment|sample)|per (?:plot|site|paddock|treatment)|n\s*=\s*\d+|(?:\d+|two|three|four|five|six|seven|eight|nine|ten|twenty)\s*(?:permanent |different |study |field |experimental |consecutive |independent |replicate |sampling |grassland ){0,3}(?:studies|years|replicates|sites|plots|subplots|observations|quadrats|transects|paddocks|samples|blocks))\b|\d+\s*(?:km|cm|m)2\b|采(?:集|样)|样方|样带|样地|样点|采样频次|样本量|重复数|样本数|收割|取样|观测站|样本来自/i
const preparation =
  /\b(?:log(?:10|2)?[- ]transform|transform\w* (?:using|to|before|prior)|square[- ]root transform|standardiz|standardis|scaled to|centr(?:e|ing)|centered|normali[sz]|gap[- ]fill|missing (?:values|data)|data gaps|outliers?|resampl|feature (?:selection|elimination)|variable selection|backward (?:elimination|selection)|collinear|multicollinearity|variance inflation|screened|excluded|imput|aggregated|averag\w* (?:across|over)|oven[- ]dried|dried at|drying \w+ at)|数据清洗|预处理|标准化|归一化|缺失值|异常值|对数转换|插补|剔除|烘干|共线性|筛选变量|变量筛选|重采样/i
const validation =
  /\b(?:cross[- ]?validat|validat(?:ed|ion|ing)|held[- ]out|test(?:ing)? (?:set|data)|train(?:ing)? (?:sample|set|data)|out[- ]of[- ]bag|goodness of fit|model (?:fit|performance|evaluation)|sensitivity analysis|uncertainty analysis|external validation|RMSE\b|root mean square|MAE\b|AUC\b|R2\b|bootstrap|holdout|residual diagnos)|交叉验证|训练集|测试集|验证集|留一法|袋外误差|拟合优度|灵敏度分析|敏感性分析|评估模型|模型评价|均方根误差/i
const tests =
  /\b(?:significance (?:level|threshold)|significant (?:when|at|if)|statistical significance|two[- ]tailed|normality|homogeneity|Shapiro|Levene|Tukey|Bonferroni|Kruskal|Duncan|chi[- ]square|post[- ]hoc|permutation test|confidence intervals?|standard errors?|F[- ]test|t[- ]tests?|one[- ]way|two[- ]way|AICc?|BIC)\b|显著性水平|多重比较|正态性|方差齐性|显著性检验|置信区间|卡方检验/i
const software =
  /\b(?:SPSS|SAS|MATLAB|Python|RStudio|ArcGIS|QGIS|Amos|Minitab|OriginPro|GraphPad|Stata|Excel|JMP|scikit[- ]learn|statsmodels|lme4|nlme|vegan|metafor|ggplot2|piecewiseSEM|lavaan|package[s]? (?:in |for )?R|R (?:software|statistical|package|version|v?\d+\.\d+)|R\s*\((?:v(?:ersion)?\.?\s*)?\d+\.\d+|(?:using|in|with) R(?=[.,; (]))\b|软件|程序包|R语言|R 包/i
const variables =
  /\b(?:response (?:variable|metric)s?|explanatory variables?|predictors?|dependent variables?|independent variables?|covariates?|fixed factors?|fixed effects?|measured (?:the )?|calculated (?:the )?|derived from|observed values?|defined as|expressed as)\b|因变量|自变量|响应变量|解释变量|预测变量|协变量|固定效应|测定|计算公式|指标为/i
const variablePattern =
  /\b(?:above[- ]?ground (?:plant |community )?biomass|below[- ]?ground (?:plant |community )?biomass|grass(?:land)? biomass|(?:root|shoot|plant|total|microbial|dry|forb|graminoid) biomass|biomass|AGB|BGB|soil (?:organic carbon|water content|moisture|temperature|pH|total nitrogen|respiration)|(?:plant |total plant |forbs )?species (?:richness|diversity|abundance)|(?:species|functional group) composition|plant diversity|vegetation (?:cover|height)|plant (?:height|cover|density)|Shannon(?:-Wiener|-Weaver)? (?:diversity )?index|Simpson index|(?:mean annual |annual |mean |air |daily )?(?:precipitation|temperature)|grazing (?:intensity|treatment|duration)|stocking rate|(?:mean )?(?:annual )?rainfall|(?:relative )?humidity|carbon uptake|wind speed|elevation|altitude|slope|NDVI|EVI|GPP|NPP|NEE|NEP|VPD|MAT|MAP|LAI|SOC|DMI|ADG|dry matter intake|(?:daily )?weight gain|treatments?|(?:study |sampling )?sites?|year)\b|地上生物量|地下生物量|生物量|年均温|气温|降[雨水]量|土壤(?:含水量|水分|有机碳|温度)|海拔|物种(?:丰富度|多样性|多度)|放牧强度|盖度|株高|处理组|对照组|年份/gi
const parameters =
  /\b(?:n_?estimators|n_?trees?|mtry|max_depth|min_samples_(?:leaf|split)|num\.trees|n_?splits|n_?folds|set\.seed|random_state|seed|k|ntree|[αβλ]|alpha|learning_rate|epochs?|n)\b\s*(?:(?:was |is )?(?:set (?:to |from |as |at )?)?|[=:]\s*)(?:\d+(?:\.\d+)?(?:\s*(?:-|to)\s*\d+(?:\.\d+)?)?%?|(?:the )?square root of [^,.;]{3,72})|\b\d+(?:,\d{3})*\s*(?:-|\s)\s*(?:fold cross[- ]?validation|trees|iterations?|permutations?|resamples?|bootstrap (?:samples|replicates))\b|\b(?:p|alpha|α|χ2\/df|ΔAICc?)\s*[<≥≤>]\s*0?\.\d+|\d+\s*(?:折交叉验证|次置换|次迭代|棵树)|显著性水平(?:设为|为)?\s*0?\.\d+/gi
const tuning =
  /\b(?:parameter(?:s|ization)?|ntree|mtry|tuned|hyperparameters?|iterations?|permutations?|thresholds?|coefficient of variation|step[- ]wise|backward selection|IncMSE|maximum likelihood|REML|random (?:effects?|intercepts?|slopes?)|confidence level|information criterion)\b|参数|迭代|交叉验证|随机(?:截距|斜率|效应)|步长|阈值/i
const figure = /^(?:(?:fig(?:ure)?|table)\.?|图|表)\s*[sS]?\d+\b/i
const analysisHeading =
  /methods?|analysis|analys[eiy]s|statisti\w+|data processing|experimental design|model(?:ling|ing)?|方法|统计|模型|试验设计|数据处理/i

function detected(t: string) {
  return algorithms.flatMap(([name, pattern]) => {
    if (!pattern.test(t)) return []
    if (name === 'linear' && /non[- ]?linear|generalized linear|logistic|piecewise regression|非线性|广义线性/i.test(t))
      return []
    if (name === 'anova' && /multivariate|\b(?:PERMANOVA|MANOVA)\b|多元方差/i.test(t)) return []
    if (name === 'sem' && /standard error (?:of (?:the )?mean)?\s*\(sem\)/i.test(t)) return []
    if (name === 'spatial' && /local Moran|局部莫兰/i.test(t)) return []
    return [name]
  })
}

// A broken scalar, comparison, p-value, caption, or fragment at a page
// boundary is not a usable equation. Preserve uncertain layout in the reader.
function possibleEquation(raw: string) {
  const t = normalized(raw)
  if (t.length > 390 || /[\u0000-\u001f\u2028\uFFFD]|\.\.\./.test(raw)) return false
  const parts = t.split('=')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false
  const [lhs, rhs] = [parts[0].trim(), parts[1].replace(/\s*\(\d+[a-z]?\)$/, '').trim()]
  if (
    !lhs ||
    !rhs ||
    /^[ij]$/i.test(lhs) ||
    /^(?:∑|∏)[a-z]?$/i.test(rhs) ||
    /^(?:[nptfrχ]|p[- ]?value|F\(.+\)|[rχ]2|CI|SE|SD|df)$/i.test(lhs)
  )
    return false
  if (!/[\p{L}∑]/u.test(lhs) || !/[\p{L}∑]/u.test(rhs) || !/[×+*/÷√∑^()-]/u.test(rhs)) return false
  if (/[=×+*/÷^-]$/.test(rhs) || /^\s*[*/÷×]/.test(rhs) || /\(\s*\)/.test(rhs)) return false
  if (/[,;!?？。]|\s[a-z]{4,}\s[a-z]{3,}/i.test(rhs)) return false
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' }
  const stack: string[] = []
  for (const ch of t) {
    if (pairs[ch]) stack.push(pairs[ch]!)
    else if (/[\])}]/.test(ch) && stack.pop() !== ch) return false
  }
  return !stack.length
}

// Formula lines in PDFs may be split into unrelated native glyphs. Retain
// exact source sentences around them, without reconstructing an expression.
const formulaLead =
  /\b(?:calculated|computed|defined|given|estimated|expressed)\s+(?:as follows|(?:using |by )?(?:the )?following (?:formula|equation))\s*[:.]?$|(?:计算|定义|公式|算式)(?:方法|公式)?如下[：:]?$/i
const symbolDefinition =
  /^(?:(?:where(?:in)?|in which)\s+\p{L}[\p{L}\p{N}_]{0,5}\s+(?:is|are|denotes?|represents?|stands? for|means?)\b|(?:式中|其中)[，,:：]?\s*[A-Za-zα-ωΑ-Ω][\p{L}\p{N}_]{0,4}\s*(?:为|表示|指))/iu
function formulaCue(text: string) {
  return formulaLead.test(text) || symbolDefinition.test(text)
}

export function formulaCheck(rows: ProcedureEvidence[], en: boolean) {
  if (!rows.some((row) => formulaLead.test(normalized(row.text)))) return
  return en
    ? 'Check formulas and symbol definitions on the original page. A lead-in does not establish an equation. Do not infer missing symbols.'
    : '请回原页核对公式和符号定义。计算说明不等于完整公式，不要补猜缺失的符号。'
}

function linkFormulaContext(evidence: ProcedureEvidence[], pages: Map<number, string>) {
  const cues = evidence.flatMap((row) => {
    if (row.unit !== 'formula' && !(row.unit === 'sentence' && formulaCue(normalized(row.text)))) return []
    const page = pages.get(row.page)!
    const start = page.indexOf(row.text)
    if (start < 0 || page.indexOf(row.text, start + 1) !== -1) return []
    return [{ row, start, end: start + row.text.length }]
  })
  cues.sort((a, b) => a.row.page - b.row.page || a.start - b.start)
  for (const [i, hit] of cues.entries()) {
    const prev = cues[i - 1]
    if (!prev || prev.row.page !== hit.row.page || prev.row.chapter !== hit.row.chapter) continue
    if (hit.start < prev.end || hit.start - prev.end > 160) continue
    // A few short fragments may be the corrupted formula itself. Do not
    // bridge prose, captions, tables, or a new section on the same page.
    const gap = pages.get(hit.row.page)!.slice(prev.end, hit.start)
    if (/\p{L}{4}|[\p{Script=Han}]{2}|\t|[。！？!?]|(?:^|\s)(?:fig|ref)\./iu.test(gap)) continue
    prev.row.formulaGroup ??= prev.row.id
    hit.row.formulaGroup = prev.row.formulaGroup
  }
}

function identify(hit: StudyHit): Omit<ProcedureEvidence, 'id'> | undefined {
  if (!hit.page || hit.chapter === 'references' || hit.text.length > 1100) return
  const text = normalized(hit.text)
  if (
    !text ||
    /^(?:citation:|doi:|https?:|copyright|editor:|published:|references|keywords|available at|©)|doi\.org\/|creative commons/i.test(
      text,
    )
  )
    return
  const known = hit.chapter === 'methods'
  const sub = hit.chapter === 'other' && analysisHeading.test(hit.heading)
  const categories: ProcedureKind[] = []
  let choices: ProcedureAlgorithm[] = []
  const param: string[] = [],
    vars: string[] = [],
    units: string[] = []
  let score = known ? 9 : sub ? 5 : 0
  if (hit.unit === 'formula') {
    if (!possibleEquation(hit.text) || hit.chapter === 'intro' || hit.chapter === 'discussion') return
    categories.push('formula')
    score += 4
  } else if (hit.unit === 'paragraph') {
    if (!figure.test(text) || text.length < 14 || !/\p{L}{3}|[\p{Script=Han}]{2}/u.test(text)) return
    categories.push('figure')
  } else {
    const context = action.test(text)
    const cue = formulaCue(text)
    if (cue && /[\u0000-\u0008\u000b\u000c\u000e-\u001f\uFFFD]/.test(hit.text)) return
    if (hit.chapter === 'results' || hit.chapter === 'intro' || hit.chapter === 'discussion') return
    if (text.length < 9 || prior.test(text) || aim.test(text) || figure.test(text)) return
    if (!known && !sub && !context && !/^(?:our|本研究|本文|我们)/i.test(text)) return
    if (hit.chapter === 'abstract' && !context) return
    if (!context && !known && !cue && !/\b(?:NTREE|MTRY)\b/i.test(text)) return
    if (
      /^(?:[a-z]+(?:-[a-z]+)?\s+[a-z]{1,4},\s*){2,}|^(?:\d+\.\s*)?[\p{L}-]+,?\s+\p{Lu}\..{0,38}\b(?:19|20)\d{2}\b/u.test(
        text,
      )
    )
      return
    // Results are often in the same chapter when the PDF has weak headings.
    if (
      !context &&
      /\b(?:significantly|was associated|observed that|had (?:a )?significant|showed|greater than|higher than|lower than|increased by|decreased by|results of|results showed)\b|结果表明|显著(?:提高|降低|增加|减少)/i.test(
        text,
      )
    )
      return
    choices = detected(text)
    vars.push(...find(text, variablePattern))
    units.push(...find(text, unitPattern))
    param.push(...find(text, parameters))
    if (choices.length || otherAlgorithm.test(text)) categories.push('algorithm')
    if (param.length || tuning.test(text)) categories.push('parameter')
    if (design.test(text)) categories.push('design')
    if (sampling.test(text)) categories.push('sampling')
    if (preparation.test(text)) categories.push('prepare')
    if (tests.test(text)) categories.push('test')
    if (validation.test(text)) categories.push('validation')
    if (software.test(text)) categories.push('software')
    if (cue || variables.test(text) || (context && vars.length)) categories.push('variable')
    score +=
      Number(context) * 5 +
      Number(param.length > 0) * 3 +
      Number(choices.length > 0) * 4 +
      Number(/\b(?:we|our)\b|本研究|我们/.test(text)) * 2 +
      Number(!!units.length) +
      Number(!!vars.length)
    if (hit.chapter === 'abstract') score -= 4
    if (!/[.!?。！？）)]$/.test(text)) score -= 4
  }
  if (!categories.length) return
  return {
    ...hit,
    kind: categories[0]!,
    kinds: categories,
    algorithms: choices,
    variables: vars,
    parameters: param,
    samplingUnits: units,
    score,
  }
}

export type ProcedurePaper = Pick<StudyPaper, 'id' | 'pages' | 'abstract'>
export function extractProcedure(paper: ProcedurePaper): Procedure {
  const pages = new Map(paper.pages.map((page) => [page.page, page.text]))
  const evidence: ProcedureEvidence[] = []
  const seen = new Set<string>()
  let limited = false
  for (const unit of ['sentence', 'formula', 'paragraph'] as const) {
    const limit = unit === 'sentence' ? 10000 : 1000
    const hits = searchStudyStructure([paper], '', {
      unit,
      limit,
      ...(unit === 'paragraph' ? { accept: (t: string) => figure.test(t) } : {}),
    })
    limited ||= hits.length === limit
    for (const source of hits) {
      let hit = source
      // A standalone figure number may be followed by panel letters and a
      // separate caption block. Include only the adjacent, contiguous text.
      if (unit === 'paragraph' && /^((?:fig(?:ure)?|table)\.?|图|表)\s*[sS]?\d+[.:：]?\s*$/i.test(hit.text)) {
        const page = pages.get(hit.page) ?? ''
        const at = page.indexOf(hit.text)
        if (at < 0 || page.indexOf(hit.text, at + 1) !== -1) continue
        const lead = page.slice(at + hit.text.length, at + hit.text.length + 1000)
        const caption = /^\s*\n(?:\s*[A-Z]\s*\n){0,6}[^\n](?:[^\n]|\n(?!\s*\n)){12,850}(?=\n\s*\n|$)/.exec(lead)
        if (!caption || !/[.。)）]$/.test(caption[0].trim())) continue
        hit = { ...hit, text: hit.text + caption[0] }
      }
      const row = identify(hit)
      if (!row || !pages.get(hit.page)?.includes(hit.text)) continue
      const key = hit.page + '|' + hit.text
      if (seen.has(key)) continue
      seen.add(key)
      evidence.push({ ...row, id: 'P' + hit.page + '-' + (evidence.length + 1) })
    }
  }
  linkFormulaContext(evidence, pages)
  evidence.sort((a, b) => b.score - a.score || a.page - b.page)
  const methods = new Set(evidence.flatMap((e) => e.algorithms))
  return { evidence, algorithms: [...methods], limited }
}

/** Neighbouring excerpts are useful context but cannot set parameters for a different model. */
export function parameterSource(selection: ProcedureSelection | undefined) {
  if (!selection) return ''
  return selection.evidence
    .filter(
      (h) =>
        h.algorithms.length === 1 &&
        h.algorithms[0] === selection.algorithm &&
        !otherAlgorithm.test(procedureText(h.text)),
    )
    .map((h) => h.text)
    .join('\n')
}

export function procedureBundle(rows: ProcedureEvidence[], en: boolean) {
  return rows.map((h) => (en ? '[p. ' + h.page + '] ' : '[第 ' + h.page + ' 页] ') + h.text).join('\n\n')
}
/** Keep the suggested bundle small. Prefer evidence about the one selected
 * analysis. A sentence naming another algorithm must not supply its settings. */
export function suggestProcedure(report: Procedure, algorithm: ProcedureAlgorithm) {
  const eligible = report.evidence.filter(
    (h) =>
      algorithm === 'audit' ||
      h.algorithms.includes(algorithm) ||
      (!h.algorithms.length && !otherAlgorithm.test(procedureText(h.text))),
  )
  const anchor = eligible.find((h) => h.algorithms.includes(algorithm)) ?? eligible[0]
  if (!anchor) return []
  const result = [anchor]
  for (const k of ['parameter', 'validation', 'sampling', 'variable', 'design', 'prepare', 'software'] as const) {
    if (
      result.some((e) => e.kinds.includes(k) && (k !== 'validation' || /validation|cross[- ]?valid|验证/i.test(e.text)))
    )
      continue
    const sameContext = (h: ProcedureEvidence) =>
      !result.includes(h) && h.kinds.includes(k) && h.heading === anchor.heading && h.page === anchor.page
    const relevant =
      (k === 'validation'
        ? eligible.find(
            (h) =>
              sameContext(h) &&
              /cross[- ]?validation|hold[- ]?out|external validation|交叉验证|测试集|验证集/i.test(
                procedureText(h.text),
              ),
          )
        : undefined) ??
      eligible.find((h) => !result.includes(h) && h.kinds.includes(k) && h.algorithms.includes(algorithm)) ??
      eligible.find(sameContext)
    if (!relevant || result.includes(relevant)) continue
    if (procedureBundle([...result, relevant], false).length > 2400) continue
    result.push(relevant)
    if (result.length >= 4) break
  }
  // Fill only unused suggestion slots. Context remains visible, removable
  // evidence, and never supplies a different algorithm's parameter defaults.
  if (anchor.formulaGroup && result.length < 4) {
    const adjacent = eligible.filter((h) => h.formulaGroup === anchor.formulaGroup && !result.includes(h))
    adjacent.sort((a, b) => Number(symbolDefinition.test(normalized(b.text))) - Number(symbolDefinition.test(normalized(a.text))))
    for (const row of adjacent) {
      if (procedureBundle([...result, row], false).length > 2400) continue
      result.push(row)
      if (result.length >= 4) break
    }
  }
  return result
}

type Pair = [string, string]
const cautions: Record<ProcedureAlgorithm, Pair> = {
  audit: [
    '先核对统计问题、变量定义与数据层级。尚未选择计算方法。',
    'Check the research question, variables and data level before selecting a model.',
  ],
  forest: [
    '核对响应是否连续、树数与特征数的取值依据，以及验证的分组或年份。',
    'Check for a continuous response, tree and feature settings, and validation groups or years.',
  ],
  group: [
    '确认组别是否独立或配对，明确样本量与误差类型。组别汇总不能替代检验。',
    'Check independent or paired groups, sample sizes and error type. Summaries alone cannot establish significance.',
  ],
  linear: [
    '核对响应与解释变量、单位、线性关系、独立性和残差。',
    'Check response, predictors, units, linearity, independence and residuals.',
  ],
  mixed: [
    '核对随机效应层级和重复观测。线性随机截距仅适用于相应的连续响应设计。',
    'Check random levels and repeated observations. A linear random intercept needs a suitable continuous outcome.',
  ],
  sem: [
    '对照路径图核对因果假设。简化的中介模型未必能重建论文全部路径。',
    'Check hypothesized paths against the diagram. A mediation model may not capture the complete structure.',
  ],
  anova: [
    '核对因素数、交互、独立性和方差假设。多因素或重复测量需另外建模。',
    'Check factors, interactions, independence and variances. Repeated or multifactor designs need a separate model.',
  ],
  correlation: [
    '确认相关系数类型、成对有效观测、空间或时间重复和多重检验。',
    'Check coefficient, complete pairs, repeated sites or times, and multiplicity.',
  ],
  diversity: [
    '检查物种多度或盖度口径、样方面积、对数底及空样方处理。',
    'Check abundance or cover basis, plot area, log base and empty plots.',
  ],
  spatial: [
    '确认坐标投影、邻居规则与空间重复，区分全局和局部指标。',
    'Check projection, neighbors and spatial replicates. Distinguish global and local statistics.',
  ],
  meta: [
    '检查效应量方向、标准误或方差、独立研究与共享对照。',
    'Check effect direction, standard errors or variances, independent studies and shared controls.',
  ],
}
export function procedureChecks(rows: ProcedureEvidence[], algorithm: ProcedureAlgorithm, en = false) {
  const t = normalized(rows.map((h) => h.text).join(' '))
  const checks = [cautions[algorithm][en ? 1 : 0]]
  const note = (zh: string, english: string) => checks.push(en ? english : zh)
  const verify = formulaCheck(rows, en)
  if (verify) checks.push(verify)
  if (!rows.some((h) => h.samplingUnits.length))
    note(
      '选句未指出采样单位。核对独立样本量。',
      'No sampling unit detected in the selection. Check independent sample size.',
    )
  if (!rows.some((h) => h.parameters.length))
    note(
      '选句未检出参数或阈值。请查方法及补充材料。',
      'No parameter or threshold detected here. Check methods and supplement.',
    )
  if (!rows.some((h) => h.kinds.includes('validation')) && ['forest', 'linear', 'mixed', 'sem'].includes(algorithm))
    note('选句未检出验证步骤。请核对原文。', 'No validation step detected in the selection.')
  if (
    /\brepeated[- ]measure|repeatedly|multiple years|consecutive years|same (?:plot|site)|random (?:effects?|intercept)|\bblocks?\b|重复(?:测量|观测)|区组|同一(?:样地|站点)|连续多年/i.test(
      t,
    )
  )
    note(
      '有分组或重复观测线索，先确认独立性与分组方式。',
      'Possible grouped or repeated observations. Review independence and grouping.',
    )
  if (algorithm === 'mixed' && /GLMM|generalized linear|广义线性/i.test(t))
    note(
      '检出广义混合模型。请核对分布和连接函数，不能直接套用线性模型。',
      'Generalized mixed model detected. Verify distribution and link before adapting.',
    )
  if (algorithm === 'anova' && /(?:two|three)[- ]way|factorial|双因|两因|多因/i.test(t))
    note(
      '原句有多因素设计。单因素分析会遗漏主效应或交互作用。',
      'The excerpt indicates multiple factors. A one-way model omits effects or interactions.',
    )
  if (algorithm === 'forest' && /\b(?:ntree|n_estimators)\b.{0,32}\d+\s*(?:-|to)\s*\d+/i.test(t))
    note(
      '树数是搜索区间。需检查最终取值，不能当成单个最优参数。',
      'Tree count is a tuning range. Verify the final value.',
    )
  if (algorithm === 'forest' && /incmse|permutation importance/i.test(t))
    note(
      '原句有置换重要性线索，请区分置换误差与节点纯度指标。',
      'Check permutation and impurity-based importance separately.',
    )
  if (algorithm === 'forest' && !/ntree|n_estimators|num\.trees|\d+ trees|树数|棵树/i.test(t))
    note('选句未给出树数，需另行设定并记录。', 'The number of trees was not detected. Choose and record a value.')
  if (algorithm === 'forest' && /classif|分类/i.test(t))
    note('原句有分类线索。请勿直接套用回归模型。', 'Check for a classification task before using regression.')
  if (algorithm === 'diversity' && /simpson|evenness|辛普森|均匀度/i.test(t))
    note('另有其他多样性指标，Shannon 只对应其中一项。', 'Shannon covers only one of the diversity indices mentioned.')
  if (rows.some((h) => h.origin === 'ocr' || h.unit === 'formula'))
    note(
      '含 OCR 或公式。请对照原页核对字符、括号与单位。',
      'Verify OCR or formula glyphs, parentheses and units on the page.',
    )
  if (rows.some((h) => h.algorithms.length && !h.algorithms.includes(algorithm)) && algorithm !== 'audit')
    note(
      '选句涉及其他算法，参数和检验可能属于不同分析。',
      'Other algorithms appear in the selection. Check which analysis each parameter belongs to.',
    )
  return checks
}

export function makeProcedureSelection(
  rows: ProcedureEvidence[],
  algorithm: ProcedureAlgorithm,
  en = false,
): ProcedureSelection | undefined {
  const first = rows[0]
  if (
    !first ||
    rows.length > maxProcedureQuotes ||
    rows.some((h) => h.paperId !== first.paperId) ||
    new Set(rows.map((h) => h.id)).size !== rows.length
  )
    return
  if (algorithm !== 'audit' && !rows.some((h) => h.algorithms.includes(algorithm))) return
  const text = procedureBundle(rows, en)
  if (text.length > maxProcedureChars) return
  return {
    paperId: first.paperId,
    page: first.page,
    text,
    algorithm,
    evidence: rows,
    variables: distinct(rows.flatMap((h) => h.variables)),
    parameters: distinct(rows.flatMap((h) => h.parameters)),
    samplingUnits: distinct(rows.flatMap((h) => h.samplingUnits)),
    checks: procedureChecks(rows, algorithm, en),
  }
}
