import { SelectionQuoteSchema, formatSelectionQuotes, type SelectionQuote } from '../protocol/selection-quotes.js'

/** Context belongs to one authenticated connection and never enters PTY input. */
export class DesktopQuotes {
  private pending: SelectionQuote[] = []
  private revision = 0
  private sending = false
  private closed = false
  constructor(readonly sessionId: string) {}
  read(afterRevision?: number) {
    return { sessionId: this.sessionId, revision: this.revision,
      ...(afterRevision === this.revision ? {} : { pending: structuredClone(this.pending) }) }
  }
  private editable() { if (this.closed) throw new Error('终端 Agent 已退出，请重新进入 DAWN 模式') }
  add(input: SelectionQuote) {
    this.editable()
    const quote = SelectionQuoteSchema.parse(input)
    const sameSource = (a: SelectionQuote['source'], b: SelectionQuote['source']) => a.kind === b.kind && a.label === b.label && a.sessionId === b.sessionId && a.itemId === b.itemId && a.terminalId === b.terminalId
    if (this.pending.some(q => q.text === quote.text && sameSource(q.source, quote.source))) return this.read()
    if (this.pending.some(q => q.id === quote.id)) throw new Error('引用标识已存在，请重新选择')
    if (this.pending.length >= 5) throw new Error('一次最多引用 5 段文字')
    if (Buffer.byteLength(JSON.stringify([...this.pending, quote])) > 512 * 1024) throw new Error('引用内容超过 512 KB，请缩小选择范围')
    this.pending.push(quote); this.revision++; return this.read()
  }
  remove(id: string) {
    this.editable()
    const rest = this.pending.filter(q => q.id !== id)
    if (rest.length !== this.pending.length) { this.pending = rest; this.revision++ }
    return this.read()
  }
  async send(input: Record<string, unknown>, deliver: (input: Record<string, unknown>) => Promise<unknown>) {
    this.editable()
    if (input.as !== 'user') return deliver(input)
    if (this.sending) throw new Error('引用正在发送，请稍后再试')
    if (typeof input.data !== 'string') throw new Error('消息正文必须是文字')
    this.sending = true
    const batch = [...this.pending]
    try {
      const result = await deliver({ ...input, data: formatSelectionQuotes(batch, input.data) })
      // A removed ID may have been reused during delivery; consume the exact staged objects.
      const consumed = new Set(batch)
      const rest = this.pending.filter(q => !consumed.has(q))
      if (rest.length !== this.pending.length) { this.pending = rest; this.revision++ }
      return result
    } finally { this.sending = false }
  }
  close() { this.closed = true; this.pending = []; this.revision++ }
}
