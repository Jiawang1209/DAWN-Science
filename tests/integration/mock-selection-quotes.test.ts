import { it, expect } from 'vitest'
// @ts-expect-error shared mock server is JavaScript
import { startMockInferenceServer } from '../../scripts/mock-inference-server.mjs'
it('makes quote context inspectable through the shared dev and e2e inference mock', async () => {
  const server = await startMockInferenceServer()
  try {
    const selected = '引用（来源：终端 1）：\n> QUOTED_SAMPLE\n\n解释这段'
    const response = await fetch(server.url + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'deepseek-flash', stream: false, messages: [{ role: 'user', content: selected }] }) })
    const result = await response.json()
    expect(result.choices[0].message.content).toContain('QUOTED_SAMPLE')
    expect(result.choices[0].message.content).toContain('解释这段')
  } finally { await server.close() }
})
