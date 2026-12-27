import type { AcceptPdf, DockDocument, DockResult } from './literature-window.js'

// Electron contextBridge copies a typed array synchronously across isolated
// worlds. After the receiver has its own copy, retire the sender's *private*
// backing store immediately instead of waiting for the next major GC. This
// is only for fresh DB reads / received MessagePort transfers, never a cache.
export function sendDockBytes<T extends DockResult>(value: T, accept?: AcceptPdf): T {
  if (!accept || !value || !('pdf' in value) || !value.pdf.byteLength) return value
  const bytes = value.pdf
  try {
    accept(bytes)
  } finally {
    bytes.buffer.transfer(0)
  }
  return { ...value, pdf: new Uint8Array(0) }
}

export async function receiveDockBytes<T extends DockResult>(load: (accept: AcceptPdf) => Promise<T>): Promise<T> {
  let data: DockDocument['pdf'] | undefined
  const value = await load((pdf) => {
    data = pdf
  })
  // Text-only calls and clients without the callback keep the ordinary result.
  if (!data || !value || !('pdf' in value)) return value
  return { ...value, pdf: data }
}
