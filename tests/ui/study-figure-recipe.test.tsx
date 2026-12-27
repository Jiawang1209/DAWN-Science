import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useState } from 'react'
import { $lang } from '../../src/ui/i18n/index.js'
import { figureCues, figureRecipe, figureScript, cropColors, plotKinds } from '../../src/ui/study/figure-recipe.js'
import { FigureRecipeForm } from '../../src/ui/study/figure-recipe-form.js'
import type { LiteratureReference, StudyDataset } from '../../src/protocol/literature-window.js'

const source: LiteratureReference = {
  kind: 'pin',
  title: 'A field experiment',
  paperId: 'A',
  page: 7,
  text: 'Fig. 2. Relationship between soil water and abundance. n = 421',
}
const data: StudyDataset = {
  name: 'samples/site 2.csv',
  delimiter: ',',
  fingerprint: 'b'.repeat(64),
  rowsRead: 20,
  totalRows: 20,
  columns: ['treatment', 'biomass "dry"', 'year', 'site'].map((name) => ({ name, inferred: 'value', missing: 0 })),
}
const selected = { ...figureRecipe(source), x: 'year', y: 'biomass "dry"', facet: 'site', group: 'treatment' }

it('leaves uncertain statistics undecided and distinguishes graph cues from a fit', () => {
  expect(figureRecipe(source)).toMatchObject({ kind: 'scatter', fit: false, error: 'none', save: false, x: '', y: '' })
  expect(figureCues('Seasonal variation. Error bars indicate SEM.')).toMatchObject({ kind: 'line', error: 'se' })
  expect(figureCues('Box-and-whisker plots')).toMatchObject({ kind: 'box' })
  expect(figureCues('Horizontal bars show S.E. n = 9')).toMatchObject({
    kind: 'mean',
    error: 'se',
    flip: 'Horizontal bars',
  })
  expect(figureCues('Error bars show standard deviation and standard error.')).toMatchObject({
    kind: 'mean',
    error: 'none',
  })
  expect(figureCues('柱状图，误差线表示均值的 95% 置信区间')).toMatchObject({ kind: 'bar', error: 'ci95' })
  expect(figureCues('Error bars shown')).toMatchObject({ kind: 'mean', error: 'none' })
  expect(figureCues('Non-linear regression').fit).toBe('')
  expect(figureCues('左图非线性拟合').fit).toBe('')
  expect(figureCues('Relationship between variables. Straight lines show a linear fit.').fit).toBeTruthy()
  expect(figureCues('Fig 3. Map of samples')).toMatchObject({ fallback: 'Map of', cue: '' })
})

