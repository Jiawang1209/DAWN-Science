import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TableSample } from '../../src/ui/code-table.js'
import { createCodeEditorStore } from '../../src/ui/state/code-editor.js'

it('keeps preview limits and missing data visible, paging only when needed', async () => {
  const preview = JSON.stringify({
    total: 3400, width: 1, columns: ['rate'], types: ['float'],
    rows: Array.from({ length: 200 }, (_, i) => [i === 0 ? null : String(i)]),
  })
  const store = createCodeEditorStore({
    variables: async () => ({ supported: true, variables: [{ name: 'df', type: 'table', preview, previewTruncated: false }] }),
    read: vi.fn(), save: vi.fn(), run: vi.fn(),
  })
  const id = store.openSource({ key: 'test', owner: {}, sessionId: 's', label: 'test' }, 'script', 'print(df)', 'python')
  render(<TableSample doc={store.$documents.get()[id]!} store={store} name="df" back={vi.fn()} />)
  const next = await screen.findByRole('button', { name: '样本下页' })
  expect(screen.getByText(/仅预览 200 × 1/)).toBeTruthy()
  expect(screen.getByText('样本缺失 1')).toBeTruthy()
  expect(screen.getAllByRole('cell')).toHaveLength(20)
  fireEvent.click(next)
  expect(screen.getAllByRole('cell')[0]?.textContent).toBe('20')
  fireEvent.click(screen.getByRole('button', { name: '筛选样本行' }))
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'NA' } })
  expect(screen.getByRole('cell').textContent).toBe('NA')
  expect(screen.queryByRole('button', { name: '样本下页' })).toBeNull()
  fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' })
  expect(screen.getAllByRole('cell')).toHaveLength(20)
  expect(screen.getByRole('button', { name: '筛选样本行' })).toBe(document.activeElement)
})
