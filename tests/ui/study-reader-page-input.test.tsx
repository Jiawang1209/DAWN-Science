import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { emptyPaper } from '../../src/ui/study/model.js'
import { StudyReader } from '../../src/ui/study/reader.js'
import type { StudyReaderProps } from '../../src/ui/study/types.js'

const opened = Promise.withResolvers<{ numPages: number }>()
vi.mock('../../src/ui/study/reader-document.js', () => ({ openStudyDocument: () => opened.promise }))
vi.mock('../../src/ui/pdf-page.js', () => ({ PdfPage: ({page}: {page: number}) => <span>Sheet {page}</span> }))

it('preserves a typed page number when the initial PDF opens between typing and Enter', async () => {
  const props: StudyReaderProps = {
    paper: { ...emptyPaper('paper', 'Methods'), hasPdf: true,
      pages: [1, 2].map(page => ({ page, text: 'Methods', origin: 'native' })) },
    pdf: new Blob(), page: 1, marks: [], focus: { page: 1, serial: 1, text: '' },
    onPage: vi.fn(), onClip: vi.fn(), onText: vi.fn(), ocr: vi.fn(), ask: vi.fn(),
  }
  const { rerender } = render(<StudyReader {...props} />)
  const input = screen.getByRole('spinbutton') as HTMLInputElement
  input.focus()
  fireEvent.change(input, { target: { value: '2' } })
  opened.resolve({ numPages: 2 })
  await screen.findByText('Sheet 2')
  expect(input.value).toBe('2')
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(props.onPage).toHaveBeenCalledWith(2)
  rerender(<StudyReader {...props} page={2} />)
  expect(input.value).toBe('2')
  input.focus()
  fireEvent.change(input, {target: { value: '1' }})
  fireEvent.keyDown(input, {key: 'Escape'})
  expect(input.value).toBe('2')
})
