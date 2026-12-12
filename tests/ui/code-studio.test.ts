import { describe, expect, it, vi } from 'vitest'
import { EditorState } from '@codemirror/state'
import { codeLanguage } from '../../src/ui/code-editor-extensions.js'
import { delta } from '../../src/ui/code-experiments.js'
import { nearNames, executionRange, outline } from '../../src/ui/code-navigation.js'
import { acceptBlocks, projectRevisions } from '../../src/ui/code-revisions.js'
import { createCodeEditorStore } from '../../src/ui/state/code-editor.js'
import { OPERATIONS, 只读模式该拦 } from '../../src/protocol/operations.js'

const state = (language: string, doc: string, token: string) =>
  EditorState.create({ doc, selection: { anchor: doc.indexOf(token) }, extensions: codeLanguage(language) })

describe('script workspace', () => {
  it.each([
    ['python', 'def add(n):\n    return n + 1'],
    ['R', 'add <- function(n) {\n  return(n + 1)\n}'],
  ])('uses the enclosing %s function, section and line only', (language, fn) => {
    const code = 'x = 1\n# %% first\n' + fn + '\nprint(add(1))\n# %% end\nstop()'
    const s = state(language, code, 'return')
    expect(outline(s, language).map(v => v.name)).toEqual(['x', '# %% first', 'add', '# %% end'])
    expect(executionRange(s, language, 'function').text).toBe(fn)
    expect(executionRange(s, language, 'line').text).toBe(fn.split('\n')[1])
    expect(executionRange(s, language, 'section').text).toBe(fn + '\nprint(add(1))')
  })
  it('never falls back to a whole script for missing ranges', () => {
    const s = state('python', 'x = 2', 'x')
    expect(() => executionRange(s, 'python', 'function')).toThrow()
    expect(() => executionRange(s, 'python', 'section')).toThrow()
  })
  it('keeps selected edit blocks and line endings exactly', () => {
    const a = 'one\r\nkeep\r\nend', b = 'ONE\r\nkeep\r\nEND\r\n'
    expect(acceptBlocks(a, b, [0])).toBe('one\r\nkeep\r\nEND\r\n')
    expect(acceptBlocks(a, b, [3])).toBe('ONE\r\nkeep\r\nend')
    expect(acceptBlocks(a, b, [0, 3])).toBe(a)
  })
  it('prevents unknown or duplicate targets and commits nothing if any snapshot changed', () => {
    const store = createCodeEditorStore({ read: vi.fn(), save: vi.fn(), run: vi.fn() })
    const scope = { key: 's', owner: { sessionId: 's' }, label: 'test' }
    const docs = ['a', 'b'].map(name => {
      store.openSource(scope, name, name, 'R')
      return store.current('s')!
    })
    expect(() => projectRevisions('[{"id":2,"text":"x"}]', docs)).toThrow()
    expect(() => projectRevisions('[{"id":1,"text":"x"},{"id":1,"text":"y"}]', docs)).toThrow()
    const changes = projectRevisions('[{"id":0,"text":"x"},{"id":1,"text":"y"}]', docs)
    store.edit(docs[1]!.id, 'later')
    expect(() => store.applyBatch('s', docs, changes)).toThrow()
    expect(store.$documents.get()[docs[0]!.id]!.text).toBe('a')
    store.edit(docs[1]!.id, 'b')
    store.applyBatch('s', docs, changes)
    expect(store.current('s')!.text).toBe('y')
    expect(store.$versions.get()[docs[0]!.id]![0]!.text).toBe('a')
    expect(() => store.activate('another', docs[0]!.id)).toThrow()
  })
  it('limits inline context and rejects read-only model calls', () => {
    expect(只读模式该拦('suggestCode')).toBe(true)
    expect(OPERATIONS.suggestCode.request.safeParse({sessionId:'s',kind:'inline',context:'x'.repeat(16001)}).success).toBe(false)
  })
})

