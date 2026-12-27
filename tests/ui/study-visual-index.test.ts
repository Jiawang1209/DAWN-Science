import { expect, it } from 'vitest'
import { emptyPaper } from '../../src/ui/study/model.js'
import { captionLabel, visualIndex, visualMentions } from '../../src/ui/study/visual-index.js'
import type { StudyPaper } from '../../src/ui/study/types.js'

function paper(...pages: string[]): StudyPaper {
  return {
    ...emptyPaper('test', 'Tree growth'),
    pages: pages.map((text, i) => ({ page: i + 1, text, origin: 'native' })),
  }
}

it('resolves English and Chinese panel references to the parent while keeping supplements and tables separate', () => {
  expect(visualMentions('这篇PDF图３a怎样绘制？Compare Fig. 3(b), Table 3, 图 S3 and TABLE S 01.')).toEqual([
    { kind: 'figure', number: '3' },
    { kind: 'table', number: '3' },
    { kind: 'figure', number: 's3' },
    { kind: 'table', number: 's1' },
  ])
  expect(visualMentions('Figs. 4 and 5. See Tables 6, 7 and 8.')).toEqual([
    { kind: 'figure', number: '4' },
    { kind: 'figure', number: '5' },
    { kind: 'table', number: '6' },
    { kind: 'table', number: '7' },
    { kind: 'table', number: '8' },
  ])
  expect(visualMentions('Stable 14. Fig. 1.5. table_name. Figure 42tree. 98%')).toEqual([])
})

it('preserves verbatim captions across DAWN layout breaks, without adjoining table data, DOI or prose', () => {
  const figure = 'Figure 3. Species accumulation curves for the grassland and\r\n\r\nwoodland samples.'
  const table = 'Table 1. The extent of each window size used for\n\ntexture estimation.'
  const first = 'Fig. 3). Data are shown in Table 1.\nFigure 3 shows the observed richness.\nTable 1 lists our results.'
  const second =
    '   ' +
    figure +
    '\r\ndoi:10.1234/example.g003\r\n\r\nMore discussion.\n\n' +
    table +
    '\n\nSite\tArea\nNorth\t5\nSouth\t10'
  expect(visualIndex(paper(first, second))).toEqual([
    { kind: 'figure', number: '3', caption: figure, page: 2 },
    { kind: 'table', number: '1', caption: table, page: 2 },
  ])
})

it('keeps adjacent figures and tables distinct, accepts a title after a standalone label, and skips continuations', () => {
  const first = 'Fig 3. Relative abundances of the dominant species. Note: the rest\n\nare grouped together.'
  const second = 'Fig 4.\nOrdination of sites by species composition.'
  const table = '表 3　观测样方的统计结果'
  const input = paper(
    first + '\nhttps://doi.org/10.1234/example.g003\n\n' + second + '\n\n' + table + '\n样本\t数量\n森林\t2',
    '表3（续）\n更多数据',
    'Table 3. (Continued)\n\nRanking',
  )
  expect(visualIndex(input)).toEqual([
    { kind: 'figure', number: '3', caption: first, page: 1 },
    { kind: 'figure', number: '4', caption: second, page: 1 },
    { kind: 'table', number: '3', caption: table, page: 1 },
  ])
})

it('never guesses between duplicate numbers, reference listings, supplement downloads and running text', () => {
  const input = paper(
    'List of Figures\nFigure 3. Plot ................... 9',
    'Figure 3. Rainfall.',
    'Figure 3. Growth.',
    'References\nTable 1. Measurement.',
    'Supporting Information\nFigure S2. Download map.\n(TIF)',
    '图3（a）显示了响应曲线。\nFigure 2(a) shows biomass.\nFig 4 illustrates canopy cover.\nTable 2 can be found in the appendix.\n表 2 的数字为近似值。',
  )
  expect(visualIndex(input)).toEqual([])
  expect(captionLabel('Fig. 3a. Rainfall.')).toEqual({ kind: 'figure', number: '3' })
  expect(captionLabel('图3 中国草原分布图')).toEqual({ kind: 'figure', number: '3' })
  expect(captionLabel('表 2：元数据')).toEqual({ kind: 'table', number: '2' })
  expect(captionLabel('Figure 3 also shows the temperature.')).toBeUndefined()
  expect(captionLabel('Fig. 4. Area ............ 41')).toBeUndefined()
})

it('uses an exact, locatable part of an oversized legend', () => {
  const text = 'Figure S2. Temperature and moisture responses. ' + 'Additional explanatory detail. '.repeat(80)
  const [result] = visualIndex(paper(text))
  expect(result?.number).toBe('s2')
  expect(result?.caption.length).toBeLessThanOrEqual(700)
  expect(text.startsWith(result!.caption)).toBe(true)
  expect(result?.caption.endsWith('.')).toBe(true)
})
