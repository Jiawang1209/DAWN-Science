import { z } from "zod"

// Explicit choices only. A missing role resolves against its owning session,
// never a global default or a model suggested in the generated markdown.
const identity = z.string().min(1).max(512).refine(s => s === s.trim() && !/[\r\n\u0000]/.test(s))
export const RoleModelSchema = z.object({ provider: identity, model: identity }).strict()
export type RoleModel = z.infer<typeof RoleModelSchema>
export const RoleModelsSchema = z.object({
  orchestrator: RoleModelSchema.optional(),
  planner: RoleModelSchema.optional(),
  worker: RoleModelSchema.optional(),
  reviewer: RoleModelSchema.optional(),
}).strict()
export type RoleModels = z.infer<typeof RoleModelsSchema>

/** Host receipt. No prompts, file contents, authority, or model-supplied identity. */
export const PlannerReceiptSchema = z.object({
  id: z.string().min(1),
  role: z.literal("planner"),
  mode: z.literal("four-role").optional(),
  roleModels: RoleModelsSchema.optional(),
  provider: z.string().min(1),
  model: z.string().min(1),
  startedAt: z.int().nonnegative(),
  submittedAt: z.int().nonnegative(),
  priorPlanId: z.string().min(1).optional(),
  reads: z.array(z.object({ tool: z.string().min(1), toolCallId: z.string().min(1) }).strict()),
}).strict()

export type PlannerReceipt = z.infer<typeof PlannerReceiptSchema>
