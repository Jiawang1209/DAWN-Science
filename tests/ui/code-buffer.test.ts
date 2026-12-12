import { it, expect } from 'vitest'
import { EditorState } from '@codemirror/state'
import { codeLanguage } from '../../src/ui/code-editor-extensions.js'
import { selectionContext, updateBuffer } from '../../src/ui/code-buffer.js'
import { syntaxProblems } from '../../src/ui/code-intelligence.js'

it.each(['\n', '\r\n'])('preserves Unicode and multiple changes for %j', (separator) => {
  const text = ('样本 = "🌱"' + separator).repeat(5000)
  const before = EditorState.create({ doc: text, extensions: EditorState.lineSeparator.of(separator) })
  const tr = before.update({
    changes: [
      { from: 0, insert: '# 1' + separator },
      { from: 40, to: 42, insert: 'bb' },
      { from: before.doc.length, insert: 'x' },
    ],
  })
  expect(updateBuffer(text, tr.changes, tr.state)).toEqual(tr.state.sliceDoc())
})
it.each([10000, 100000])('measures identical serialized edits at %i lines', (lines) => {
  const source = 'x = 1 + 2\n'.repeat(lines)
  const state = EditorState.create({ doc: source, extensions: codeLanguage('python') })
  const pos = source.length / 2
  const payload = selectionContext(state, pos, pos + 9)
  expect(payload.prefix.length + payload.suffix.length).toBe(8000)
  const samples = [[], []] as [number[], number[]]
  for (let i = 0; i < 35; i++) {
    const tr = state.update({ changes: { from: pos, insert: String(i) } })
    const after = tr.state
    const output: string[] = []
    for (const fast of [i % 2 === 0, i % 2 !== 0]) {
      const start = performance.now()
      const text = fast ? updateBuffer(source, tr.changes, after) : after.sliceDoc()
      if (i >= 5) samples[Number(fast)]!.push(performance.now() - start)
      output.push(text)
    }
    expect(output[0] === output[1]).toBe(true)
  }
  const start = performance.now()
  syntaxProblems(state, 'python')
  const elapsed = performance.now() - start
  const [full, incremental] = samples.map((s) => s.sort((a, b) => a - b)[15])
  console.log(
    JSON.stringify({
      lines,
      full,
      incremental,
      syntaxMs: elapsed,
      analysis: source.length > 150000 ? 'skipped' : 'bounded',
      oldChars: source.length,
      contextChars: payload.prefix.length + payload.suffix.length + 9,
    }),
  )
})

import { vi } from 'vitest'
import { createCodeEditorStore } from '../../src/ui/state/code-editor.js'
it('shares concurrent metadata probes only in one scope and language, invalidating on execution', async () => {
  const variables = vi.fn(async () => ({ supported: true as const, variables: [] }))
  const store = createCodeEditorStore({
    read: vi.fn(),
    save: vi.fn(),
    variables,
    run: async () => ({ cellId: 'result' }),
  })
  const scope = { kind: 'native', key: 'w', sessionId: 's', owner: { sessionId: 's' }, label: 'local' }
  const id = store.openSource(scope, 'a', 'x=1', 'python')
  const other = store.openSource(scope, 'b', 'x<-1', 'R')
  const another = store.openSource(
    { ...scope, key: 'new', sessionId: 'new', owner: { sessionId: 'new' } },
    'c',
    'x=1',
    'python',
  )
  await Promise.all(Array.from({ length: 50 }, () => store.objects(id)))
  expect(variables).toHaveBeenCalledTimes(1)
  await store.objects(other)
  await store.objects(another)
  expect(variables).toHaveBeenCalledTimes(3)
  await store.run(id)
  await store.objects(id)
  expect(variables).toHaveBeenCalledTimes(4)
  expect(store.$runs.get()[0]?.snapshot).toBe('x=1')
})

it('caches field lookups by object name and drops every entry after a run', async () => {
  const variables = vi.fn(async () => ({supported:true as const,variables:[]}))
  const store = createCodeEditorStore({read:vi.fn(),save:vi.fn(),variables,run:async()=>({cellId:'result'})})
  const id = store.openSource({kind:'native', key:'a',label:'a',sessionId:'s',owner:{sessionId:'s'}},'code','print(7)','python')
  await Promise.all(['survey_200','survey_001','survey_200'].map(name=>store.objects(id,name)))
  expect(variables).toHaveBeenCalledTimes(2)
  expect(variables).toHaveBeenCalledWith('s','python',undefined,{symbol:'survey_200'})
  await store.run(id)
  await store.objects(id,'survey_200')
  expect(variables).toHaveBeenCalledTimes(3)
})
