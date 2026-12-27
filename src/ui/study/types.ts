import type { PdfOcrResult } from '../../protocol/pdf-ocr.js'
export interface StudyPage {
  page: number
  text: string
  native?: string
  ocr?: PdfOcrResult
  origin: 'native' | 'ocr' | 'edited'
  heading?: string
  /** Only valid for the native text. Edited pages are indexed from their current text. */
  layout?: {
    columns: number
    running: string[]
    lineNumbers?: string[]
    headings: string[]
    regions: { start: number; rect: [number, number, number, number] }[]
  }
}
export interface StudyPaper {
  id: string
  title: string
  authors: string
  year: string
  doi: string
  abstract: string
  tags: string[]
  pages: StudyPage[]
  /** Catalog projection only. A deferred paper must be loaded before using its text. */
  deferred?: {
    pages: number
    searchable: number
    ocr: number
    sparse: boolean
    restore: boolean
    revisions: number
    headings: { page: number; heading: string }[]
  }
  /** One previous native parsing result. Omitted from search and model material. */
  priorLayout?: StudyPage[]
  hasPdf: boolean
  createdAt: number
  modified: number
  journal?: string
  transfers?: { project: string; session: string; page: number; at: number; kind: 'pin' | 'quote' }[]
  topics?: string[]
  starred?: boolean
  archived?: boolean
  decisions?: { topic: string; status: 'include' | 'exclude' | 'unsure'; reason: string; at: number }[]
  edits?: { page: number; before: string; after: string; at: number }[]
  fingerprint?: string
  progress?: 'unread' | 'reading' | 'read'
}
export type StudyMarkKind = 'note' | 'method' | 'figure' | 'result' | 'highlight' | 'intro' | 'question' | 'translation'
export interface StudyClip {
  page: number
  text: string
  image?: string
  rects?: [number, number, number, number][]
  kind: StudyMarkKind
  note?: string
}
export interface StudyMark extends StudyClip {
  id: string
  paperId: string
  createdAt: number
  links?: string[]
}
export type StudyAsk = (
  instructions: string,
  material: string,
  signal?: AbortSignal,
  onReplyModel?: (name: string) => void,
) => Promise<string>
export type StudyVisual = import('./visual-index.js').VisualTarget & {
  rect?: import('../../protocol/pdf-reading.js').PdfRect
  bodyPage?: number
  /** Verbatim row anchor, possibly on a continuation page. */
  row?: string
  /** Visual reading order, kept separate from the original quote. */
  rowText?: string
  /** A missing detail means the rectangle covers the whole figure or table. */
  detail?: 'panel' | 'row'
}
export interface StudyReaderProps {
  paper: StudyPaper
  pdf: Blob | undefined
  page: number
  marks: StudyMark[]
  onPage: (page: number) => void
  onApply?: (
    clip: StudyClip,
    plan: 'method' | 'figure',
    procedure?: import('./procedure.js').ProcedureSelection,
  ) => void
  onClip: (clip: StudyClip, action: 'save' | 'ask' | 'pin' | 'quote' | 'translate') => void
  onText: (page: number, text: string, origin: 'ocr' | 'edited', ocr?: PdfOcrResult) => void
  ocr: (pngBase64: string) => Promise<PdfOcrResult>
  ask: StudyAsk
  focus?: { page: number; text: string; serial: number; citation?: boolean; visual?: StudyVisual } | undefined
}
export interface StudySynthesisProps {
  mode: 'extract' | 'review'
  papers: StudyPaper[]
  topic: string
  ask: StudyAsk
  onOpen: (paperId: string, page: number, text?: string) => void
  onSend: (paperId: string, page: number, text: string, kind: 'quote' | 'pin') => void
  marks: StudyMark[]
}
