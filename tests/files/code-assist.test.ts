import { expect, it } from 'vitest'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { analyzeCode } from '../../src/files/code-assist.js'
const q = {
  sessionId: 's',
  path: 'demo.py',
  language: 'python' as const,
  text: 'from helper import scale\nscale(2)',
  line: 2,
  column: 2,
}
it('refuses paths outside the workspace', async () => {
  await expect(analyzeCode(tmpdir(), { ...q, path: '../outer.py' }, undefined)).rejects.toThrow('outside')
})
it.runIf(process.env.TEST_JEDI)(
  'resolves local references and produces rename edits without writing files',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'editor-'))
    try {
      await writeFile(join(root, 'helper.py'), 'def scale(value):\n    return value * 3\n')
      await writeFile(join(root, 'demo.py'), q.text)
      const data = await analyzeCode(root, { ...q, rename: 'resize' }, process.env.TEST_JEDI)
      expect(data.definitions[0]?.path).toMatch(/helper.py$/)
      expect(data.edits).toHaveLength(2)
      expect((await analyzeCode(root, { ...q, column: 6 }, process.env.TEST_JEDI)).signature).toContain('value')
    } finally {
      await rm(root, { recursive: true })
    }
  },
  30000,
)
it.runIf(process.env.TEST_R)('parses R without evaluating source', async () => {
  const r = {
    ...q,
    path: 'demo.R',
    language: 'R' as const,
    text: 'scale <- function(v) v * 3\nscale(2)\nstop("not run")',
  }
  expect((await analyzeCode(tmpdir(), r, process.env.TEST_R)).definitions).toHaveLength(1)
  expect((await analyzeCode(tmpdir(), { ...r, text: 'x = )' }, process.env.TEST_R)).issues[0]?.line).toBe(1)
})
it.runIf(process.env.TEST_JEDI && process.env.TEST_LSP)('queries Pyright over stdio',async()=>{
 const root=await mkdtemp(join(tmpdir(),'editor-'))
 try{
 await writeFile(join(root,'helper.py'),'def scale(value):\n    return value * 3\n')
 const data=await analyzeCode(root,{...q,lsp:true},process.env.TEST_JEDI)
 expect(data.definitions[0]?.path).toMatch(/helper.py$/)
 }finally{await rm(root,{recursive:true})}
},20000)
