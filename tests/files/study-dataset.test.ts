import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdir, mkdtemp, writeFile, readFile, symlink, rm, link } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Excel from 'exceljs'
import { profileStudyDataset } from '../../src/files/study-dataset.js'

let root: string
let workspace: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dawn-study-data-'))
  workspace = join(root, 'project')
  await mkdir(workspace)
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

it('keeps the real no-shrubs level distinct from a missing observation', async () => {
  const file = join(workspace, 'habitat.csv')
  await writeFile(file, 'id,Shrub\n01,None\n02,Few\n03,Many\n04,NA\n')
  expect((await profileStudyDataset(workspace, file)).columns[1]).toMatchObject({ name: 'Shrub', missing: 1 })
})

it('returns aggregates only, decodes quoted records and distinguishes sample counts from full totals', async () => {
  const file = join(workspace, 'field.csv')
  const data =
    '\uFEFF"Site, ID",Biomass [g/m2],Date\r\n"private\nrow",3.4,2020-03-01\r\nB,NA,2020-03-02\r\n' +
    'C,2,2020-03-02\r\n'.repeat(2000)
  await writeFile(file, data)
  const result = await profileStudyDataset(workspace, file)
  expect(result).toEqual({
    name: 'field.csv',
    delimiter: ',',
    rowsRead: 2000,
    totalRows: 2002,
    fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
    columns: [
      { name: 'Site, ID', inferred: '文本', missing: 0 },
      { name: 'Biomass [g/m2]', inferred: '数值', missing: 1 },
      { name: 'Date', inferred: '日期', missing: 0 },
    ],
  })
  expect(JSON.stringify(result)).not.toMatch(/private|2020-03|dawn-study-data/)
  expect(await readFile(file, 'utf8')).toBe(data)
})
it('keeps XLSX first-sheet summaries separate from other worksheets', async () => {
  const file = join(workspace, 'measurements.xlsx')
  const book = new Excel.Workbook()
  book.addWorksheet('Field').addRows([
    ['Species', 'Height (cm)'],
    ['private species', 12],
    ['secret', ''],
  ])
  book.addWorksheet('Sensitive').addRows([['private']])
  await book.xlsx.writeFile(file)
  const profile = await profileStudyDataset(workspace, file)
  expect(profile.sheet).toBe('Field')
  expect(profile.columns[1]).toMatchObject({ missing: 1, inferred: '整数' })
  expect(JSON.stringify(profile)).not.toMatch(/private|secret|Sensitive/)
})
it('refuses files outside the project, symlinks, hardlinks, non-table files and ambiguous headers', async () => {
  const outside = join(root, 'outside.csv')
  const path = join(workspace, 'data.csv')
  await writeFile(outside, 'a,b\n1,2')
  await expect(profileStudyDataset(workspace, outside)).rejects.toThrow()
  await symlink(outside, path)
  await expect(profileStudyDataset(workspace, path)).rejects.toThrow()
  await rm(path)
  await link(outside, path)
  await expect(profileStudyDataset(workspace, path)).rejects.toThrow()
  await rm(path)
  await writeFile(path, 'a,a\n1,2')
  await expect(profileStudyDataset(workspace, path)).rejects.toThrow('唯一列名')
  const key = join(workspace, 'secret.key')
  await writeFile(key, 'a,b\n1,2')
  await expect(profileStudyDataset(workspace, key)).rejects.toThrow()
})
