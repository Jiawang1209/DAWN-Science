import {z} from 'zod'
import {PdfDocumentRefSchema,PdfRectSchema} from './pdf-reading.js'
export const PdfPassageSchema=z.object({page:z.number().int().min(1).max(100000),text:z.string().min(1).max(12000),textOrigin:z.literal('ocr').optional(),confidence:z.number().min(0).max(1).nullable().optional(),rect:PdfRectSchema}).strict()
export type PdfPassage=z.infer<typeof PdfPassageSchema>
export const PdfTranslationSchema=z.object({key:z.string().regex(/^[a-f0-9]{64}$/),page:z.number().int().positive(),source:z.string().max(12000),textOrigin:z.literal('ocr').optional(),confidence:z.number().min(0).max(1).nullable().optional(),rect:PdfRectSchema,text:z.string().min(1).max(32000),model:z.string().max(1000),language:z.string().max(32),cached:z.boolean()}).strict()
export type PdfTranslation=z.infer<typeof PdfTranslationSchema>
export const PdfLibraryEntrySchema=z.object({id:z.string().regex(/^[a-f0-9]{64}$/),document:PdfDocumentRefSchema,title:z.string().min(1).max(500),doi:z.string().max(300).optional(),tags:z.array(z.string().min(1).max(60)).max(20),status:z.enum(['unread','reading','read']),totalPages:z.number().int().positive(),indexedPages:z.number().int().nonnegative(),addedAt:z.number(),updatedAt:z.number()}).strict()
export type PdfLibraryEntry=z.infer<typeof PdfLibraryEntrySchema>
const owner=z.object({sessionId:z.string().min(1).max(200)})
const documentOwner=owner.extend({document:PdfDocumentRefSchema})
export const PdfLibraryHitSchema=z.object({id:z.string(),document:PdfDocumentRefSchema,title:z.string(),page:z.number().int().positive(),text:z.string().max(1000),stale:z.boolean().optional()}).strict()
export type PdfLibraryHit=z.infer<typeof PdfLibraryHitSchema>
export const pdfResearchOperations={
 getPdfTranslations:{request:documentOwner.strict(),response:z.object({model:z.string().optional(),records:z.array(PdfTranslationSchema).max(10000)}).strict(),mutating:false},
 translatePdfPassage:{request:documentOwner.extend({jobId:z.uuid(),passage:PdfPassageSchema}).strict(),response:PdfTranslationSchema,mutating:true},
 cancelPdfResearch:{request:owner.extend({jobId:z.uuid()}).strict(),response:z.object({}).strict(),mutating:true},
 collectPdfLibrary:{request:documentOwner.extend({jobId:z.uuid()}).strict(),response:PdfLibraryEntrySchema,mutating:true},
 listPdfLibrary:{request:owner.strict(),response:z.object({entries:z.array(PdfLibraryEntrySchema).max(1000)}).strict(),mutating:false},
 updatePdfLibrary:{request:owner.extend({id:z.string().regex(/^[a-f0-9]{64}$/),title:z.string().min(1).max(500),tags:z.array(z.string().min(1).max(60)).max(20),status:z.enum(['unread','reading','read'])}).strict(),response:PdfLibraryEntrySchema,mutating:true},
 removePdfLibrary:{request:owner.extend({id:z.string().regex(/^[a-f0-9]{64}$/)}).strict(),response:z.object({}).strict(),mutating:true},
 searchPdfLibrary:{request:owner.extend({query:z.string().min(1).max(300),limit:z.number().int().min(1).max(50).default(20)}).strict(),response:z.object({hits:z.array(PdfLibraryHitSchema).max(50)}).strict(),mutating:false},
 exportPdfReading:{request:documentOwner.strict(),response:z.object({paths:z.array(z.string()),annotations:z.number().int().nonnegative()}).strict(),mutating:true},
 exportPdfTranslation:{request:documentOwner.extend({format:z.enum(['markdown','docx']).optional()}).strict(),response:z.object({path:z.string()}).strict(),mutating:true},
} as const
