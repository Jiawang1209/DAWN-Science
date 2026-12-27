import { describe, expect, it } from 'vitest'
import type { StudyDataset } from '../../src/protocol/literature-window.js'
import { draftScript, type DraftLanguage, type MethodPair } from '../../src/ui/study/method-model.js'
import {
  defaultsFromSource,
  ecologyChecks,
  ecologyPackages,
  initialEcology,
  type EcologyMode,
  type EcologySettings,
} from '../../src/ui/study/method-ecology.js'

const csv: StudyDataset = {
  name: 'Data/草地.csv',
  fingerprint: 'a'.repeat(64),
  delimiter: ',',
  rowsRead: 23,
  totalRows: 23,
  columns: ['biomass (g)', 'rainfall', 'Site ID', 'A', 'B', 'danger"\nnot code'].map((name) => ({
    name,
    inferred: 'numeric',
    missing: 0,
  })),
}
const roles = (...labels: string[]): MethodPair[] => labels.map((column) => ({ column, variable: column }))
const inputs = roles('biomass (g)', 'rainfall')
const grouped = roles('biomass (g)', 'rainfall', 'Site ID')
function draft(
  mode: EcologyMode,
  language: DraftLanguage,
  fields = inputs,
  settings: Partial<EcologySettings> = {},
  data = csv,
) {
  return draftScript(data, fields, mode, language, 'project', undefined, { ...initialEcology, ...settings })
}
describe('ecology presets follow explicit settings in the reviewed excerpt', () => {
  it('reads a single positive assignment, tolerating line breaks, Unicode and repeated identical mentions', () => {
    expect(defaultsFromSource('ntree=350, 10-fold CV')).toMatchObject({ trees: 350, folds: 10 })
    expect(defaultsFromSource('ntree was set to 350. We used 8-fold cross-validation.')).toMatchObject({
      trees: 350,
      folds: 8,
    })
    expect(defaultsFromSource('n_estimators=240， ntree=240。采用６折交叉验证。')).toMatchObject({
      trees: 240,
      folds: 6,
    })
    expect(defaultsFromSource('树的数量设为 450。采用3折交叉验证。')).toMatchObject({ trees: 450, folds: 3 })
    expect(defaultsFromSource('We used 7‐fold cross-\nvalidation and Spearman correlations.')).toMatchObject({
      folds: 7,
      rank: true,
    })
    expect(defaultsFromSource('计算斯皮尔曼秩相关')).toMatchObject({ rank: true })
    expect(defaultsFromSource('mtry = p / 3.')).toMatchObject({ mtry: 'third' })
    expect(defaultsFromSource('mtry = all features')).toMatchObject({ mtry: 'all' })
  })
  it('does not silently pick a candidate tree count out of a range, list, expression or conflicting methods', () => {
    for (const source of [
      'ntree=200–800',
      'ntree was set from 100 to 5000',
      'ntree=150 and 450',
      'ntree=150、250、350',
      'n_estimators=150.4',
      'ntree: 150 × 2',
      'ntree=170 or 900',
      'ntree=100...200',
      'ntree=210. n_estimators=250',
      'ntree = 300, 900',
      'ntree=6000',
      'ntree=0',
      'ntree=9',
      'ntree=100%',
    ]) {
      expect(defaultsFromSource(source).trees, source).toBe(initialEcology.trees)
    }
  })
  it('keeps validation defaults when different scopes, competing folds or impossible settings are mentioned', () => {
    for (const source of [
      '5–10-fold cross-validation',
      '2 or 8-fold CV',
      '3、6、9折交叉验证',
      '1-fold CV',
      '22-fold CV',
      'We used 3-fold CV in year one and 8-fold CV in year two.',
      '0.8-fold CV',
    ]) {
      expect(defaultsFromSource(source).folds, source).toBe(initialEcology.folds)
    }
    expect(defaultsFromSource('mtry = p/2').mtry).toBe(initialEcology.mtry)
    expect(defaultsFromSource('mtry = all features and mtry = p/3').mtry).toBe(initialEcology.mtry)
  })
  it('rejects unsafe model settings and incompatible role counts', () => {
    for (const update of [
      { trees: 9 },
      { trees: 5001 },
      { folds: 10.5 },
      { folds: 1 },
      { folds: 11 },
      { seed: -1 },
      { seed: 2 ** 31 - 1 },
      { seed: NaN },
      { trees: Infinity },
    ]) {
      expect(ecologyChecks('forest', 2, { ...initialEcology, ...update })).toBe(false)
    }
    expect(ecologyChecks('forest', 103, initialEcology)).toBe(false)
    expect(ecologyChecks('forest', 2, { ...initialEcology, grouped: true })).toBe(false)
    expect(ecologyChecks('forest', 3, { ...initialEcology, grouped: true })).toBe(true)
    expect(ecologyChecks('diversity', 1, initialEcology)).toBe(false)
    for (const mode of ['anova', 'correlation'] as const) expect(ecologyChecks(mode, 3, initialEcology)).toBe(false)
  })
})
for (const lang of ['R', 'Python'] as const) {
  const py = lang === 'Python'
  describe(lang + ' project adaptation', () => {
    it('checks identity, labels, units, column uniqueness, paths, scope and explicit output choice', () => {
      for (const mode of ['forest', 'diversity', 'anova', 'correlation'] as const) {
        const src = draft(mode, lang)
        expect(src).toContain(csv.fingerprint)
        expect(src).toContain(py ? 'finally:' : 'local({')
        expect(src).not.toContain('DAWN CSV:')
        expect(draft(mode, lang, roles('A', 'A'))).toBe('')
        expect(draft(mode, lang, roles('A', 'unknown'))).toBe('')
        expect(draft(mode, lang, [{ column: 'biomass (g)', variable: 'biomass (kg)' }, inputs[1]!])).toBe('')
        expect(draft(mode, lang, inputs, {}, { ...csv, name: '../other.csv' })).toBe('')
        expect(draft(mode, lang, roles('A', 'danger"\nnot code'))).toContain('danger\\"\\nnot code')
      }
    })
    it('keeps the group ID out of predictors, preserves text IDs and emits row-aligned holdout predictions', () => {
      const options = { grouped: true, trees: 170, folds: 3, seed: 225, mtry: 'third' as const, save: true }
      expect(draft('forest', lang, inputs, options)).toBe('')
      const src = draft('forest', lang, grouped, options)
      expect(src).toContain(py ? 'GroupKFold(k)' : 'match(group,ids)')
      expect(src).toContain(py ? '1:-1' : 'ncol(d)-1')
      expect(src).toContain(py ? 'dtype={"Site ID": str}' : 'stats::setNames(rep("character", 1), c("Site ID"))')
      expect(src).toContain(py ? 'p//3' : 'p%/%3L')
      expect(src).toContain(py ? '3, 225, 170' : '3L; seed <- 225L; trees <- 170L')
      expect(src).toContain('prediction_oof')
      expect(src).toContain(py ? '"fold":fold' : 'fold=fold')
      expect(src).toContain('OOF RMSE')
      expect(src).toContain('DAWN CSV:')
      expect(src).toContain(py ? 'NamedTemporaryFile' : 'tempfile(')
      expect(src).toContain(py ? 'random_state=seed' : 'withr::with_seed')
      expect(ecologyPackages('forest', lang)).toContain(py ? 'scikit-learn' : 'randomForest')
      const excel = draft('forest', lang, grouped, options, { ...csv, delimiter: 'xlsx' })
      expect(excel).toContain(py ? 'dtype={"Site ID": str}' : '"guess", "guess", "text"')
    })
    it('preserves diversity index definitions and refuses empty samples or name collisions', () => {
      const src = draft('diversity', lang, roles('A', 'B'), { save: true })
      expect(src).toContain(py ? 'total<=0' : 'rowSums(a)>0')
      expect(src).toContain(py ? '(a < 0)' : 'a>=0')
      for (const name of ['Shannon', 'Richness', 'Simpson_1mD', 'InvSimpson', 'Pielou']) expect(src).toContain(name)
      expect(src).toContain('s>1')
      expect(src).toContain(py ? 'np.nan' : 'NA_real_')
      expect(src).toContain(py ? 'in df.columns' : '%in% names(df)')
    })
    it('keeps independent one-factor comparisons separate from correlation and rank options', () => {
      expect(draft('anova', lang, roles('A', 'Site ID'))).toContain(py ? 'stats.f_oneway(' : 'stats::aov(')
      expect(draft('correlation', lang)).toContain(py ? 'stats.pearsonr' : 'method="pearson"')
      expect(draft('correlation', lang, inputs, { rank: true })).toContain(py ? 'stats.spearmanr' : 'method="spearman"')
      expect(draft('correlation', lang, grouped)).toBe('')
    })
    it('custom adaptation requires an explicit nonempty, bounded draft and chosen roles', () => {
      for (const custom of ['', '   ', 'x\0y', 'x'.repeat(10001)])
        expect(draft('custom', lang, inputs, { custom })).toBe('')
      const custom = py ? 'print(chosen.shape)' : 'print(dim(chosen))'
      expect(draft('custom', lang, [], { custom })).toBe('')
      expect(draft('custom', lang, inputs, { custom })).toContain(custom)
    })
  })
}
