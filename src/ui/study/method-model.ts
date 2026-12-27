import { studyMissing, type StudyDataset } from '../../protocol/literature-window.js'
import {
  defaultSettings,
  geographicCoordinates,
  isAdvanced,
  type AdvancedMode,
  type MethodSettings,
} from './method-presets.js'
import {
  ecologyBody,
  ecologyChecks,
  isEcology,
  initialEcology,
  type EcologyMode,
  type EcologySettings,
} from './method-ecology.js'
import { advancedScript } from './method-scripts.js'

export type MethodPair = { variable: string; column: string }
export type DraftMode = 'audit' | 'group' | 'linear' | 'plot' | AdvancedMode | EcologyMode
export type DraftLanguage = 'R' | 'Python'
const key = (name: string) =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_.-]/g, '')
const aliases = [
  ['biomass', '生物量'],
  ['abovegroundbiomass', 'agb', '地上生物量'],
  ['temperature', 'temp', '温度'],
  ['precipitation', 'precip', '降水量'],
  ['treatment', '处理', '处理组'],
  ['site', '样地', '站点'],
  ['species', '物种'],
  ['year', '年份'],
  ['height', '株高', '高度'],
  ['soilmoisture', '土壤含水量'],
]
const names = (name: string) => aliases.find((group) => group.includes(key(name))) ?? [key(name)]
const parse = (name: string) => {
  const match = /^(.*?)\s*[(（\[]([^()（）\[\]]{1,40})[)）\]]\s*$/.exec(name)
  return { name: (match?.[1] ?? name).trim(), unit: match?.[2]?.trim() || '' }
}
// Compare only notation-equivalent units. Case matters (e.g. mm vs Mm).
const unitKey = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/[\s·^]/g, '')
    .replace(/−/g, '-')
    .replace(/\/([a-zA-Z]+)([23])?$/, (_raw: string, base: string, power: string) => base + '-' + (power || '1'))
export function unitStatus(variable: string, column: string) {
  const a = parse(variable).unit,
    b = parse(column).unit
  return !a || !b ? 'unknown' : unitKey(a) === unitKey(b) ? 'match' : 'conflict'
}
export function suggestColumn(variable: string, fields: StudyDataset['columns']) {
  const requested = names(parse(variable).name)
  const found = fields.filter((c) => requested.includes(key(parse(c.name).name)))
  const compatible = found.filter((c) => unitStatus(variable, c.name) === 'match')
  if (compatible.length === 1) return compatible[0]!.name
  return found.length === 1 && unitStatus(variable, found[0]!.name) !== 'conflict' ? found[0]!.name : ''
}

/** Extract literal candidate names from the selected passage; never invent
 * an unmentioned variable based on the schema alone. */
export function suggestPairs(passage: string, fields: StudyDataset['columns']): MethodPair[] {
  const candidates = new Set<string>()
  for (const field of fields) {
    const raw = parse(field.name).name
    for (const variant of new Set([raw, ...names(raw)])) {
      if (variant.length < 2 || variant.length > 80) continue
      const literal = variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const edge = /[\u3400-\u9fff]/.test(variant) ? '' : '\\b'
      const pattern = new RegExp(edge + literal + edge + '(?:\\s*[(（\\[][^()（）\\[\\]\\n]{1,40}[)）\\]])?', 'i')
      const matched = pattern.exec(passage.slice(0, 20_000))?.[0]
      if (matched) {
        candidates.add(matched)
        break
      }
    }
    if (candidates.size >= 12) break
  }
  return [...candidates].map((variable) => ({ variable, column: suggestColumn(variable, fields) }))
}

const literal = (value: string) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')

// The analysis editor shares a persistent kernel with the user's active work.
// Keep file imports and intermediate data local, even if the draft raises.
export function scopedDraft(language: DraftLanguage, hint: string, body: string[]) {
  if (language === 'R') return [hint, 'local({', ...body.map((line) => '  ' + line), '})'].join('\n')
  return [
    hint,
    'if "_dawn_literature_analysis" in globals():',
    '    raise RuntimeError("The temporary function name is already in use")',
    'def _dawn_literature_analysis():',
    ...body.map((line) => '    ' + line),
    'try:',
    '    _dawn_literature_analysis()',
    'finally:',
    '    del _dawn_literature_analysis',
  ].join('\n')
}

