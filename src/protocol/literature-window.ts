import type { LiteratureReport, LiteratureSource } from '../literature/model.js'
export type { LiteratureReport } from '../literature/model.js'
import type { PdfOcrResult } from './pdf-ocr.js'
import type { StudyMark, StudyPaper } from './study-document.js'

/** Only the displayed label and a short-lived opaque token cross the window
 * boundary. Never expose session ids, credentials, paths or live editor state. */
export interface LiteratureTarget {
  id: string
  /** Ephemeral workbench scope. Stable across script changes, never a permission token. */
  origin?: string | undefined
  title: string
  project: string
  remote: boolean
  /** Only advertises whether the host offers review, never document contents or paths. */
  canReviewScript?: boolean | undefined
}
// Keep profiling and all generated readers aligned. "None" is a valid treatment level (e.g. no shrubs).
export const studyMissing = ['', 'NA', 'N/A', 'NaN', 'null', 'NULL'] as const
export const projectPaperLimit = 20
export const projectPaperBytes = 100 * 1024 * 1024
// 3-byte alignment permits slicing small inline previews without decoding on the host.
export const projectPaperBlock = 768 * 1024
export interface ProjectChunk {
  data: string
  end: boolean
}
export interface ProjectPapers {
  id: string
  label: string
  key: string
  files: { name: string }[]
}
export interface LiteratureOpen {
  origin?: string | undefined
  projectPapers?: ProjectPapers
  base64?: string
  path?: string
  page?: number
  paperId?: string
}
/** Navigation never carries an excerpt, script, file path or model request. */
export type LiteraturePage = { kind: 'open'; paperId: string; title: string; page: number }
export type LiteratureDelivery = LiteratureReference | LiteraturePage
export interface LiteratureReference {
  title: string
  paperId: string
  /** Zero denotes a record or abstract, never a physical PDF page. */
  page: number
  text: string
  kind: 'pin' | 'quote'
  /** Explicit request to open the local review dialog. Does not send or apply anything. */
  reviewScript?: 'method' | 'figure' | undefined
  image?: string
  /** Contains only the code already present in the reviewed message. Never run automatically. */
  draft?: { language: 'R' | 'Python'; code:string } | undefined
}
export interface LiteratureCatalogEntry {
  /** Opaque, short-lived handle. Never a path, database id or fingerprint. */
  id: string
  title: string
  authors: string[]
  year?: number | undefined
  doi?: string | undefined
  journal?: string | undefined
  abstract?: string | undefined
  tags: string[]
  library: string
  pdf: boolean
}
/** Aggregate preview only. Rows, absolute paths and session ids stay in the host. */
export interface StudyDataset {
  name: string
  fingerprint: string
  delimiter: ',' | ';' | '\t' | 'xlsx'
  sheet?: string
  columns: { name: string; inferred: string; missing: number }[]
  rowsRead: number
  totalRows: number
}
export interface AnalysisExcerpt {
  paperId: string
  page: number
  project: string
  session: string
  kind: 'script' | 'result' | 'executed' | 'answer'
  label: string
  text: string
}
export interface LinkedEvidence extends AnalysisExcerpt {
  id: string
  at: number
  fingerprint: string
}
/** Identifiers only. Credentials, endpoints and main-window session IDs never cross into study. */
export type LiteratureModel = { provider: string; model: string }
export type LiteratureModels = {
  choices: LiteratureModel[]
  /** Optional display labels for listed services. Never used for routing. */
  providerNames?: Record<string, string>
  follow: LiteratureModel | null
  source: 'session' | 'default' | 'unavailable'
  selected: LiteratureModel | null
  effective: LiteratureModel | null
  revision: string
}
export type DockProject = { projectPapers: ProjectPapers; origin?: string | undefined }
export type DockDocument = { paper: StudyPaper; marks: StudyMark[]; pdf: Uint8Array<ArrayBuffer> }
/** Each operation has a fresh, single-use reply port. No library enumeration,
 * file paths or active session identifiers cross the partition boundary. */
export type DockRequest =
  | { op: 'project'; source: DockProject }
  | { op: 'read'; paperId: string; textOnly: boolean; omitMarks?: boolean | undefined }
  | { op: 'save'; mark: StudyMark }
  | {
      op: 'text'
      paperId: string
      page: number
      text: string
      origin: 'ocr' | 'edited'
      ocr?: PdfOcrResult | undefined
      before?: string | undefined
    }
