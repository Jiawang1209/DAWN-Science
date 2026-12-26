import { createContext, useState } from 'react'
import type { Bibliography, LibraryFigure } from '../protocol/literature-library.js'
import type { PdfLibraryEntry } from '../protocol/pdf-research.js'
import type { PdfRegion } from './pdf-region-selector.js'

// A reader can unmount a panel to stop its workers without discarding the user's edits.
// Keep only editable fields, scoped to one open document and one session.
export function createPdfDrafts() {
  return {
    papers: new Map<string, Bibliography>(),
    entries: new Map<string, { title: string; tags: string; status: PdfLibraryEntry['status'] }>(),
    figures: new Map<string, Pick<LibraryFigure, 'label' | 'caption' | 'tags' | 'note'>>(),
    crop: undefined as { region: PdfRegion; caption: string } | undefined,
  }
}

export const PdfDrafts = createContext<ReturnType<typeof createPdfDrafts> | undefined>(undefined)

/** The key includes the record version. Never restore an old draft over a newer record. */
export function usePdfEditorDraft<T extends object>(cache: Map<string, T> | undefined, key: string, initial: () => T) {
  const [value, setValue] = useState(() => cache?.get(key) ?? initial())
  const change = (patch: Partial<T>) => {
    const next = { ...value, ...patch }
    cache?.set(key, next)
    setValue(next)
  }
  const saved = () => {
    // A slow save may finish after another edit, even in a reopened panel.
    if (cache?.get(key) === value) cache.delete(key)
  }
  return { value, change, saved }
}
