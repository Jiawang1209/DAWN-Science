import { CSL } from 'citeproc-ts'
import en from 'citeproc-locales/locales/locales-en-US.xml?raw'
import cn from 'citeproc-locales/locales/locales-zh-CN.xml?raw'
import tw from 'citeproc-locales/locales/locales-zh-TW.xml?raw'
import type { StyleJob, StyleResult } from './style-data.js'

/** This module runs in a short-lived worker with no filesystem, network
 * callbacks or HTML output. CSL dependency links are deliberately ignored. */
export function formatStyle({ items, groups, xml, lang }: StyleJob): StyleResult {
  if (!items.length || items.length > 2000 || groups.length > 4000 || xml.length > 1048576) throw Error('Invalid size')
  const papers = new Map(items.map((row, index) => [row.id, index]))
  const sys = {
    retrieveLocale: (tag: string) => (tag === 'zh-TW' ? tw : tag?.startsWith('zh') ? cn : en),
    retrieveItem: (id: string) => structuredClone(items[papers.get(id)!]!),
  }
  const engine = new CSL.Engine(sys, xml, lang)
  engine.setOutputFormat('text')
  const clusters = groups.flatMap((row, i) =>
    row.length
      ? [
          {
            citationID: 'c' + i,
            citationItems: row.map((id) => ({ id })),
            properties: { noteIndex: 0 },
          },
        ]
      : [],
  )
  const output = engine.rebuildProcessorState(clusters, 'text', [])
  const citations = groups.map(() => '')
  for (const [id, , text] of output) {
    const n = Number(id.slice(1))
    if (!groups[n]?.length || !text?.trim() || text.length > 50000) throw Error('Missing citation')
    citations[n] = text.trim()
  }
  if (citations.some((c, i) => groups[i]!.length && !c)) throw Error('Missing citation')
  const refs = engine.makeBibliography()
  if (!refs || refs[1].length !== items.length) throw Error('Missing bibliography')
  const entries = refs[1].map((reference, i) => {
    const index = papers.get(String(refs[0].entry_ids[i]?.[0]))
    if (index === undefined || !reference.trim() || reference.length > 50000) throw Error('Missing item')
    return { index, reference: reference.trim() }
  })
  if (new Set(entries.map((item) => item.index)).size !== items.length) throw Error('Duplicate reference')
  return { citations, entries }
}