export type AcceptPdf = (pdf: DockDocument['pdf']) => void
export type DockResult = string[] | DockDocument | void
export interface LiteratureBridge {
  onDock(handle: (request: DockRequest, accept?: AcceptPdf) => Promise<DockResult>, stop: (id: string) => void): () => void
  dockChanged(paperId: string): void
  /** busy includes workbench activity and every pending runInKernel dispatch. */
  onAnalysisBusy(callback: (busy: boolean, kernelRunning?: boolean, pressure?: boolean) => void): () => void
  readProject(id: string): Promise<ProjectChunk>
  cancelProject(id: string): void
  zotero(request: import('./study-zotero.js').ZoteroRequest): Promise<import('./study-zotero.js').ZoteroResult>
  columns(target: LiteratureTarget): Promise<StudyDataset | null>
  onEvidence(callback: (excerpt: LinkedEvidence) => void): () => void
  catalog(source: 'library' | 'zotero'): Promise<LiteratureCatalogEntry[]>
  attachment(id: string): Promise<Uint8Array<ArrayBuffer>>
  search(source: LiteratureSource, query: string, doi: boolean): Promise<LiteratureReport>
  onOpen(callback: (source: LiteratureOpen) => void): () => void
  onTarget(callback: (target: LiteratureTarget | null) => void): () => void
  send(target: LiteratureTarget, item: LiteratureDelivery): Promise<void>
  returnToMain(): Promise<void>
  ocr(pngBase64: string): Promise<PdfOcrResult>
  model(): Promise<string>
  models(): Promise<LiteratureModels>
  selectModel(choice: LiteratureModel | null): Promise<LiteratureModels>
  onModelsChanged(callback: () => void): () => void
  ask(prompt: string, expectedModel: string, revision?: string, paperCrops?: string[]): Promise<string>
  cancelAsk(): Promise<void>
}

/** Exposed in the analysis window only. Delivery is acknowledged after
 * checking the displayed project/session again in the receiving renderer. */
export type LiteratureReviewRoute = { name: string; revision: string }
export type LiteratureReviewRequest = LiteratureReviewRoute & {
  id: string
  prompt: string
  images: { data: string; mimeType: string }[]
}
export interface LiteratureHost {
  dockPressure?(): boolean
  openDockProject(source: DockProject, pull: () => Promise<ProjectChunk>): Promise<string[]>
  dockRead(paperId: string, textOnly?: boolean, marks?: 'omit', accept?: AcceptPdf): Promise<DockDocument>
  dockSave(mark: StudyMark): Promise<void>
  dockText(paperId: string, page: number, text: string, origin: 'ocr' | 'edited', ocr?: PdfOcrResult, before?: string): Promise<void>
  dockOcr(pngBase64: string): Promise<PdfOcrResult>
  setDockReading(reading: boolean): void
  setDockReview(token: string, localSession: string | null): void
  onDockChanged(callback: (paperId: string) => void): () => void
  reviewModel(reader?: true): Promise<LiteratureReviewRoute | null>
  requestReview(request: LiteratureReviewRequest, reader?: true): Promise<string>
  cancelReview(id: string): Promise<void>
  onModelsChanged(callback: () => void): () => void
  setModelContext(sessionId: string | null): Promise<void>
  columns(targetId: string): Promise<StudyDataset | null>
  setAnalysisBusy(busy: boolean): Promise<void>
  openProject(source: { projectPapers: ProjectPapers; origin?: string | undefined }, pull: () => Promise<ProjectChunk>): Promise<void>
  cancelProject(id: string): void
  open(source?: LiteratureOpen): Promise<void>
  setTarget(target: LiteratureTarget | null, localSession?: string): Promise<void>
  evidence(excerpt: AnalysisExcerpt): Promise<void>
  onActive(callback: (active: boolean) => void): () => void
  onReceive(callback: (id: string, reference: LiteratureDelivery) => void): () => void
}

declare global {
  interface Window {
    literature?: LiteratureBridge
    literatureHost?: LiteratureHost
  }
}

export const literatureChannels = {
  open: 'dawn:literature:open',
  project: 'dawn:literature:project',
  dock: 'dawn:literature:dock',
  dockChanged: 'dawn:literature:dockChanged',
  dockReading: 'dawn:literature:dockReading',
  dockPressure: 'dawn:literature:dockPressure',
  dockSettled: 'dawn:literature:dockSettled',
  dockReview: 'dawn:literature:dockReview',
  dockImport: 'dawn:literature:dockImport',
  columns: 'dawn:literature:columns',
  evidence: 'dawn:literature:evidence',
  catalog: 'dawn:literature:catalog',
  zotero: 'dawn:literature:zotero',
  attachment: 'dawn:literature:attachment',
  search: 'dawn:literature:search',
  active: 'dawn:literature:active',
  analysisBusy: 'dawn:literature:analysisBusy',
  target: 'dawn:literature:target',
  send: 'dawn:literature:send',
  delivered: 'dawn:literature:delivered',
  back: 'dawn:literature:back',
  ocr: 'dawn:literature:ocr',
  model: 'dawn:literature:model',
  modelContext: 'dawn:literature:modelContext',
  models: 'dawn:literature:models',
  selectModel: 'dawn:literature:selectModel',
  modelsChanged: 'dawn:literature:modelsChanged',
  reviewModel: 'dawn:literature:reviewModel',
  requestReview: 'dawn:literature:requestReview',
  cancelReview: 'dawn:literature:cancelReview',
  ask: 'dawn:literature:ask',
  cancel: 'dawn:literature:cancel',
} as const

// Existing review callers send an array (including [] for a text-only IDE
// review). Paper crops are a distinct request and keep the reader prompt.
export type LiteratureMedia =
  | { data: string; mimeType: string }[]
  | { paperCrops: string[] }
