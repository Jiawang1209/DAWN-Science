import { it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { SelectionQuoteSchema, formatSelectionQuotes } from '../../src/protocol/selection-quotes.js'
import { OPERATIONS } from '../../src/protocol/operations.js'
it('validates bounded strict selection sources and serializes every line without truncation', () => {
  const q = { id: randomUUID(), text: 'one\n\ntwo', source: { kind: 'terminal' as const, label: '终端 <plain>' } }
  expect(SelectionQuoteSchema.parse(q)).toEqual(q)
  expect(formatSelectionQuotes([q], '解释')).toBe('引用（来源：终端 <plain>）：\n> one\n> \n> two\n\n解释')
  expect(formatSelectionQuotes([], '原文')).toBe('原文')
  for (const bad of [{ ...q, id: 'bad' }, { ...q, text: '' }, { ...q, text: 'x'.repeat(20001) }, { ...q, unknown: 1 }, { ...q, source: { ...q.source, html: '<b>' } }, { ...q, source: { ...q.source, label: 'x'.repeat(201) } }]) expect(SelectionQuoteSchema.safeParse(bad).success).toBe(false)
  expect(formatSelectionQuotes([{ ...q, text: '汉'.repeat(20000) }], '问').length).toBeGreaterThan(20000)
})
it('exposes strict scoped quote operations', () => {
  expect(OPERATIONS.getTerminalAgentQuotes.mutating).toBe(false)
  expect(OPERATIONS.updateTerminalAgentQuotes.mutating).toBe(true)
  expect(OPERATIONS.updateTerminalAgentQuotes.request.safeParse({ terminalId: 't', sessionId: 's', action: 'remove', quoteId: randomUUID(), other: true }).success).toBe(false)
})
