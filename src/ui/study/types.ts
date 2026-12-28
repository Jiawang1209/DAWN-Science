import type { PdfOcrResult } from '../../protocol/pdf-ocr.js'
import type { StudyPaper, StudyMark, StudyClip } from '../../protocol/study-document.js'
export type { StudyPage, StudyPaper, StudyClip, StudyMark, StudyMarkKind } from '../../protocol/study-document.js'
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
  inDock?: boolean
  /** Paper actions belong to the primary library reader, never the project dock or comparison pane. */
  paperTools?: import('react').ReactNode
  paper: StudyPaper
  pdf: Pick<Blob, 'arrayBuffer'> | undefined
  attachmentError?: string
  page: number
  marks: StudyMark[]
  onPage: (page: number) => void
  onApply?: (
    clip: StudyClip,
    plan: 'method' | 'figure',
    procedure?: import('./procedure.js').ProcedureSelection,
  ) => void
  onImageQuestion?: ((clip:StudyClip,formula:boolean)=>void) | undefined
  onFormulaCode?: ((clip: StudyClip) => void) | undefined
  onExcerpt?: ((clip:StudyClip)=>void) | undefined
  onClip: (clip: StudyClip, action: 'save' | 'ask' | 'pin' | 'quote' | 'translate') => void
  onText: (page: number, text: string, origin: 'ocr' | 'edited', ocr?: PdfOcrResult) => void
  ocr: (pngBase64: string) => Promise<PdfOcrResult>
  ask: StudyAsk
  focus?: { page: number; text: string; serial: number; citation?: boolean; visual?: StudyVisual; region?: import("../../protocol/pdf-reading.js").PdfRect } | undefined
}
export interface StudySynthesisProps {
  active?: () => boolean
  mode: 'extract' | 'review'
  papers: StudyPaper[]
  topic: string
  ask: StudyAsk
  onOpen: (paperId: string, page: number, text?: string, sourceKey?: string) => void
  onSend: (paperId: string, page: number, text: string, kind: 'quote' | 'pin') => void
  marks: StudyMark[]
}