import { smartRange, syntaxProblems, fieldContext } from '../../src/ui/code-intelligence.js'
it.each([
  ['python','if True:\n    print(3)','print'],['python','result = (1 +\n    2)','2)'],
  ['R','data |>\n  subset(x > 0) |>\n  head()','subset'],['R','ggplot(x) +\n geom_point()','geom'],
  ['R','fit <- lm(\n  y ~ x + z,\n  data = df)','data ='],
])('runs one complete %s expression', (lang, code, at) => {
  const s = state(lang,'a=1\n'+code+'\n# next\nprint(999)',at)
  const result=smartRange(s,lang)
  expect(result.range.text).toBe(code)
  expect(s.sliceDoc(result.next)).toBe('print(999)')
})
it('flags malformed syntax and detects member contexts',()=>{
  for (const l of ['R','python']) expect(syntaxProblems(state(l,'x = (1','x'),l)).toHaveLength(1)
  for (const [l,code] of [['python','df["bio'],['R','df$bio']] as const)
    expect(fieldContext(state(l,code,'bio'),code.length,l)?.name).toBe('df')
})

import { identifiers, imports } from '../../src/ui/code-project.js'
import { callSignature,loneNames } from '../../src/ui/code-intelligence.js'
it.each([['python','x=1\nprint(x)\nobj.x\n"x" # x'],['R','x <- 1\nprint(x)\nobj$x\n"x" # x']])('filters %s occurrences', (language,text)=>{
  expect(identifiers(state(language,text,'print'),language).map(n=>n.name).filter(n=>n==='x')).toHaveLength(2)
})
it('suggests imports after future statements and shows parameters',()=>{
  const doc='from __future__ import annotations\npd.read_csv("x")'
  expect(imports(state('python',doc,'pd'),'python')).toContain('annotations\nimport pandas as pd\n')
  expect(callSignature(state('python','def f(a,b): pass\nf(1','1'),'python')).toBe('f(a,b)')
  expect(loneNames(state('python','print(unknown)','print'),'python')).toEqual([0])
})

import {auditScript} from '../../src/ui/code-analysis.js'
it('distinguishes reproducibility warnings and dependencies',()=>{
  expect(auditScript('import numpy as np\nnp.random.rand(3)\nopen("/data/file")','python')).toMatchObject({deps:['numpy'],notes:[expect.any(String),expect.any(String)]})
  expect(auditScript('library(sf)\nset.seed(7)\nrnorm(10)','R')).toEqual({deps:['sf'],notes:[]})
})

it('limits typo hints to nearby fields or valid variable names',()=>{
  const rows=[{name:'samples',members:['biomass','date','mass']}]
  expect(nearNames("KeyError: 'biomas'",rows)).toEqual(['biomass'])
  expect(nearNames("NameError: name 'biomas' is not defined",rows)).toEqual([])
  expect(nearNames("object ‘Samples’ not found",rows)).toEqual(['samples'])
})

it('only subtracts finite metrics on a shared evaluation split and data version',()=>{
  const a={title:'a',params:'',dataset:'v1',split:'test',metric:'RMSE',value:'0.1'}
  expect(delta({...a,value:'0.3'},a)).toBe(0.2)
  for(const patch of [{split:'train'},{dataset:'v2'},{metric:'MAE'},{value:''},{value:'NaN'}])expect(delta({...a,...patch},a)).toBeUndefined()
})

it('suggests column names for pandas and dplyr without mixing in unrelated objects', () => {
  const rows = [{name:'biomass2',members:['biomass','species']},{name:'biomas',members:['species']}]
  expect(nearNames("KeyError: \"['biomass1'] not in index\"",rows)).toEqual(['biomass'])
  expect(nearNames("Error: Column `specise` doesn't exist.",rows)).toEqual(['species'])
  expect(nearNames("KeyError: 'biomass1'",rows)).toEqual(['biomass'])
  expect(nearNames("Error: Column `species` doesn't exist.",rows)).toEqual([])
  expect(nearNames("Error: Column `specise` has 2 values.",rows)).toEqual([])
})
