import {z} from 'zod'

export const PdfDocumentRefSchema=z.object({scope:z.string().min(1).max(4096),path:z.string().min(1).max(4096),fingerprint:z.string().regex(/^[a-f0-9]{64}$/)}).strict()
const coordinate=z.number().finite().min(0).max(1)
export const PdfRectSchema=z.tuple([coordinate,coordinate,coordinate,coordinate]).refine(([x0,y0,x1,y1])=>x1>x0&&y1>y0)
export type PdfRect=z.infer<typeof PdfRectSchema>
export const PdfLocationSchema=PdfDocumentRefSchema.extend({page:z.number().int().min(1).max(100_000),quote:z.string().max(20_000).optional(),region:PdfRectSchema.optional(),textOrigin:z.enum(['native','ocr']).optional()})
export type PdfDocumentRef=z.infer<typeof PdfDocumentRefSchema>
export type PdfLocation=z.infer<typeof PdfLocationSchema>
export const PdfAnnotationSchema=z.object({id:z.string().min(1).max(100),page:z.number().int().min(1).max(100_000),kind:z.enum(['highlight','underline']),quote:z.string().min(1).max(20_000),rects:z.array(PdfRectSchema).min(1).max(200),note:z.string().max(10_000),createdAt:z.number().finite().nonnegative()}).strict()
export type PdfAnnotation=z.infer<typeof PdfAnnotationSchema>
export const PdfReadingContentSchema=z.object({page:z.number().int().min(1).max(100_000),zoom:z.number().finite().min(.25).max(4),annotations:z.array(PdfAnnotationSchema).max(500)}).strict()
export const PdfReadingRecordSchema=PdfReadingContentSchema.extend({revision:z.number().int().nonnegative()})
export type PdfReadingContent=z.infer<typeof PdfReadingContentSchema>
export type PdfReadingRecord=z.infer<typeof PdfReadingRecordSchema>
export const pdfReadingOperations={
 getPdfReading:{request:z.object({document:PdfDocumentRefSchema}).strict(),response:PdfReadingRecordSchema,mutating:false},
 putPdfReading:{request:z.object({document:PdfDocumentRefSchema,revision:z.number().int().nonnegative(),content:PdfReadingContentSchema}).strict(),response:PdfReadingRecordSchema,mutating:true},
} as const

/** Escape Markdown destination delimiters as well as URI-reserved characters. */
export function pdfReferenceUrl(location:PdfLocation){
 return "#dawn-pdf="+encodeURIComponent(JSON.stringify(PdfLocationSchema.parse(location))).replace(/[!'()*]/g,char=>"%"+char.charCodeAt(0).toString(16).toUpperCase())
}
