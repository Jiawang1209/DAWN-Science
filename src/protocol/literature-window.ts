import type { LiteratureReport, LiteratureSource } from '../literature/model.js'
export type { LiteratureReport } from '../literature/model.js'
import type { PdfOcrResult } from './pdf-ocr.js'

/** Only the displayed label and a short-lived opaque token cross the window
 * boundary. Never expose session ids, credentials, paths or live editor state. */
export interface LiteratureTarget {
  id: string
  title: string
  project: string
  remote: boolean
}
export interface LiteratureOpen {
  base64?: string
  path?: string
  page?: number
  paperId?: string
}
export interface LiteratureReference {
  title: string
  paperId: string
  /** Zero denotes a record or abstract, never a physical PDF page. */
  page: number
  text: string
  kind: 'pin' | 'quote'
  image?: string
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
export interface LiteratureBridge {
  catalog(source: 'library' | 'zotero'): Promise<LiteratureCatalogEntry[]>
  attachment(id: string): Promise<Uint8Array<ArrayBuffer>>
  search(source: LiteratureSource, query: string, doi: boolean): Promise<LiteratureReport>
  onOpen(callback: (source: LiteratureOpen) => void): () => void
  onTarget(callback: (target: LiteratureTarget | null) => void): () => void
  send(target: LiteratureTarget, item: LiteratureReference): Promise<void>
  returnToMain(): Promise<void>
  ocr(pngBase64: string): Promise<PdfOcrResult>
  model(): Promise<string>
  ask(prompt: string, expectedModel: string): Promise<string>
  cancelAsk(): Promise<void>
}

/** Exposed in the analysis window only. Delivery is acknowledged after
 * checking the displayed project/session again in the receiving renderer. */
export interface LiteratureHost {
  open(source?: LiteratureOpen): Promise<void>
  setTarget(target: LiteratureTarget | null): Promise<void>
  onActive(callback: (active: boolean) => void): () => void
  onReceive(callback: (id: string, reference: LiteratureReference) => void): () => void
}

declare global {
  interface Window {
    literature?: LiteratureBridge
    literatureHost?: LiteratureHost
  }
}

export const literatureChannels = {
  open: 'dawn:literature:open',
  catalog: 'dawn:literature:catalog',
  attachment: 'dawn:literature:attachment',
  search: 'dawn:literature:search',
  active: 'dawn:literature:active',
  target: 'dawn:literature:target',
  send: 'dawn:literature:send',
  delivered: 'dawn:literature:delivered',
  back: 'dawn:literature:back',
  ocr: 'dawn:literature:ocr',
  model: 'dawn:literature:model',
  ask: 'dawn:literature:ask',
  cancel: 'dawn:literature:cancel',
} as const
