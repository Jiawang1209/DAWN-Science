import { expect, it } from 'vitest'
import { objectCode, question } from '../../src/ui/code-object-actions.js'

const sample = {
  name: 'site "West"\n#',
  type: 'DataFrame',
  preview: 'secret sample',
  previewTruncated: false,
  members: Array.from({ length: 20 }, (_, i) => 'column' + i),
}

it('only puts bounded schema metadata into the variable draft', () => {
  const text = question(sample,'python','explain')
  expect(text).toContain('column11')
  expect(text).not.toContain('column12')
  expect(text).not.toContain('secret sample')
  expect(text).toContain(JSON.stringify(sample.name))
  expect(question({ ...sample, type:'dict' },'python','explain')).not.toContain('column0')
})

it('keeps unusual object names inside literal keys and avoids overwriting existing exports', () => {
  for (const language of ['python','R'] as const) {
    const code = objectCode(sample,language,'remove')
    expect(code).toContain(JSON.stringify(sample.name))
    expect(code.split('\n')).toHaveLength(1)
    expect(objectCode(sample,language,'export')).toContain(language==='R'?'file.exists':'mode="x"')
  }
})
