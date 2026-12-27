import type { Manuscript } from './synthesis-writing.js'

/** DAWN often stores a comma-delimited list of full names. Keep each as
 * a literal unless family/given order is explicit. Never infer surname order. */
export function authorNames(raw: string) {
  const list = raw.trim().split(/\s*,\s*/)
  if (
    list.length >= 2 &&
    !/[;；、]|\s(?:and|of|university|department|institute|academy|consortium|group)\b/i.test(raw) &&
    list.every((name) => /^[\p{L}\p{M}.'’\-]+(?: +[\p{L}\p{M}.'’\-]+){0,4}$/u.test(name)) &&
    list.filter((name) => name.includes(' ')).length >= Math.max(2, list.length - 1)
  )
    return list.map((literal) => ({ literal, family: undefined, given: undefined }))
  return raw
    .split(/\s*(?:[;；、]| and )\s*/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => {
      const parts = name.split(/\s*,\s*/)
      return parts.length === 2 && parts[0] && parts[1] ? { family: parts[0], given: parts[1] } : { literal: name }
    })
}
export function styleData(draft: Manuscript) {
  const ids = new Map(draft.entries.map((item, i) => [item.id, 'r' + i]))
  const items = draft.entries.map(({ paper }, i) => ({
    id: 'r' + i,
    type: 'article-journal' as const,
    title: paper.title,
    author: authorNames(paper.authors),
    ...(paper.journal ? { 'container-title': paper.journal } : {}),
    ...(paper.doi ? { DOI: paper.doi.replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '') } : {}),
    ...(/^\d{4}$/.test(paper.year.trim()) ? { issued: { 'date-parts': [[Number(paper.year)]] } } : {}),
  }))
  const groups = draft.sections.flatMap((s) => s.paragraphs.map((p) => p.citedIds.map((id) => ids.get(id)!)))
  return { items, groups }
}
export type StyleJob = ReturnType<typeof styleData> & { xml: string; lang: string }
export type StyleResult = { citations: string[]; entries: { index: number; reference: string }[] }
export function applyStyle(draft: Manuscript, result: StyleResult): Manuscript {
  let i = 0
  return {
    ...draft,
    sections: draft.sections.map((section) => ({
      ...section,
      paragraphs: section.paragraphs.map((p) => ({ ...p, citation: result.citations[i++]! })),
    })),
    entries: result.entries.map((e) => ({ ...draft.entries[e.index]!, reference: e.reference })),
  }
}
export function validateStyle(xml: string) {
  if (!xml.trim() || xml.length > 1048576 || /<!\s*(doctype|entity)\b|<\?xml-stylesheet/i.test(xml))
    throw Error('CSL XML')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  if (
    root.localName !== 'style' ||
    root.namespaceURI !== 'http://purl.org/net/xbiblio/csl' ||
    root.getAttribute('class') !== 'in-text' ||
    !root.querySelector('citation > layout') ||
    !root.querySelector('bibliography > layout') ||
    doc.getElementsByTagName('parsererror').length ||
    doc.getElementsByTagName('*').length > 12000
  )
    throw Error('CSL style')
  return root.querySelector('info > title')?.textContent?.slice(0, 180) || 'CSL'
}
