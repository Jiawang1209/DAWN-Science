import { render } from '@testing-library/react'
import { expect, it } from 'vitest'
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
