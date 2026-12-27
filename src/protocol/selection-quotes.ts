import {PdfLocationSchema,pdfReferenceUrl} from './pdf-reading.js'
import { z } from 'zod'

/** Selected context is plain text; render source labels as text, never HTML. */
export const SelectionQuoteSchema = z.object({
  id: z.uuid(), text: z.string().min(1).max(20000),
  source: z.object({
    kind: z.enum(['conversation', 'terminal', 'pdf', 'literature']), label: z.string().min(1).max(200),
    pdf: PdfLocationSchema.optional(),
    literature: z.object({ dockKey: z.string().regex(/^[a-f0-9]{12}$/).optional(), paperId: z.string().min(1).max(512), page: z.number().int().nonnegative().max(100_000) }).strict().optional(),
    sessionId: z.string().min(1).optional(), itemId: z.string().min(1).optional(), terminalId: z.string().min(1).optional(),
  }).strict().refine(source => (source.kind === 'pdf') === !!source.pdf && (source.kind === 'literature') === !!source.literature),
}).strict()
export type SelectionQuote = z.infer<typeof SelectionQuoteSchema>

export function formatSelectionQuotes(quotes: readonly SelectionQuote[], instruction: string): string {
  if (!quotes.length) return instruction
  return quotes.map(q => `引用（来源：${q.source.label}）：\n${(q.source.pdf?.textOrigin==='ocr'?'[OCR recognition; verify against the page image]\n'+q.text:q.text).split(/\r\n|\n|\r/).map(line => `> ${line}`).join('\n')}${q.source.pdf ? '\n[PDF p.' + q.source.pdf.page + '](' + pdfReferenceUrl(q.source.pdf.region?q.source.pdf:{...q.source.pdf,quote:q.text}) + ')' : ''}`).join('\n\n') + '\n\n' + instruction
}

export const TerminalQuotesSchema = z.object({
  sessionId: z.string().min(1).optional(), revision: z.number().int().nonnegative(),
  pending: z.array(SelectionQuoteSchema).max(5).optional(),
}).strict()
export const TerminalQuoteUpdateSchema = z.discriminatedUnion('action', [
  z.object({ terminalId: z.string().min(1), sessionId: z.string().min(1), action: z.literal('add'), quote: SelectionQuoteSchema }).strict(),
  z.object({ terminalId: z.string().min(1), sessionId: z.string().min(1), action: z.literal('remove'), quoteId: z.uuid() }).strict(),
])
export type TerminalQuoteUpdate = z.infer<typeof TerminalQuoteUpdateSchema>
