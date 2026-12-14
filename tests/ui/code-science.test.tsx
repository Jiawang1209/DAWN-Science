import { $plotAttachments, setPlotAttachment, splitPlot, withPlot } from '../../src/ui/plot-attachment.js'
import { plotSignature } from '../../src/ui/plot-redraw.js'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { retryable } from '../../src/ui/code-auto-repair.js'
import { environmentSummary } from '../../src/ui/science-context.js'
import { analysisSummary, AnalysisMemory } from '../../src/ui/analysis-memory.js'
import { outputIndex, plotRequest } from '../../src/ui/science-results.js'
import type { Cell } from '../../src/protocol/notebook-cells.js'
import { useStore } from '@nanostores/react'
import { waitFor, act } from '@testing-library/react'
import { AutoRepair } from '../../src/ui/code-auto-repair.js'
import { createCodeEditorStore } from '../../src/ui/state/code-editor.js'
import { resultDraft, recentPlotMessage } from '../../src/ui/science-results.js'
import { directReply } from '../../src/ui/code-editor-ai.js'

afterEach(() => {
  cleanup()
  localStorage.clear()
})
const cell = {
  id: 'one',
  languageKnown: true,
  language: 'python',
  code: 'read_csv("/private/a.csv")\nprint(secret)',
  status: 'ok',
  n: 7,
  outputs: ['a', 'b'].map((id) => ({
    id,
    type: 'kernelOutput',
    output: { kind: 'display', mediaType: 'image/png', data: id },
  })),
} as Cell
it('prioritizes fields and names without leaking cell values', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => ({
    name: 'table' + i,
    type: 'DataFrame',
    preview: 'NEVER',
    previewTruncated: false,
    members: ['column' + i],
  }))
  const summary = environmentSummary(rows, 'python', 'table1999 column1888', [cell])
  expect(summary).toContain('table1999')
  expect(summary).toContain('table1888')
  expect(summary).not.toMatch(/NEVER|private|secret/)
  expect(summary.length).toBeLessThan(5400)
})
it('accepts only the arithmetic subset for unattended retries', () => {
  for (const language of ['R', 'python']) {
    expect(retryable('value = 40\nprint(value + 2)', language)).toBe(true)
    for (const code of [
      'import os',
      '!pip install x',
      'open(x)',
      'print(f())',
      'a.b()',
      'unlink(x)',
      'rm(x)',
      'print(x); quit()',
      'x = 2 ** 300',
      'x = "data"',
      'x = 2\nwrite.csv(x)',
    ])
      expect(retryable(code, language)).toBe(false)
  }
})
it('identifies the requested image even in a single multi-output cell', () => {
  expect(outputIndex([cell]).get('b')).toBe(cell)
  expect(plotRequest(cell, 'b').image?.data).toBe('b')
  expect(plotRequest(cell, 'missing').image).toBeUndefined()
})
it('keeps progress across remounts, separated by session, clearable and bounded', () => {
  const cells = Array(100).fill(cell)
  const summary = analysisSummary(cells, new Map())
  expect(summary).not.toMatch(/private|secret/)
  expect(summary).toContain('a.csv')
  expect(summary.length).toBeLessThanOrEqual(4096)
  const view = (session: string) =>
    render(<AnalysisMemory session={session} cells={[]} labels={new Map()} ask={vi.fn()} />)
  const notes = () => screen.getByRole('textbox') as HTMLTextAreaElement
  view('a')
  fireEvent.change(notes(), { target: { value: 'sample' } })
  fireEvent.click(screen.getByText('记住本次进度'))
  cleanup()
  view('b')
  expect(notes().value).toBe('')
  cleanup()
  view('a')
  expect(notes().value).toBe('sample')
  fireEvent.click(screen.getByText('清除本机笔记'))
  cleanup()
  view('a')
  expect(notes().value).toBe('')
})

