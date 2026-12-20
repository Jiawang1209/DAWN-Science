import { z } from 'zod'

export const Objective = z.string().trim().min(1).max(4000)
export const Checklist = z
  .array(
    z
      .object({
        content: z.string().trim().min(1).max(400),
        status: z.enum(['pending', 'in_progress', 'completed']),
      })
      .strict(),
  )
  .max(100)

export const SessionProgressSchema = z
  .object({
    todos: Checklist,
    planningStage: z.enum(['reviewing', 'incorporating']).optional(),
    preparingChecklist: z.literal(true).optional(),
    running: z.boolean(),
    goal: z
      .object({
        revision: z.number().int().positive(),
        objective: Objective,
        phase: z.enum(['active', 'paused', 'blocked', 'complete']),
        review: z.enum(['checking', 'repair']).optional(),
        round: z.number().int().positive(),
        note: z.string().max(1000),
      })
      .strict()
      .optional(),
    version: z.number().int().nonnegative(),
  })
  .strict()
export type SessionProgress = z.infer<typeof SessionProgressSchema>
export const GoalChangeSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('edit'), objective: Objective, revision: z.number().int().positive() }).strict(),
  z.object({ action: z.enum(['pause', 'resume', 'clear']), revision: z.number().int().positive() }).strict(),
])
export type GoalChange = z.infer<typeof GoalChangeSchema>
export type GoalCommand =
  | GoalChange
  | { action: 'start'; objective: string }
  | { action: 'advance'; revision: number }
export const GoalReport = z
  .object({
    action: z.enum(['continue', 'blocked', 'complete']),
    note: z.string().trim().min(1).max(1000),
  })
  .strict()
export function goalInput(text: string) {
  return /^\/goal(?:\s|$)/u.test(text.trim()) ? text.trim().slice(5).trim() : undefined
}
