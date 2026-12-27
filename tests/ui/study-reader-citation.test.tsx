import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { emptyPaper } from '../../src/ui/study/model.js'
import { StudyReader } from '../../src/ui/study/reader.js'
import type { StudyReaderProps } from '../../src/ui/study/types.js'

it('distinguishes an abstract from a PDF and replaces old highlights on another citation', () => {
  const paper = { ...emptyPaper('paper', 'Forest plots'), abstract: 'A long ﬁeld survey. Mortality was −0.08.' }
  const props: StudyReaderProps = {
    paper,
    pdf: undefined,
    page: 1,
    marks: [],
    onPage: vi.fn(),
    onClip: vi.fn(),
    onText: vi.fn(),
    ocr: vi.fn(),
    ask: vi.fn(),
  }
  const focus = (serial: number, text: string, citation = true) => (
    <StudyReader {...props} focus={{ page: 1, serial, text, citation }} />
  )
  const { container, rerender } = render(focus(1, 'A long field survey.'))
  const hit = () => container.querySelector('mark.pdf-evidence-match')?.textContent
  expect(hit()).toBe('A long ﬁeld survey.')
  expect(container.querySelector('[data-citation="abstract"]')).toBeTruthy()
  rerender(focus(2, 'Mortality was -0.08.'))
  expect(hit()).toBe('Mortality was −0.08.')
  rerender(focus(3, 'Mortality was 0.08.'))
  expect(hit()).toBeUndefined()
  rerender(focus(4, 'Mortality was -0.08.'))
  expect(hit()).toBe('Mortality was −0.08.')
  rerender(focus(5, 'Mortality was -0.08.', false))
  expect(hit()).toBeUndefined()
  expect(container.querySelector('[data-citation]')).toBeNull()
  expect(props.ask).not.toHaveBeenCalled()
  expect(props.onClip).not.toHaveBeenCalled()
  expect(props.onText).not.toHaveBeenCalled()
})
