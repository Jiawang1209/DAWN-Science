import { expect, it } from 'vitest'
import { draftScript, suggestPairs, suggestColumn, unitStatus } from '../../src/ui/study/method-model.js'
import { analysisOptions } from '../../src/ui/literature-evidence.js'
import { analysisExcerpt, literatureReference } from '../../src/electron/literature-safety.js'
import type { TranscriptItem } from '../../src/protocol/index.js'
import type { Cell } from '../../src/protocol/notebook-cells.js'
import type { StudyDataset } from '../../src/protocol/literature-window.js'

const fields = ['biomass [g m⁻²]', 'temperature (°C)', 'site', 'Height (cm)', 'Height (m)'].map((name) => ({
  name,
  inferred: '数值',
  missing: 0,
}))
const data: StudyDataset = {
  name: 'survey.csv',
  delimiter: ',',
  fingerprint: 'a'.repeat(64),
  totalRows: 25,
  rowsRead: 25,
  columns: fields,
}

it('suggests only mentioned fields and keeps ambiguous or incompatible matches unresolved', () => {
  expect(suggestColumn('生物量 (g/m2)', fields)).toBe('biomass [g m⁻²]')
  expect(suggestColumn('height', fields)).toBe('')
  expect(suggestColumn('Height (m)', fields)).toBe('Height (m)')
  expect(suggestColumn('生物量 (kg/m2)', fields)).toBe('')
  expect(unitStatus('Temperature (°C)', 'temperature (°F)')).toBe('conflict')
  expect(unitStatus('Height (mm)', 'height (Mm)')).toBe('conflict')
  expect(suggestPairs('The biomass (g/m2) at each site was measured.', fields)).toEqual([
    { variable: 'biomass (g/m2)', column: 'biomass [g m⁻²]' },
    { variable: 'site', column: 'site' },
  ])
})
it('embeds the verified file hash and reviewed column literals only, never paper text, file paths or missing mappings', () => {
  const variable = 'ignored paper text'
  const pairs = [
    { variable, column: fields[0]!.name },
    { variable, column: fields[1]!.name },
  ]
  for (const language of ['R', 'Python'] as const) {
    const draft = draftScript(data, pairs, 'linear', language)
    expect(draft).toContain(data.fingerprint)
    expect(draft).toContain('biomass [g m⁻²]')
    expect(draft).toMatch(language === 'R' ? /lm\(y ~ x/ : /np\.linalg\.lstsq/)
    expect(draft).not.toMatch(/survey\.csv|ignored paper text/)
    expect(draftScript(data, [pairs[0]!, pairs[0]!], 'linear', language)).toBe('')
    expect(draftScript(data, [{ variable: 'Biomass (kg/m2)', column: fields[0]!.name }], 'audit', language)).toBe('')
    expect(draftScript(data, [{ variable, column: 'not found' }], 'audit', language)).toBe('')
  }
})
it('exposes only successful recorded plain output and code to the host review picker', () => {
  const cell = {
    n: 3,
    id: 'a',
    languageKnown: true,
    language: 'python',
    code: 'print(2)',
    status: 'ok',
    outputs: [
      { output: { kind: 'stream', stream: 'stdout', text: '2' } },
      { output: { kind: 'stream', stream: 'stderr', text: 'private' } },
      { output: { kind: 'display', mediaType: 'text/html', data: 'private' } },
    ],
  } as unknown as Cell
  const result = analysisOptions(undefined, [cell, { ...cell, status: 'running' }, { ...cell, status: 'error' }])
  expect(result.map((x) => x.text)).toEqual(['2', 'print(2)'])
  const item = { ...result[0], paperId: 'abc', page: 0, project: 'A', session: 'S' }
  expect(analysisExcerpt.safeParse(item).success).toBe(true)
  expect(analysisExcerpt.safeParse({ ...item, sessionId: 'private' }).success).toBe(false)
  expect(analysisExcerpt.safeParse({ ...item, text: 'x'.repeat(12001) }).success).toBe(false)
})

it('keeps user turns, unfinished output and progress messages out of analysis evidence', () => {
  const turn = { type: 'turn', who: 'agent', final: true, id: 'test', text: 'public answer' } as const
  const items: TranscriptItem[] = [
    turn,
    { ...turn, who: 'user', text: 'my private instructions' },
    { ...turn, progress: true, text: 'progress' },
    { ...turn, final: false, text: 'partial' },
  ]
  expect(analysisOptions(undefined, [], items)).toEqual([
    expect.objectContaining({ kind: 'answer', text: 'public answer' }),
  ])
})

it('only opens code shown in the preview and only uses reviewed project-relative names', () => {
  const pairs = [{ variable: 'Biomass', column: fields[0]!.name }]
  for (const language of ['R', 'Python'] as const) {
    const name = '数据集/plots 1.csv'
    const code = draftScript({ ...data, name }, pairs, 'audit', language, 'project')
    expect(code).toContain(name)
    expect(code).toContain(data.fingerprint)
    for (const path of ['/private/file.csv', 'data/../file.csv', './file.csv', 'C:/file.csv']) {
      expect(draftScript({ ...data, name: path }, pairs, 'audit', language, 'project')).toBe('')
    }
    const pin = {
      title: 'Title',
      paperId: 'abc',
      page: 1,
      text: 'method\n' + code,
      kind: 'pin',
      draft: { language, code },
    }
    expect(literatureReference.safeParse(pin).success).toBe(true)
    expect(literatureReference.safeParse({ ...pin, text: 'method' }).success).toBe(false)
  }
})
