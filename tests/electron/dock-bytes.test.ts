import { expect, it } from 'vitest'
import { receiveDockBytes, sendDockBytes } from '../../src/protocol/dock-bytes.js'
import type { DockDocument } from '../../src/protocol/literature-window.js'

function document(bytes: number[]): DockDocument {
  return {
    paper: {
      id: 'current',
      title: 'Field',
      authors: '',
      year: '',
      doi: '',
      abstract: '',
      tags: [],
      pages: [],
      hasPdf: true,
      createdAt: 42,
      modified: 42,
    },
    marks: [],
    pdf: new Uint8Array(bytes),
  }
}

it('releases the sender only after its private bytes are copied across worlds', async () => {
  const doc = document([37, 80, 68, 70])
  const received = await receiveDockBytes(async (accept) => {
    const message = sendDockBytes(doc, (bytes) => accept(structuredClone(bytes)))
    expect(doc.pdf.byteLength).toBe(0)
    expect(message.pdf.byteLength).toBe(0)
    return structuredClone(message)
  })
  expect(received.pdf).toEqual(new Uint8Array([37, 80, 68, 70]))
  expect(received.paper.id).toBe('current')
})

it('keeps text-only and legacy reads intact and propagates an interrupted transfer', async () => {
  const legacy = document([1])
  expect(sendDockBytes(legacy)).toBe(legacy)
  expect(legacy.pdf.byteLength).toBe(1)
  const text = document([])
  expect(await receiveDockBytes(async (accept) => sendDockBytes(text, accept))).toBe(text)
  expect(() =>
    sendDockBytes(legacy, () => {
      throw Error('closed')
    }),
  ).toThrow('closed')
  expect(legacy.pdf.byteLength).toBe(0)
})

it('overlapping reads cannot replace each other’s bytes', async () => {
  const ready = Promise.withResolvers<void>()
  const slow = receiveDockBytes(async (accept) => {
    const msg = sendDockBytes(document([1]), (bytes) => accept(structuredClone(bytes)))
    await ready.promise
    return msg
  })
  const fast = await receiveDockBytes(async (accept) =>
    sendDockBytes(document([2]), (bytes) => accept(structuredClone(bytes))),
  )
  ready.resolve()
  expect((await slow).pdf[0]).toBe(1)
  expect(fast.pdf[0]).toBe(2)
})
