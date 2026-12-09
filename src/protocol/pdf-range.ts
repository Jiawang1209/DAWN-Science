import {z} from 'zod'
import {PdfDocumentRefSchema} from './pdf-reading.js'
export const PdfRangeSchema=z.object({token:z.string().uuid(),length:z.number().int().positive(),document:PdfDocumentRefSchema}).strict()
export type PdfRange=z.infer<typeof PdfRangeSchema>
export const pdfRangeOperations={
 readPdfRange:{request:z.object({token:z.string().uuid(),begin:z.number().int().nonnegative(),end:z.number().int().positive()}).strict(),response:z.object({data:z.string()}).strict(),mutating:false},
 closePdfRange:{request:z.object({token:z.string().uuid()}).strict(),response:z.object({}).strict(),mutating:false},
} as const