/** Reject explicit contradictions only. Unknown units remain visible for review. */
export function methodConflict(mode: DraftMode, pairs: MethodPair[], settings: MethodSettings) {
  const [first, second, third] = pairs
  if (!first || !second || !third) return
  if (mode === 'spatial') {
    if (
      geographicCoordinates(pairs) ||
      unitStatus(second.column, third.column) === 'conflict' ||
      unitStatus(second.variable, third.variable) === 'conflict'
    )
      return 'coordinates'
  }
  if (mode !== 'meta') return
  for (const item of [second.column, second.variable]) {
    const label = parse(item)
      .name.replace(/[_.\s-]+/g, ' ')
      .replace(/\bstd (err|error)\b/gi, 'standard error')
    if (/\b(sd|std|standard deviation|std dev)\b|标准差|标准偏差/i.test(label)) return 'precision'
    if (settings.precision === 'se' && /\b(vi|variance|var)\b|方差/i.test(label)) return 'precision'
    if (settings.precision === 'variance' && /\b(se|sei|standard error)\b|标准误/i.test(label)) return 'precision'
  }
  if (
    settings.precision === 'se' &&
    (unitStatus(first.column, second.column) === 'conflict' ||
      unitStatus(first.variable, second.variable) === 'conflict')
  )
    return 'precision'
}

