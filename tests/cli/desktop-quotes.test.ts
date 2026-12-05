import { it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { DesktopQuotes } from '../../src/cli/desktop-quotes.js'
const quote = (text = '选中') => ({ id: randomUUID(), text, source: { kind: 'terminal' as const, label: '终端', terminalId: 't' } })
it('bounds pending context, deduplicates by source and text, and supports revision reads', () => {
  const q = new DesktopQuotes('s'), first = quote()
  q.add(first); q.add({ ...first, id: randomUUID() })
  expect(q.read().pending).toHaveLength(1)
  expect(q.read(q.read().revision)).not.toHaveProperty('pending')
  for (let i = 1; i < 5; i++) q.add(quote('汉'.repeat(19999) + i))
  expect(q.read().pending).toHaveLength(5)
  expect(() => q.add(quote('six'))).toThrow(/5/)
  expect(() => new DesktopQuotes('s').add(quote('x'.repeat(20001)))).toThrow()
  expect(Buffer.byteLength(JSON.stringify(q.read()))).toBeLessThan(410000)
  q.remove(first.id); expect(q.read().pending).toHaveLength(4)
})
it('snapshots sends, preserves concurrent adds, blocks duplicate consumption and retains failed sends', async () => {
  const q = new DesktopQuotes('s'), a = quote('first'), b = quote('second')
  q.add(a)
  let resolve!: (v: unknown) => void
  const send = q.send({ as: 'user', data: 'question' }, async input => { expect(input.data).toContain('> first\n\nquestion'); return new Promise(r => { resolve = r }) })
  q.add(b)
  await expect(q.send({ as: 'user', data: 'duplicate' }, async () => ({}))).rejects.toThrow()
  resolve({}); await send
  expect(q.read().pending).toEqual([b])
  await expect(q.send({ as: 'user', data: 'retry' }, async () => { throw new Error('failed') })).rejects.toThrow('failed')
  expect(q.read().pending).toEqual([b])
  await q.send({ as: 'agent', data: 'internal' }, async input => expect(input.data).toBe('internal'))
  expect(q.read().pending).toEqual([b])
  q.close(); expect(q.read().pending).toEqual([]); expect(() => q.add(a)).toThrow()
})
it('does not allow reused IDs or share mutable ownership with callers', () => {
  const q = new DesktopQuotes('s'), a = quote()
  q.add(a); a.text = 'changed'
  expect(q.read().pending?.[0]?.text).toBe('选中')
  expect(() => q.add({ ...a })).toThrow()
  q.read().pending![0]!.text = 'changed again'
  expect(q.read().pending?.[0]?.text).toBe('选中')
})
it('bounds identifier metadata bytes and avoids re-consuming replacements during an async send', async () => {
  const q = new DesktopQuotes('s'), a = quote('first'), b = quote('replacement')
  expect(() => q.add({ ...a, source: { ...a.source, terminalId: 'x'.repeat(512 * 1024) } })).toThrow(/512/)
  q.add(a)
  let resolve!: (v: unknown) => void
  const pending = q.send({ as: 'user', data: 'ask' }, async () => new Promise(r => { resolve = r }))
  q.remove(a.id); q.add(b)
  resolve({}); await pending
  expect(q.read().pending).toEqual([b])
  q.remove(a.id)
  expect(q.read().pending).toEqual([b])
})
it('preserves a newly staged replacement that reuses the in-flight quote ID', async () => {
  const q = new DesktopQuotes('s'), original = quote('sent original')
  q.add(original)
  let accept!: (value: unknown) => void
  const sending = q.send({ as: 'user', data: 'ask' }, async input => {
    expect(input.data).toContain('> sent original')
    return new Promise(resolve => { accept = resolve })
  })
  q.remove(original.id)
  const replacement = { ...original, text: 'not yet sent replacement' }
  q.add(replacement)
  accept({}); await sending
  expect(q.read().pending).toEqual([replacement])
})
