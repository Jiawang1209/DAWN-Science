import {z} from 'zod'
import {PdfDocumentRefSchema,PdfRectSchema} from './pdf-reading.js'
export const PdfOcrResultSchema=z.object({engine:z.enum(['system','vision']),lines:z.array(z.object({text:z.string().min(1).max(20000),rect:PdfRectSchema,confidence:z.number().finite().min(0).max(1).nullable()}).strict()).max(2000)}).strict()
export type PdfOcrResult=z.infer<typeof PdfOcrResultSchema>
export const pdfOcrOperations={
 recognisePdfPage:{request:z.object({jobId:z.uuid(),document:PdfDocumentRefSchema,page:z.number().int().min(1).max(100000),image:z.string().min(1).max(6_000_000),engine:z.enum(['system','vision'])}).strict(),response:PdfOcrResultSchema,mutating:true},
 cancelPdfOcr:{request:z.object({jobId:z.uuid()}).strict(),response:z.object({}).strict(),mutating:true},
} as const
