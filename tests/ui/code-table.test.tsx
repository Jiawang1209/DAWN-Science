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

it('pages wide data in bounded groups, preserving the row page and guarding local sort', async () => {
  const variables = vi.fn(async (_s: string, _l:string, _name?:string, _probe?:unknown, _offset=0, first=0) => {
    const columns = Array.from({length:Math.min(20,21-first)},(_,i)=>'c'+(first+i))
    const preview = JSON.stringify({ paged:true, total:21, width:21, columns, types:columns.map(()=>'int'),
      rows:Array.from({length:21},(_,row)=>columns.map(c=>c+'-'+row)) })
    return { supported:true as const, variables:[{name:'survey',type:'table',preview,previewTruncated:false}] }
  })
  const store=createCodeEditorStore({variables, read:vi.fn(),save:vi.fn(),run:vi.fn()})
  const id=store.openSource({key:'test',owner:{},sessionId:'s',label:'test'},'script','print(survey)','python')
  render(<TableSample doc={store.$documents.get()[id]!} store={store} name="survey" back={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button',{name:'样本下页'}))
  fireEvent.click(screen.getByRole('button',{name:'下一组列'}))
  expect(await screen.findByText('c20-20')).toBeTruthy()
  expect(variables.mock.calls.at(-1)?.[5]).toBe(20)
  expect((screen.getByRole('button',{name:'下一组列'}) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button',{name:/c20 int/}))
  expect((screen.getByRole('button',{name:'上一组列'}) as HTMLButtonElement).disabled).toBe(true)
})
