import { z } from "zod"

/** Host receipt. No prompts, file contents, authority, or model-supplied identity. */
export const PlannerReceiptSchema = z.object({
  id: z.string().min(1),
  role: z.literal("planner"),
  mode: z.literal("four-role").optional(),
  provider: z.string().min(1),
  model: z.string().min(1),
  startedAt: z.int().nonnegative(),
  submittedAt: z.int().nonnegative(),
  priorPlanId: z.string().min(1).optional(),
  reads: z.array(z.object({ tool: z.string().min(1), toolCallId: z.string().min(1) }).strict()),
}).strict()

export type PlannerReceipt = z.infer<typeof PlannerReceiptSchema>
