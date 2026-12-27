import { fireEvent, render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import StudyAnswer from '../../src/ui/study/answer.js'

it('renders study formulas, references, and data tables using the conversation controls', () => {
  const { container } = render(
    <StudyAnswer
      text={
        'Pielou \\(S\\) [S1] 和 $H$。\n\n\\[\nE=\\frac{H}{\\ln S}\n\\]\n\n| species | n |\n|---|---|\n| Grass | 3 |'
      }
    />,
  )
  expect(container.querySelectorAll('.katex')).toHaveLength(3)
  expect(container.querySelector('math[display=block] mfrac')).toBeTruthy()
  expect(container.querySelector('table')?.textContent).toContain('Grass')
  expect(container.querySelector('[data-streamdown="table-wrapper"] button')).toBeTruthy()
  expect(container.textContent).toContain('[S1]')
})

it('preserves literal code and offers copy without attaching a run target', () => {
  const { container } = render(<StudyAnswer text={'`\\(S\\)`\n\n```r\nprint("$H$")\n# \\[x\\]\n```'} />)
  expect(container.querySelector('p code')?.textContent).toBe('\\(S\\)')
  expect(container.querySelector('pre')?.textContent).toContain('print("$H$")\n# \\[x\\]')
  expect(container.querySelectorAll('.dawn-code-line')).toHaveLength(2)
  expect(container.querySelectorAll('[data-streamdown="code-block-actions"] button')).toHaveLength(2)
  expect(container.querySelector('.katex')).toBeNull()
})

it('keeps raw HTML, file links, remote images and untrusted math inert', () => {
  const { container } = render(
    <StudyAnswer
      text={
        '![img](https://example.invalid/img.png) [local](file:///tmp/file) [remote](https://example.invalid/)\n\n' +
        '<img src="https://example.invalid/raw"><iframe src="file:///tmp/file"></iframe><script>evil()</script>\n\n' +
        '$\\includegraphics{https://example.invalid/math}$'
      }
    />,
  )
  expect(container.querySelector('img, a, script, iframe, object, embed, [src], [href]')).toBeNull()
})

it('resolves grouped and repeated evidence labels in reading order across lists, paragraphs and tables', () => {
  const clicked = vi.fn()
  const citation = (label: string, occurrence: number) =>
    ['S1', 'S2'].includes(label)
      ? { title: 'paper.pdf · 4', active: occurrence === 1, onClick: () => clicked(label, occurrence) }
      : undefined
  const { container } = render(
    <StudyAnswer
      citation={citation}
      text={'A [S1][S2] and **B [S1]**. [S99]\n\n- C [S1, S2]\n\n| title | source |\n| --- | --- |\n| D | [S2，S1] |'}
    />,
  )
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('.study-inline-citation'))
  expect(buttons.map((b) => b.textContent)).toEqual(['[S1]', '[S2]', '[S1]', '[S1]', '[S2]', '[S2]', '[S1]'])
  expect(container.textContent).toContain('[S99]')
  expect(buttons.every((b) => b.type === 'button' && b.dataset.tooltip === 'paper.pdf · 4' && b.hasAttribute('aria-label'))).toBe(
    true,
  )
  expect(buttons.filter((b) => b.getAttribute('aria-current') === 'true')).toEqual([buttons[2], buttons[4]])
  buttons.forEach((b) => fireEvent.click(b))
  expect(clicked.mock.calls).toEqual([
    ['S1', 0],
    ['S2', 0],
    ['S1', 1],
    ['S1', 2],
    ['S2', 1],
    ['S2', 2],
    ['S1', 3],
  ])
})

it('never activates code, links, images, math expressions or a user question as sources', () => {
  const clicked = vi.fn()
  const citation = (label: string, index: number) => ({
    title: 'article',
    active: false,
    onClick: () => clicked(label, index),
  })
  const text =
    '`[S1]` $[S1]$ [[S1]](https://example.invalid) ![[S1]](https://example.invalid/x)\n\n```r\n"[S1]"\n```\n\nEvidence [S1].'
  const view = render(<StudyAnswer text={text} citation={citation} />)
  const control = view.container.querySelectorAll<HTMLButtonElement>('.study-inline-citation')
  expect(control).toHaveLength(1)
  fireEvent.click(control[0]!)
  expect(clicked).toHaveBeenCalledWith('S1', 0)
  expect(view.container.querySelector('img, a, [href], [src], pre button, .katex button')).toBeNull()
  view.rerender(<StudyAnswer user text={text} citation={citation} />)
  expect(view.container.querySelector('.study-inline-citation')).toBeNull()
  expect(view.container.textContent).toContain('Evidence [S1].')
})

