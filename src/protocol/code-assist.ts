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
