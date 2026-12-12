import { z } from 'zod'
const position = z
  .object({ path: z.string(), line: z.int().positive(), column: z.int().nonnegative(), label: z.string() })
  .strict()
export const assistInput = z
  .object({
    lsp:z.boolean().optional(),
    sessionId: z.string().min(1),
    language: z.enum(['python', 'R']),
    path: z.string().max(4096),
    text: z.string().max(300000),
    line: z.int().positive(),
    column: z.int().nonnegative(),
    rename: z
      .string()
      .regex(/^[\p{L}_][\p{L}\d_]*$/u)
      .max(128)
      .optional(),
  })
  .strict()
export const assistResult = z
  .object({
    engine: z.string(),
    docs: z.string(),
    signature: z.string(),
    names: z.array(z.string()).max(100),
    issues: z.array(position).max(100),
    definitions: z.array(position).max(100),
    references: z.array(position).max(200),
    edits: z.array(z.object({ path: z.string(), before: z.string(), after: z.string() }).strict()).max(10),
  })
  .strict()
export type AssistInput = z.infer<typeof assistInput>
export type AssistResult = z.infer<typeof assistResult>
export const debugInput=z.discriminatedUnion('action',[
 z.object({action:z.literal('start'),sessionId:z.string().min(1),ticket:z.string().uuid(),path:z.string().min(1),version:z.string().regex(/^[a-f0-9]{64}$/),breaks:z.array(z.int().positive()).max(100)}).strict(),
 z.object({action:z.enum(['state','continue','next','stepIn','stepOut','stop']),sessionId:z.string().min(1),ticket:z.string().uuid()}).strict()
])
export const debugResult=z.object({state:z.enum(['starting','running','paused','finished','failed']),frames:z.array(z.object({name:z.string(),path:z.string(),line:z.number()})),locals:z.array(z.object({name:z.string(),value:z.string()})),output:z.string()}).strict()
export type DebugInput=z.infer<typeof debugInput>
export type DebugResult=z.infer<typeof debugResult>
