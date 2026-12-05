import { z } from 'zod'

/** Selected context is plain text; render source labels as text, never HTML. */
export const SelectionQuoteSchema = z.object({
  id: z.uuid(), text: z.string().min(1).max(20000),
  source: z.object({
    kind: z.enum(['conversation', 'terminal']), label: z.string().min(1).max(200),
    sessionId: z.string().min(1).optional(), itemId: z.string().min(1).optional(), terminalId: z.string().min(1).optional(),
  }).strict(),
}).strict()
export type SelectionQuote = z.infer<typeof SelectionQuoteSchema>

export function formatSelectionQuotes(quotes: readonly SelectionQuote[], instruction: string): string {
  if (!quotes.length) return instruction
  return quotes.map(q => `引用（来源：${q.source.label}）：\n${q.text.split(/\r\n|\n|\r/).map(line => `> ${line}`).join('\n')}`).join('\n\n') + '\n\n' + instruction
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