export function draftScript(
  data: StudyDataset,
  pairs: MethodPair[],
  mode: DraftMode,
  language: DraftLanguage,
  destination: 'cli' | 'project' = 'cli',
  settings: MethodSettings = defaultSettings,
  eco: EcologySettings = initialEcology,
): string {
  const project = destination === 'project'
  if (
    project &&
    (!data.name ||
      data.name.startsWith('~') ||
      /[\\:\x00-\x1f]/.test(data.name) ||
      data.name.split('/').some((part) => !part || part.startsWith('.')))
  )
    return ''
  const hint = project
    ? '# Run in the reviewed project root. The file must still match the recorded hash.'
    : '# Pass the selected local data file as the first argument.'
  const fields = pairs.map((p) => p.column)
  if (
    !fields.length ||
    pairs.some(
      (p) =>
        !p.variable.trim() ||
        !data.columns.some((c) => c.name === p.column) ||
        unitStatus(p.variable, p.column) === 'conflict',
    ) ||
    new Set(fields).size !== fields.length
  )
    return ''
  if (isEcology(mode) && !ecologyChecks(mode, fields.length, eco)) return ''
  if (mode !== 'audit' && mode !== 'custom' && fields.length < 2) return ''
  if (isAdvanced(mode) && (fields.length !== 3 || methodConflict(mode, pairs, settings))) return ''
  if (
    mode === 'spatial' &&
    (!Number.isInteger(settings.neighbors) || settings.neighbors < 1 || settings.neighbors > 12)
  )
    return ''
  if (mode === 'meta' && settings.precision !== 'se' && settings.precision !== 'variance') return ''
  const labelField =
    mode === 'forest' && eco.grouped
      ? fields.at(-1)
      : mode === 'anova' || mode === 'group'
        ? fields[1]
        : mode === 'mixed' || mode === 'meta'
          ? fields[2]
          : undefined
  // Preserve "01" and "1" as separate IDs, including metadata passed to the next analysis.
  const labels =
    mode === 'diversity' && eco.save
      ? data.columns.map((c) => c.name).filter((name) => !fields.includes(name))
      : labelField
        ? [labelField]
        : []
  const pyId = labels.length ? ', dtype={' + labels.map((name) => literal(name) + ': str').join(', ') + '}' : ''
  const rId = labels.length
    ? ', colClasses = stats::setNames(rep("character", ' +
      labels.length +
      '), c(' +
      labels.map(literal).join(', ') +
      '))'
    : ''
  const excelTypes = labels.length
    ? ', col_types = c(' + data.columns.map((c) => (labels.includes(c.name) ? '"text"' : '"guess"')).join(', ') + ')'
    : ''
  const names = fields.map(literal).join(', ')
  const excel = data.delimiter === 'xlsx'
  const na = studyMissing.map(literal).join(', ')
  if (language === 'Python')
    return scopedDraft(language, hint, [
      project ? 'import hashlib' : 'import hashlib, sys',
      'from pathlib import Path',
      'import pandas as pd',
      project ? 'path = Path(' + literal(data.name) + ')' : 'path = Path(sys.argv[1])',
      'if hashlib.sha256(path.read_bytes()).hexdigest() != ' + literal(data.fingerprint) + ':',
      '    raise ValueError("File differs from reviewed version")',
      excel
        ? 'df = pd.read_excel(path, sheet_name=0, engine="openpyxl"' +
          pyId +
          ', keep_default_na=False, na_values=[' +
          na +
          '])'
        : 'df = pd.read_csv(path, sep=' +
          literal(data.delimiter) +
          ', encoding="utf-8-sig"' +
          pyId +
          ', keep_default_na=False, na_values=[' +
          na +
          '])',
      'cols = [' + names + ']',
      'chosen = df.loc[:, cols]',
      'print(chosen.isna().sum())',
      'print(chosen.describe(include="all"))',
      ...(isEcology(mode)
        ? ecologyBody(mode, true, eco)
        : isAdvanced(mode)
          ? advancedScript(mode, true, settings)
          : mode === 'audit'
            ? []
            : [
                'y, x = cols[:2]',
                'pairs = chosen[[y, x]].dropna().copy()',
                'print("Complete pairs:", len(pairs), "/", len(chosen))',
                'pairs[y] = pd.to_numeric(pairs[y], errors="raise")',
                ...(mode === 'group'
                  ? ['print(pairs.groupby(x, observed=True)[y].agg(["count", "mean", "std"]))']
                  : [
                      'pairs[x] = pd.to_numeric(pairs[x], errors="raise")',
                      ...(mode === 'plot'
                        ? ['import matplotlib.pyplot as plt', 'pairs.plot.scatter(x=x, y=y)', 'plt.show()']
                        : [
                            '# Exploratory OLS. Verify sampling independence and residuals before inference.',
                            'import numpy as np',
                            'if len(pairs) < 3 or pairs[x].nunique() < 2: raise ValueError("Insufficient variation")',
                            'design = np.column_stack((np.ones(len(pairs)), pairs[x].to_numpy(dtype=float)))',
                            'coef, _, rank, _ = np.linalg.lstsq(design, pairs[y].to_numpy(dtype=float), rcond=None)',
                            'if rank < 2: raise ValueError("Singular design")',
                            'print("Intercept and slope:", *coef)',
                          ]),
                    ]),
              ]),
    ])
  return scopedDraft(language, hint, [
    project ? 'path <- ' + literal(data.name) : 'path <- commandArgs(trailingOnly = TRUE)[[1]]',
    'stopifnot(digest::digest(file = path, algo = "sha256") == ' + literal(data.fingerprint) + ')',
    excel
      ? 'df <- as.data.frame(readxl::read_excel(path, sheet = 1' +
        excelTypes +
        ', trim_ws = FALSE, .name_repair = "minimal", na = c(' +
        na +
        ')))'
      : 'df <- read.csv(path, sep = ' +
        literal(data.delimiter) +
        ', fileEncoding = "UTF-8-BOM"' +
        rId +
        ', check.names = FALSE, na.strings = c(' +
        na +
        '))',
    'cols <- c(' + names + ')',
    'stopifnot(all(cols %in% names(df)))',
    'chosen <- df[, cols, drop = FALSE]',
    'print(colSums(is.na(chosen)))',
    'print(summary(chosen))',
    ...(isEcology(mode)
      ? ecologyBody(mode, false, eco)
      : isAdvanced(mode)
        ? advancedScript(mode, false, settings)
        : mode === 'audit'
          ? []
          : [
              'pairs <- na.omit(data.frame(y = chosen[[1]], x = chosen[[2]]))',
              'cat("Complete pairs:", nrow(pairs), "/", nrow(chosen), "\\n")',
              'stopifnot(is.numeric(pairs$y), nrow(pairs) > 0)',
              ...(mode === 'group'
                ? ['print(aggregate(y ~ x, pairs, function(v) c(n=length(v), mean=mean(v), sd=sd(v))))']
                : [
                    'stopifnot(is.numeric(pairs$x))',
                    ...(mode === 'plot'
                      ? ['plot(pairs$x, pairs$y, xlab = cols[2], ylab = cols[1])']
                      : [
                          '# Exploratory OLS. Verify sampling independence and residuals before inference.',
                          'stopifnot(nrow(pairs) >= 3, length(unique(pairs$x)) >= 2)',
                          'print(summary(lm(y ~ x, data = pairs)))',
                        ]),
                  ]),
            ]),
  ])
}
