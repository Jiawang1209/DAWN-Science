export type ZoteroFields = { title: string; journal: string; authors: string; year: string; abstract: string }
export type ZoteroRow = ZoteroFields & { doi: string; key: string; version: number }
export type ZoteroPreview = {
  desktop?: boolean
  id: string
  user: string
  rows: ZoteroRow[]
  total: number
  partial: boolean
}
export type ZoteroRequest =
  | { op: 'read'; user: string }
  | { op: 'desktop' }
  | { op: 'disconnect' }
  | { op: 'write'; id: string; key: string; doi: string; changes: Partial<ZoteroFields> }
export type ZoteroResult = { ok: boolean; preview?: ZoteroPreview }
export function zoteroDOI(raw: string) {
  const doi = raw
    .trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')
    .toLowerCase()
  return /^10\.\d{4,9}\/[^\s\x00-\x1f<>"]{1,400}$/.test(doi) ? doi : ''
}
