import {z} from 'zod'
import {PdfDocumentRefSchema,PdfRectSchema} from './pdf-reading.js'
export const BibliographySchema=z.object({title:z.string().min(1).max(1000),authors:z.array(z.string().min(1).max(300)).max(200),year:z.number().int().min(1000).max(3000).optional(),journal:z.string().max(500).optional(),doi:z.string().max(300).optional(),pmid:z.string().max(40).optional(),abstract:z.string().max(50000).optional(),volume:z.string().max(100).optional(),issue:z.string().max(100).optional(),pages:z.string().max(100).optional(),url:z.string().max(4096).optional(),tags:z.array(z.string().min(1).max(100)).max(100),notes:z.string().max(100000)}).strict()
export type Bibliography=z.infer<typeof BibliographySchema>
export const LibrarySchema=z.object({id:z.string(),name:z.string().min(1).max(100),scope:z.string(),createdAt:z.number()}).strict()
export type LiteratureLibrary=z.infer<typeof LibrarySchema>
export const PaperSourceSchema=z.object({fingerprint:z.string().regex(/^[a-f0-9]{64}$/),name:z.string(),originPath:z.string(),pages:z.number().int().positive(),indexedPages:z.number().int().nonnegative()}).strict()
export const LibraryPaperSchema=BibliographySchema.extend({id:z.string(),libraryId:z.string(),sources:z.array(PaperSourceSchema).max(20),origin:z.string().max(4096),updatedAt:z.number()})
export type LibraryPaper=z.infer<typeof LibraryPaperSchema>
export const LibraryFigureSchema=z.object({id:z.string(),paperId:z.string(),page:z.number().int().positive(),rect:PdfRectSchema,fingerprint:z.string(),label:z.string().max(200),caption:z.string().max(6000),tags:z.array(z.string().max(100)).max(50),note:z.string().max(10000),imageHash:z.string().regex(/^[a-f0-9]{64}$/).optional(),image:z.string().max(6_000_000).optional()}).strict()
export type LibraryFigure=z.infer<typeof LibraryFigureSchema>
const owner=z.object({sessionId:z.string().min(1).max(200)})
const previewEntry=BibliographySchema.extend({key:z.string(),collections:z.array(z.string()),pdfs:z.array(z.string())})
export const advancedLibraryOperations={
 getLiteratureLibrary:{request:owner.extend({libraryId:z.string().optional(),offset:z.number().int().min(0).max(5000).optional(),limit:z.number().int().min(1).max(100).optional(),figures:z.boolean().optional(),summary:z.boolean().optional()}).strict(),response:z.object({total:z.number().int().optional(),libraries:z.array(LibrarySchema),papers:z.array(LibraryPaperSchema).max(5000),figures:z.array(LibraryFigureSchema).max(2000)}).strict(),mutating:false},
 editLiteratureLibrary:{request:owner.extend({action:z.enum(['create','rename','remove']),libraryId:z.string().optional(),name:z.string().trim().min(1).max(100).optional()}).strict(),response:LibrarySchema,mutating:true},
 addLiteraturePdf:{request:owner.extend({jobId:z.uuid(),libraryId:z.string(),document:PdfDocumentRefSchema}).strict(),response:LibraryPaperSchema,mutating:true},
 previewLiteratureImport:{request:owner.extend({jobId:z.uuid().optional(),path:z.string().min(1).max(4096)}).strict(),response:z.object({token:z.string(),entries:z.array(previewEntry).max(5000),warnings:z.array(z.string())}).strict(),mutating:false},
 commitLiteratureImport:{request:owner.extend({jobId:z.uuid().optional(),token:z.string(),libraryId:z.string(),keys:z.array(z.string()).min(1).max(5000),attachments:z.boolean()}).strict(),response:z.object({added:z.number(),merged:z.number(),issues:z.array(z.string()),papers:z.array(LibraryPaperSchema)}).strict(),mutating:true},
 editLiteraturePaper:{request:owner.extend({id:z.string(),metadata:BibliographySchema}).strict(),response:LibraryPaperSchema,mutating:true},
 transferLiteraturePapers:{request:owner.extend({ids:z.array(z.string()).min(1).max(100),target:z.string(),mode:z.enum(['copy','move'])}).strict(),response:z.object({papers:z.array(LibraryPaperSchema),merged:z.number()}).strict(),mutating:true},
 openLiteraturePaper:{request:owner.extend({id:z.string(),fingerprint:z.string().optional()}).strict(),response:z.object({document:PdfDocumentRefSchema,label:z.string()}).strict(),mutating:true},
 searchLiteratureLibraries:{request:owner.extend({libraryIds:z.array(z.string()).max(100),query:z.string().trim().min(1).max(300)}).strict(),response:z.object({hits:z.array(z.object({paperId:z.string(),library:z.string(),title:z.string(),fingerprint:z.string(),page:z.number(),text:z.string(),kind:z.enum(['fulltext','metadata'])})).max(50)}).strict(),mutating:false},
 saveLiteratureFigure:{request:owner.extend({libraryId:z.string(),document:PdfDocumentRefSchema,page:z.number().int().positive(),rect:PdfRectSchema,image:z.string().min(1).max(6_000_000),label:z.string().max(200),caption:z.string().max(6000)}).strict(),response:LibraryFigureSchema,mutating:true},
 editLiteratureFigure:{request:owner.extend({id:z.string(),action:z.enum(['update','remove']),label:z.string().max(200).optional(),caption:z.string().max(6000).optional(),tags:z.array(z.string().max(100)).max(50).optional(),note:z.string().max(10000).optional()}).strict(),response:z.object({}).strict(),mutating:true},
 readLiteratureFigure:{request:owner.extend({id:z.string(),previewOnly:z.boolean().optional()}).strict(),response:z.object({figure:LibraryFigureSchema,document:PdfDocumentRefSchema.optional(),label:z.string()}).strict(),mutating:true},
} as const