function repairHarness(reply: () => Promise<string>) {
  const run = vi.fn(async () => ({ cellId: 'run' + ++count }))
  let count = 0
  const suggest = vi.fn(reply)
  const store = createCodeEditorStore({ run, suggest, read: vi.fn(), save: vi.fn() })
  const id = store.openSource(
    { kind: 'native', sessionId: 's', owner: { sessionId: 's' }, label: 's', key: 's' },
    'a',
    'print(missing)',
    'python',
  )
  const close = vi.fn()
  function Harness() {
    const doc = useStore(store.$documents)[id]!
    const failed = {
      ...cell,
      id: doc.lastRun?.cellId,
      code: doc.text,
      status: 'error',
      outputs: [{ output: { kind: 'error', ename: 'NameError', evalue: 'missing', traceback: [] } }],
    } as unknown as Cell
    return (
      <AutoRepair
        doc={doc}
        cells={[failed]}
        interrupt={undefined}
        close={close}
        store={store}
        commit={(change) => store.edit(id, change.after)}
      />
    )
  }
  render(<Harness />)
  return { run, suggest, store, id, close }
}
it('stops after three unsuccessful fixes', async () => {
  let i = 0
  const h = repairHarness(async () => 'print(missing' + ++i + ')')
  await waitFor(() => expect(h.close).toHaveBeenCalled())
  expect(h.suggest).toHaveBeenCalledTimes(3)
  expect(h.run).toHaveBeenCalledTimes(4)
})
it('does not run a proposed file operation', async () => {
  const h = repairHarness(async () => 'open("file","w")')
  await waitFor(() => expect(h.close).toHaveBeenCalled())
  expect(h.run).toHaveBeenCalledOnce()
  expect(h.store.current('s')?.text).toBe('print(missing)')
})
it('drops a delayed response after stopping', async () => {
  let finish!: (text: string) => void
  const h = repairHarness(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  await waitFor(() => expect(h.suggest).toHaveBeenCalled())
  fireEvent.click(screen.getByText('结束自动调试'))
  await act(async () => finish('print(42)'))
  expect(h.run).toHaveBeenCalledOnce()
  expect(h.store.current('s')?.text).toBe('print(missing)')
})

it('pins a plot request to the executed range without touching a later draft', async () => {
  const scope = { kind: 'native' as const, sessionId: 's', key: 's', owner: { sessionId: 's' }, label: 's' }
  const store = createCodeEditorStore({ run: async () => ({ cellId: cell.id }), save: vi.fn(), read: vi.fn() })
  const id = store.openSource(scope, 'a', 'a = 1\nplot(a)', 'python')
  await store.run(id, { from: 6, to: 13, text: 'plot(a)' })
  const plot = { ...cell, code: 'plot(a)' }
  const draft = resultDraft(store, scope, plot, 'b')
  expect(draft.image?.data).toBe('b')
  const request = store.$editRequests.get()[0]!
  expect(request.source).toBe('plot')
  expect(directReply(request, '```python\na = 1\nplot(a, color="red")\n```')?.after).toContain('red')
  expect(directReply(request, '```python\na = 3\nplot(a, color="red")\n```')).toBeUndefined()
  store.edit(id, 'newer()')
  expect(resultDraft(store, scope, plot, 'a').text).toContain('dawn-run:')
  expect(store.current('s')?.text).toBe('newer()')
})

it('only replays the same data references with literal style arguments', () => {
  expect(plotSignature('plot(x, y, col="red")', 'R')).toBe('x,y')
  expect(plotSignature('plot(y, x)', 'R')).not.toBe('x,y')
  expect(plotSignature('plt.plot(x, color="blue")\nplt.show()', 'python')).toBe('x')
  for (const code of ['plot(x); unlink(file)', 'plot(read.csv(path))', 'plot(x, col=f())',
    'plot(x, file="a")', 'plot(x)\nplot(y)', 'plot(x, col="red" + y + "blue")'])
    expect(plotSignature(code, 'R')).toBeUndefined()
  expect(plotSignature('plt.plot(x)\nplt.savefig("out")','python')).toBeUndefined()
})

it('resolves a recent figure only in the active, unchanged document with a single current plot', async () => {
  const scope = { kind: 'native' as const, sessionId: 's', key: 's', owner: { sessionId: 's' }, label: 's' }
  const plot = { ...cell, code: 'plt.plot(x)', outputs: cell.outputs.slice(0, 1) }
  const store = createCodeEditorStore({ run: async () => ({ cellId: plot.id }), save: vi.fn(), read: vi.fn() })
  const id = store.openSource(scope, 'a', plot.code, 'python')
  await store.run(id)
  const links = {scope, store, outputs:outputIndex([plot]), cells:[plot], current:()=>true,
    ask:vi.fn(), show:vi.fn()}
  const change = '把刚才那张图改成蓝色'
  expect(recentPlotMessage(links,'普通对话')).toBeUndefined()
  for (const instruction of ['怎么修改上一张图？','不要修改上一张图','Explain the last plot']) {
    expect(recentPlotMessage(links,instruction)).toContain('dawn-run:')
  }
  expect(store.$editRequests.get()).toHaveLength(0)
  expect(recentPlotMessage(links,change)).toContain('dawn-script-edit:')
  expect(recentPlotMessage({...links,current:()=>false},change)).toBe(change)
  expect(recentPlotMessage({...links,cells:[cell],outputs:outputIndex([cell])},change)).toBe(change)
  store.edit(id,'plt.plot(y)')
  expect(recentPlotMessage(links,change)).toBe(change)
  store.openSource(scope,'b',plot.code,'python')
  expect(recentPlotMessage(links,change)).toBe(change)
})

it('ties automatic redraw to one explicit, current execution and keeps questions read-only', async () => {
  const scope = { kind: 'native' as const, sessionId: 's', key: 's', owner: { sessionId: 's' }, label: 's' }
  const plot = { ...cell, code: 'plt.plot(x)', outputs: cell.outputs.slice(0, 1) }
  const store = createCodeEditorStore({ run: async () => ({ cellId: plot.id }), save: vi.fn(), read: vi.fn() })
  const id = store.openSource(scope, 'a', plot.code, 'python')
  await store.run(id)
  expect(resultDraft(store, scope, plot, 'a', 'explain').text).toContain('dawn-run:')
  expect(store.$editRequests.get()).toHaveLength(0)
  resultDraft(store, scope, plot, 'a')
  expect(store.$editRequests.get()[0]?.redrawCellId).toBeUndefined()
  resultDraft(store, scope, plot, 'a', 'redraw')
  expect(store.$editRequests.get()[0]?.redrawCellId).toBe(plot.id)
  const pending = withPlot('改颜色', { label: 'analysis.py', action: '调整并自动重绘', context: store.$editRequests.get()[0]!.prompt })
  expect(store.prepareLinkedEdit(scope.key, pending)).toBe(pending)
  resultDraft(store, scope, { ...plot, outputs: cell.outputs }, 'b', 'redraw')
  expect(() => store.prepareLinkedEdit(scope.key, pending)).toThrow(/附件已失效/)
  expect(store.$editRequests.get()[0]?.redrawCellId).toBeUndefined()
})

it('keeps plot attachments separate across conversations and preserves the exact code on send', () => {
  const item = { label: '分析 1.R', action: '调整绘图代码', context: 'plot(x)\n<!-- dawn-script-edit:abc -->' }
  setPlotAttachment('a', item)
  setPlotAttachment('b', { ...item, label: 'B.R' })
  const text = withPlot('改颜色', item)
  expect(splitPlot(text)).toEqual({ instruction: '改颜色', label: item.label, context: item.context })
  expect(splitPlot(text + ' extra')).toBeUndefined()
  expect(splitPlot(withPlot('', item))?.instruction).toBe(item.action)
  setPlotAttachment('a')
  expect($plotAttachments.get()).toEqual({ b: { ...item, label: 'B.R' } })
  setPlotAttachment('b')
})

it('prioritizes exact data names and referenced late columns in large environments', () => {
  for (const language of ['R', 'python'] as const) {
    const rows = Array.from({ length: 200 }, (_, i) => ({
      name: 'df' + i, type: language === 'R' ? 'data.frame' : 'DataFrame',
      preview: 'private', previewTruncated: false,
      members: [...Array.from({length:20}, (_, col) => 'field_' + col), 'biomass_' + i],
    }))
    const summary = environmentSummary(rows, language, '用df199和 biomass_188 分析', [])
    const parsed = JSON.parse(summary.split('\n')[1]!)
    expect(parsed.variables[0].name).toBe('df199')
    expect(parsed.variables[1].name).toBe('df188')
    expect(parsed.variables[1].columns).toContain('biomass_188')
    expect(parsed.variables[1].columns).toHaveLength(12)
    expect(summary).not.toContain('private')
  }
})

it('keeps scatter distinct from line plots and rejects changed data or executable styles', () => {
  const original = plotSignature('plt.scatter(x,y,color="blue")', 'python')
  expect(original).toBeTruthy()
  expect(plotSignature('plt.scatter(x, y, s=25, alpha=0.5)\nplt.show()', 'python')).toBe(original)
  expect(plotSignature('plt.plot(x,y)', 'python')).not.toBe(original)
  expect(plotSignature('plt.scatter(y,x)', 'python')).not.toBe(original)
  for (const script of ['plt.scatter(x)', 'plt.scatter(x,y,s=get_size())','plt.scatter(x,y,c=prices)',
    'plt.scatter(x,y,s=20,s=40)', 'plt.scatter(x,y,color="blue"); save()'])
    expect(plotSignature(script, 'python')).toBeUndefined()
})

import { runtimeWarnings } from '../../src/ui/code-analysis.js'

it('only flags matching completed runs, joins split stderr and ignores stdout', () => {
  const doc = { language: 'python' as const, text: cell.code,
    lastRun: { language: 'python' as const, cellId: cell.id, snapshot: cell.code, code: cell.code, selection: false } }
  const outputs = ['glm.fit: algorithm did not con', 'verge\n', 'Removed 3 rows containing missing values\n',
    'NaNs produced\nNaNs produced\n'].map((text, i) => ({
      ...cell.outputs[0]!, id: String(i), output: { kind: 'stream', stream: 'stderr', text } as const,
    }))
  const run = { ...cell, outputs }
  const hints = runtimeWarnings(doc, run)
  expect(hints).toHaveLength(3)
  expect(hints.join()).toMatch(/未收敛/)
  expect(hints.join()).toMatch(/缺失/)
  expect(hints.join()).toMatch(/数值异常/)
  expect(runtimeWarnings({ ...doc, text: 'changed' }, run)).toEqual([])
  for (const change of [{ id: 'two' }, { language: 'R' }, { code: 'other' }, { status: 'running' }, { orphan: true }] as const)
    expect(runtimeWarnings(doc, { ...run, ...change })).toEqual([])
  expect(runtimeWarnings(doc, { ...run, outputs: outputs.map(o => ({ ...o, output: { ...o.output, stream: 'stdout' } })) })).toEqual([])
})

it('ranks explicit questions above selection and draft without sending raw code or data', () => {
  const rows = ['a','df.1','df.10','train','model'].map(name => ({
    name, type:'data.frame', preview:'private row', previewTruncated:false,
    members:[...Array.from({length:20},(_,i)=>'v'+i),'biomass'],
  }))
  const text = 'train$biomass\nmodel\n# confidential'
  const summary = environmentSummary(rows, 'R', '请用df.10', [], {
    language:'R', text, selection:{from:14,to:19,text:'model'},
  })
  const data = JSON.parse(summary.split('\n')[1]!)
  expect(data.variables.slice(0,3).map((v:{name:string})=>v.name)).toEqual(['df.10','model','train'])
  expect(data.variables[0].columns).toContain('biomass')
  expect(summary).not.toMatch(/private row|confidential/)
})

import { comparisonPair } from '../../src/ui/code-comparison.js'
it('pairs only the same document and execution scope, excluding stale and interrupted cells', () => {
  const run = {id:'a', label:'a', snapshot:'x', code:'x', language:'python' as const,
    at:1, selection:true, firstLine:1, from:0, cellId:'a'}
  const prev = {...run,cellId:'b'}
  const a = {...cell, id:'a', code:'x'}, b = {...a, id:'b'}
  expect(comparisonPair([run,prev],[a,b],run)?.[0].cell.id).toBe('b')
  for (const change of [{id:'other'}, {from:5}, {selection:false}, {firstLine:4}, {code:'z'}])
    expect(comparisonPair([run,{...prev,...change}],[a,b],run)).toBeUndefined()
  expect(comparisonPair([run,prev],[a,{...b,interrupted:true}],run)).toBeUndefined()
})
