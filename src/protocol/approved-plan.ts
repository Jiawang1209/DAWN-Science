/** Immutable link; live execution and receipts remain in the existing Team records. */
import {z} from 'zod'
import {FileVersionsSchema} from './file-versions.js'
export const ApprovedPlanBindingSchema=z.object({
 version:z.literal(1),owner:z.string().min(1),planId:z.string().min(1),planVersion:z.number().int().positive(),
 markdownHash:z.string().regex(/^[a-f0-9]{64}$/),teamId:z.string().regex(/^plan_[a-f0-9]{24}$/),externalInputs:FileVersionsSchema,
 reviewCycle:z.object({
   version:z.literal(1),checkTaskId:z.string().min(1),analyzeTaskId:z.string().min(1),
   reviewTaskId:z.string().min(1),maxRevisions:z.number().int().min(0).max(2),
 }).strict().optional(),
 tasks:z.array(z.object({planTaskId:z.string().min(1),taskId:z.string().min(1),memberName:z.string().min(1),review:z.boolean().optional()}).strict()).min(1).max(8),
}).strict().superRefine(({reviewCycle:c,tasks},ctx)=>{
 if(!c)return
 const ids=[c.checkTaskId,c.analyzeTaskId,c.reviewTaskId]
 if(tasks.length!==3||new Set(ids).size!==3||ids.some((id,i)=>tasks[i]?.taskId!==id||!!tasks[i]?.review!==(i===2))||new Set(tasks.map(t=>t.memberName)).size!==3)
  ctx.addIssue({code:'custom',message:'科研修正任务与批准绑定不一致'})
})
export type ApprovedPlanBinding=z.infer<typeof ApprovedPlanBindingSchema>
