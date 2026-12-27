import { expect, it } from 'vitest'
import type { StudyDataset } from '../../src/protocol/literature-window.js'
import { draftScript, type MethodPair } from '../../src/ui/study/method-model.js'
import { advancedModes, defaultSettings, preset, presetPackages } from '../../src/ui/study/method-presets.js'
import { literatureReference } from '../../src/electron/literature-safety.js'

const columns = [
  'observed',
  'X (m)',
  'Y (m)',
  'Y (km)',
  'longitude',
  'latitude',
  'Study ID',
  'se',
  'variance',
  'year',
].map((name) => ({ name, inferred: '数值', missing: 0 }))
const csv: StudyDataset = {
  name: 'plots/样地.csv',
  delimiter: ',',
  fingerprint: 'c'.repeat(64),
  rowsRead: 50,
  totalRows: 50,
  columns,
}
const pairs = (...names: string[]): MethodPair[] => names.map((name) => ({ column: name, variable: name }))
const matches = {
  meta: pairs('observed', 'se', 'Study ID'),
  mixed: pairs('observed', 'year', 'Study ID'),
  sem: pairs('observed', 'year', 'X (m)'),
  spatial: pairs('observed', 'X (m)', 'Y (m)'),
}
const languages = ['R', 'Python'] as const

for (const mode of advancedModes) {
  it(mode + ' requires three distinct reviewed roles and attaches only a complete, scoped draft', () => {
    const inputs = matches[mode]
    const model = preset(mode, defaultSettings, (zh) => zh)
    expect(model.roles).toHaveLength(3)
    expect(model.check).toBeTruthy()
    for (const language of languages) {
      expect(draftScript(csv, inputs.slice(0, 2), mode, language)).toBe('')
      expect(draftScript(csv, [...inputs, ...pairs('variance')], mode, language)).toBe('')
      expect(draftScript(csv, [...inputs.slice(0, 2), inputs[1]!], mode, language)).toBe('')
      expect(draftScript(csv, [...inputs.slice(0, 2), { variable: 'x (km)', column: 'X (m)' }], mode, language)).toBe(
        '',
      )
      const code = draftScript(csv, inputs, mode, language, 'project')
      expect(code).toContain(csv.name)
      expect(code).toContain(csv.fingerprint)
      expect(code).toContain(language === 'R' ? 'local({' : 'del _dawn_literature_analysis')
      expect(code).not.toMatch(/install\.packages|pip install|write\.csv|to_csv|setwd|chdir|\.GlobalEnv|subprocess/)
      for (const pkg of presetPackages(mode, language)) expect(code).toContain(pkg)
      const pin = {
        title: 'Source',
        kind: 'pin',
        paperId: 'paper',
        text: 'Method\n' + code,
        page: 1,
        draft: { language, code },
      }
      expect(literatureReference.safeParse(pin).success).toBe(true)
      expect(literatureReference.safeParse({ ...pin, text: 'Method' }).success).toBe(false)
      const excel = draftScript(
        { ...csv, name: 'plots.xlsx', delimiter: 'xlsx', sheet: 'first' },
        inputs,
        mode,
        language,
      )
      expect(excel).toContain(language === 'R' ? 'sheet = 1' : 'sheet_name=0')
      if (mode === 'meta' || mode === 'mixed') {
        expect(code).toContain(language === 'R' ? 'colClasses = stats::setNames' : 'dtype={"Study ID": str}')
        expect(excel).toContain(language === 'R' ? 'col_types = c(' : 'dtype={"Study ID": str}')
      }
    }
  })
}

it('distinguishes standard error from sampling variance and rejects invalid inputs rather than pooling them', () => {
  for (const language of languages) {
    const fromSE = draftScript(csv, matches.meta, 'meta', language, 'project')
    const fromVariance = draftScript(csv, pairs('observed', 'variance', 'Study ID'), 'meta', language, 'project', {
      ...defaultSettings,
      precision: 'variance',
    })
    expect(fromSE).toContain(language === 'R' ? 'vi <- mat[,2]^2' : 'vi = matrix[:, 1] ** 2')
    expect(fromVariance).toContain(language === 'R' ? 'vi <- mat[,2]\n' : 'vi = matrix[:, 1]\n')
    for (const code of [fromSE, fromVariance]) {
      expect(code).toContain('SE or sampling variance must be positive')
      expect(code).toContain(language === 'R' ? 'anyDuplicated(ids)' : 'ids.duplicated()')
      expect(code).toContain('DL pooled effect')
    }
  }
})

it('requires common projected units and bounded neighborhood size, preserving the session RNG', () => {
  for (const language of languages) {
    for (const xy of [
      ['longitude', 'latitude'],
      ['X (m)', 'Y (km)'],
    ]) {
      expect(draftScript(csv, pairs('observed', ...xy), 'spatial', language)).toBe('')
    }
    for (const neighbors of [0, 1.4, 13, NaN, Infinity]) {
      expect(draftScript(csv, matches.spatial, 'spatial', language, 'project', { ...defaultSettings, neighbors })).toBe(
        '',
      )
    }
    const code = draftScript(csv, matches.spatial, 'spatial', language, 'project', { ...defaultSettings, neighbors: 7 })
    expect(code).toContain(language === 'R' ? 'k <- 7' : 'k = 7')
    expect(code).toContain(language === 'R' ? 'withr::with_seed' : 'np.random.default_rng')
    expect(code).toContain('duplicate coordinates')
    expect(code).not.toMatch(/np\.random\.seed|set\.seed\(|NEIGHBORS/)
  }
})

it('does not carry formulas or pasted paper text into the statistical code', () => {
  const untrusted = 'example variable / x**2 + 5'
  const inputs = matches.sem.map((p) => ({ ...p, variable: untrusted }))
  for (const language of languages) {
    const code = draftScript(csv, inputs, 'sem', language, 'project')
    expect(code).not.toContain(untrusted)
    expect(code).toContain('Indirect:')
    expect(code).toContain('No causal identification')
  }
})

it('does not silently square a variance or accept a column labeled as a raw standard deviation', () => {
  const data = { ...csv, columns: [...csv.columns, { name: 'SD', inferred: '数值', missing: 0 }] }
  for (const language of languages) {
    for (const key of ['SD', 'variance']) {
      expect(draftScript(data, pairs('observed', key, 'Study ID'), 'meta', language)).toBe('')
    }
    expect(
      draftScript(data, matches.meta, 'meta', language, 'project', { ...defaultSettings, precision: 'variance' }),
    ).toBe('')
  }
})

it('recognizes a standard error abbreviated with punctuation', () => {
  const label = 'Std. Error'
  const data = { ...csv, columns: [...csv.columns, { name: label, missing: 0, inferred: '数值' }] }
  const roles = pairs('observed', label, 'Study ID')
  expect(draftScript(data, roles, 'meta', 'R')).toContain('vi <- mat[,2]^2')
  expect(draftScript(data, roles, 'meta', 'R', 'project', { precision: 'variance', neighbors: 4 })).toBe('')
})
