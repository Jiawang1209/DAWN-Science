/** Immutable link; live execution and receipts remain in the existing Team records. */
import {z} from 'zod'
import {FileVersionsSchema} from './file-versions.js'
const ReviewBranchSchema=z.object({
 checkTaskId:z.string().min(1),analyzeTaskId:z.string().min(1),reviewTaskId:z.string().min(1),
}).strict()
export type ReviewBranch=z.infer<typeof ReviewBranchSchema>
export const ApprovedPlanBindingSchema=z.object({
 version:z.literal(1),owner:z.string().min(1),planId:z.string().min(1),planVersion:z.number().int().positive(),
 markdownHash:z.string().regex(/^[a-f0-9]{64}$/),teamId:z.string().regex(/^plan_[a-f0-9]{24}$/),externalInputs:FileVersionsSchema,
 reviewCycle:ReviewBranchSchema.extend({
   version:z.literal(1),maxRevisions:z.number().int().min(0).max(2),
   additional:z.array(ReviewBranchSchema).length(1).optional(),
 }).strict().optional(),
 tasks:z.array(z.object({planTaskId:z.string().min(1),taskId:z.string().min(1),memberName:z.string().min(1),review:z.boolean().optional()}).strict()).min(1).max(8),
}).strict().superRefine(({reviewCycle:c,tasks},ctx)=>{
 if(!c)return
 const branches=[c,...c.additional??[]]
 const ids=branches.flatMap(b=>[b.checkTaskId,b.analyzeTaskId,b.reviewTaskId])
 const all=[...ids,...branches.flatMap(b=>Array.from({length:c.maxRevisions},(_,i)=>
   [b.analyzeTaskId+'_r'+(i+1),b.reviewTaskId+'_r'+(i+1)]).flat())]
 if(tasks.length!==ids.length||new Set(all).size!==all.length||
    ids.some((id,i)=>!tasks.some(t=>t.taskId===id&&!!t.review===(i%3===2)))||
    new Set(tasks.map(t=>t.planTaskId)).size!==tasks.length||new Set(tasks.map(t=>t.memberName)).size!==tasks.length)
  ctx.addIssue({code:'custom',message:'科研修正任务与批准绑定不一致'})
})
export type ApprovedPlanBinding=z.infer<typeof ApprovedPlanBindingSchema>