it('changes the active marker and action without stale callbacks for identical Markdown', () => {
  const previous = vi.fn()
  const current = vi.fn()
  const text = 'Line [S1]'
  const view = render(<StudyAnswer text={text} citation={() => ({ title: 'old', active: false, onClick: previous })} />)
  const button = view.getByRole('button', { name: /S1/ })
  expect(button.dataset.tooltip).toBe('old')
  button.focus()
  view.rerender(<StudyAnswer text={text} citation={() => ({ title: 'new', active: true, onClick: current })} />)
  expect(document.activeElement).toBe(button)
  expect(button.getAttribute('aria-current')).toBe('true')
  expect(button.dataset.tooltip).toBe('new')
  fireEvent.click(button)
  expect(current).toHaveBeenCalledTimes(1)
  expect(previous).not.toHaveBeenCalled()
  view.rerender(<StudyAnswer text={text} citation={() => undefined} />)
  expect(view.container.querySelector('.study-inline-citation')).toBeNull()
  expect(view.container.textContent).toBe(text)
})

it('keeps each figure or table name verbatim and resolves its own occurrence independently of bracket citations', () => {
  const clicked = vi.fn()
  const citation = (label: string, occurrence: number) =>
    ['S1', 'figure:3', 'table:s1', 'table:1'].includes(label)
      ? { title: label, active: label === 'figure:3' && occurrence === 1, onClick: () => clicked(label, occurrence) }
      : undefined
  const text = '见图3 [S1]、**图 3a**、Fig. 3、Figure 3(b) 和图３。表 S1 及 Table 1。图9 待核。'
  const view = render(<StudyAnswer citation={citation} text={text} />)
  const names = Array.from(
    view.container.querySelectorAll<HTMLButtonElement>('.study-inline-citation[data-visual-name]'),
  )
  expect(names.map((b) => b.textContent)).toEqual(['图3', '图 3a', 'Fig. 3', 'Figure 3(b)', '图３', '表 S1', 'Table 1'])
  expect(names.every((b) => !b.hasAttribute('data-source'))).toBe(true)
  expect(names.filter((b) => b.getAttribute('aria-current') === 'true')).toEqual([names[1]])
  expect(view.container.querySelectorAll('.study-inline-citation[data-source]')).toHaveLength(1)
  expect(view.container.textContent).toContain('图9 待核')
  names.forEach((b) => fireEvent.click(b))
  expect(clicked.mock.calls).toEqual([
    ['figure:3', 0],
    ['figure:3', 1],
    ['figure:3', 2],
    ['figure:3', 3],
    ['figure:3', 4],
    ['table:s1', 0],
    ['table:1', 0],
  ])
  view.rerender(<StudyAnswer text={text} citation={() => undefined} />)
  expect(view.container.querySelector('button')).toBeNull()
  expect(view.container.textContent).toBe(text.replaceAll('**', ''))
})

it('ignores visual references inside math, code, links, image alt text, user prompts and longer labels', () => {
  const citation = vi.fn(() => ({ title: 'source', active: false, onClick: vi.fn() }))
  const text =
    '`Figure 3` $\\text{Table 1}$ [图3](https://example.invalid/) ![图3](https://example.invalid/image)\n\n' +
    '```r\n"图3"\n```\n\nStable 1. Figure 3.2. Fig. 32foo.\n\n| plot | data |\n|---|---|\n| Fig 3 | Table S1 |'
  const view = render(<StudyAnswer text={text} citation={citation} />)
  expect(
    Array.from(view.container.querySelectorAll<HTMLElement>('[data-visual-name]')).map((b) => [
      b.dataset.visualName,
      b.dataset.occurrence,
    ]),
  ).toEqual([
    ['figure:3', '0'],
    ['table:s1', '0'],
  ])
  view.rerender(<StudyAnswer text={text} citation={citation} user />)
  expect(view.container.querySelector('[data-visual-name]')).toBeNull()
})

it('resolves distinct panel links before falling back to a parent-only citation', () => {
  const { container } = render(
    <StudyAnswer
      text="图3a、Figure 3(b)、图３（Ａ） 和图3"
      citation={(label) => ({ title: label, active: false, onClick: () => {} })}
    />,
  )
  expect(
    [...container.querySelectorAll('[data-visual-name]')].map((node) => node.getAttribute('data-visual-name')),
  ).toEqual(['figure:3a', 'figure:3b', 'figure:3a', 'figure:3'])
})