it('ignores paper, text and transparent artefacts when proposing colours', () => {
  const data = new Uint8ClampedArray(
    Array.from({ length: 8 }, () => [
      255, 255, 255, 255, 40, 40, 40, 255, 25, 125, 100, 255, 22, 126, 102, 255, 210, 50, 20, 255, 10, 10, 240, 0,
    ]).flat(),
  )
  expect(cropColors({ width: 6, height: 8, data })).toEqual(['#187e65', '#d23214'])
  expect(cropColors({ width: 1, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255]) })).toEqual([])
})
it.each(['Python', 'R'] as const)(
  'constructs reproducible, isolated %s figures from mapped project data only',
  (language) => {
    for (const kind of plotKinds) {
      const draft = figureScript(data, { ...selected, kind, fit: true, save: true, error: 'ci95' }, language, source)
      expect(draft).toContain('p. 7')
      expect(draft).toContain('Fig. 2')
      expect(draft).not.toContain('421')
      expect(draft).toContain(data.fingerprint)
      if (language === 'R') {
        expect(draft).toContain('set_last_plot(previous_plot)')
        expect(draft).toContain('scales="fixed"')
        if (kind === 'bar' || kind === 'scatter') expect(draft).toContain('split(df,list(as.integer(')
      } else {
        expect(draft).toContain('sharex=True, sharey=True')
      }
      expect(draft).toContain('samples/site 2.csv')
      expect(draft).toContain('dawn-figure-')
      expect(draft).toContain('300')
      expect(draft).not.toMatch(/close\("all"\)|plt\.show|setwd\(|exec\(|eval\(|library\(/)
      expect(draft).toContain(language === 'Python' ? 'finally:' : 'local({')
      if (kind !== 'histogram') expect(draft).toContain('biomass \\"dry\\"')
      if (kind === 'scatter') expect(draft).toContain(language === 'Python' ? 'np.polyfit' : 'stats::lm')
      if (kind === 'bar') expect(draft).toContain(language === 'Python' ? 't.ppf(.975' : 'stats::qt(.975')
    }
  },
)
it.each(['mean', 'bar', 'box'] as const)('checks and preserves explicit X categories for %s', (kind) => {
  for (const lang of ['Python', 'R'] as const) {
    const recipe = { ...selected, kind, order: 'None, Few, Many', flip: true }
    const script = figureScript(data, recipe, lang, source)
    expect(script).toContain('"None", "Few", "Many"')
    expect(script).toContain('Category order must match')
    expect(script).toContain(lang === 'R' ? 'rev(observed)' : 'levels.reverse()')
    expect(figureScript(data, { ...recipe, order: '' }, lang, source)).not.toContain('Category order must match')
    for (const order of ['None,None', 'Few,,Many'])
      expect(figureScript(data, { ...recipe, order }, lang, source)).toBe('')
  }
})
it('checks file scope, data binding, code-like labels and opt-in saving', () => {
  expect(figureScript(data, { ...selected, group: selected.y }, 'Python', source)).toBe('')
  expect(figureScript(data, { ...selected, x: 'other' }, 'R', source)).toBe('')
  expect(figureScript({ ...data, name: '../data.csv' }, selected, 'R', source)).toBe('')
  const quoted = figureScript(data, { ...selected, title: '"\nprint(123)\n#' }, 'Python', source, 'cli')
  expect(quoted).toContain('sys.argv[1]')
  expect(quoted).not.toMatch(/site 2\.csv|\nprint\(123\)|dawn-figure-/)
  expect(quoted).toContain('\\nprint(123)\\n')
  expect(figureScript(data, { ...selected, colors: ['#abc'] }, 'Python', source)).toBe('')
  expect(figureScript(data, { ...selected, kind: 'histogram', y: '' }, 'R', source)).toContain('geom_histogram')
  expect(figureScript(data, { ...selected, kind: 'bar', error: 'none' }, 'R', source)).not.toContain('geom_errorbar')
})
it('switches roles by design, lets the reader choose uncertainty and never writes without approval', () => {
  const old = $lang.get()
  $lang.set('zh')
  function Fixture() {
    const [recipe, change] = useState(selected)
    return <FigureRecipeForm value={recipe} source={source} data={data} onChange={change} />
  }
  try {
    const ui = render(<Fixture />)
    const choose = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } })
    expect((screen.getByLabelText('另存图片') as HTMLInputElement).checked).toBe(false)
    choose('图形类型', 'bar')
    choose('分类顺序', 'None,Few,Many')
    expect((screen.getByLabelText('分类顺序') as HTMLInputElement).value).toBe('None,Few,Many')
    choose('误差定义', 'se')
    expect((screen.getByLabelText('误差定义') as HTMLSelectElement).value).toBe('se')
    fireEvent.click(screen.getByLabelText('另存图片'))
    expect(screen.getByText(/300 dpi/)).toBeTruthy()
    choose('图形类型', 'histogram')
    expect(screen.queryByLabelText('分类顺序')).toBeNull()
    expect(screen.queryByLabelText('绘图纵轴')).toBeNull()
    expect(screen.queryByLabelText('误差定义')).toBeNull()
    ui.unmount()
  } finally {
    $lang.set(old)
  }
})
