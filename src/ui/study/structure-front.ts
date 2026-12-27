import { frontMatterDoi } from './reference-index.js'
import { structureChapter } from './structure.js'
import type { ExtractedSheet } from './structure-layout.js'
import type { StudyPage } from './types.js'

const compact = (s: string) =>
  s
    .replace(/(?<=\p{Ll})-\s*\n\s*(?=\p{Ll})/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
const machineTitle = /^(?:untitled(?: document)?|microsoft word\s*[-–].*|\S+\s+\d+\.\.\d+|.+\.(?:pdf|docx?))$/i
const affiliation =
  /^(?:[⁰¹²³⁴⁵⁶⁷⁸⁹1-9]|\*|correspond|received|published|institute|department|university|school |faculty |laboratory |abstract|,\d)/i

function printedByline(sheet: ExtractedSheet | undefined) {
  const blocks = sheet?.blocks.slice(0, 120) ?? []
  const height = (b: (typeof blocks)[number]) => b.rect[3] - b.rect[1]
  let start = -1
  for (const [i, b] of blocks.entries()) {
    if (structureChapter(b.text) && start >= 0) break
    if (b.rect[1] > 0.42 || /\n/.test(b.text) || /^\w?\d{6,}$/.test(b.text)) continue
    if (/^(?:research|review|original|full[ -]length) article$/i.test(b.text.trim())) continue
    if (b.kind !== 'heading' || b.text.length < 7 || /doi.org|^https?:|^©/.test(b.text)) continue
    if (start < 0 || height(b) > height(blocks[start]!) * 1.05) start = i
  }
  if (start < 0) return
  const first = blocks[start]!
  const lines = [first.text]
  let end = start + 1
  for (; end < blocks.length && end - start < 6; end++) {
    const b = blocks[end]!
    if (
      b.kind !== 'heading' ||
      structureChapter(b.text) ||
      Math.abs(height(b) / height(first) - 1) > 0.11 ||
      b.rect[1] - blocks[end - 1]!.rect[3] > height(first) * 0.85
    )
      break
    lines.push(b.text)
  }
  const title = compact(lines.join('\n'))
  if (title.length < 14 || title.length > 450) return
  const byline = blocks.slice(end, end + 4).flatMap((b) => b.text.split('\n'))
  const stop = byline.findIndex((s) => affiliation.test(s) || s.includes('@'))
  const names = byline
    .slice(0, Math.max(0, stop))
    .join(' ')
    .replace(/([a-zA-Z])¨\s*/g, '$1\u0308')
    .normalize('NFC')
    .replace(/(?<=\p{L})[⁰¹²³⁴⁵⁶⁷⁸⁹0-9]+(?:[,，][⁰¹²³⁴⁵⁶⁷⁸⁹0-9]+)*/gu, '')
    .replace(/(?<=\p{Ll})ID(?=[,\s*]|$)/gu, '')
    .replace(/,\s*[a-z](?=,\s*[A-Z])/g, '')
    .replace(/[*†‡☯¤]/g, '')
    .replace(/\s+\.(?=,|$)/g, '')
    .replace(/,?\s+and\s+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()
  return { title, authors: names.length <= 600 && !/[\d:()]/.test(names) && /[,，]/.test(names) ? names : '' }
}

function articleAbstract(first: string) {
  const header = /(?:^|\n)\s*(?:abstract\b|摘\s*要)\s*[.:：]?\s*/i.exec(first)
  if (!header) return ''
  const rest = first.slice(header.index + header[0].length, header.index + header[0].length + 8000)
  const stop = rest.search(
    /\n\s*(?:key\s*words\b|subjects\b|competing interests\b|关键词|(?:1[.、]?\s*)?(?:introduction\b|引言|前言)|citation\s*:|published by\b|copyright\s*:|editor\s*:|1\.?\s+[A-Z])/i,
  )
  if (stop < 0 || stop < 45) return ''
  return compact(rest.slice(0, stop).replace(/\n\s*Correspondence to:[^\n]*\n\s*\([^\n]*@[^\n]+\)\s*\n/gi, '\n'))
}

// Extract only labelled article metadata. Dataset links in the abstract,
// figure DOIs, dates of acceptance and PDF modification times do not qualify.
export function studyFrontMatter(
  sheet: ExtractedSheet | undefined,
  pages: StudyPage[],
  name: string,
  info?: { Title?: unknown; Author?: unknown },
) {
  const first = pages
    .slice(0, 2)
    .map((p, i) => {
      const raw = p.text.slice(0, 24000)
      if (i === 0) return raw.replace(/\n\s*How to cite this article\b[\s\S]{0,1800}$/i, '')
      // A continuing funding sidebar may precede the next page's introduction.
      return raw.replace(/^[\s\S]{0,900}?\bCompeting interests:[\s\S]{0,600}?(?=\n\s*(?:1\.?\s+)?Introduction\b)/i, '')
    })
    .join('\n')
  const page = pages[0]?.text.slice(0, 20000) ?? ''
  const front = page.split(/\n\s*(?:(?:1\.?\s+)?Introduction\b|References\b|参考文献|引言|前言)/i)[0]!
  const citation =
    front.match(
      /(?:^|\n)\s*Citation\s*:\s*([\s\S]{1,1200}?)(?=\n\s*(?:Editor:|Received\b|Published\b|Copyright:|\n)|$)/i,
    )?.[1] ?? ''
  const citeDoi = citation
    .replace(/doi\.\s*org\//gi, 'doi.org/')
    .replace(/([./_-])\r?\n(?=[a-z0-9][a-z0-9._-]*\d)/g, '$1')
    .match(/(?:\bdoi:\s*|doi\.org\/)(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)/i)?.[1]
  const byline = printedByline(sheet)
  const original = typeof info?.Title === 'string' ? info.Title.trim() : ''
  const title = original && !machineTitle.test(original) ? original : byline?.title || name.replace(/\.pdf$/i, '')
  const year =
    front.match(
      /\bPublished(?:\s+online)?\s*:?\s*(?:\d{1,2}\s+)?(?:[a-z]{3,12}\s+)?(?:\d{1,2},?\s+)?((?:18|19|20)\d\d)\b/i,
    )?.[1] ??
    citation.match(/\(((?:18|19|20)\d\d)\)/)?.[1] ??
    ''
  const citationId = citeDoi && !/\.[gt]\d+$/i.test(citeDoi) ? frontMatterDoi('doi:' + citeDoi) : ''
  const doi = citationId || frontMatterDoi(first)
  const embedded = typeof info?.Author === 'string' ? info.Author.trim() : ''
  const printed = byline?.authors || ''
  // PDF author strings may single out just the corresponding author.
  const authors =
    printed &&
    (!embedded || (!/[,;]/.test(embedded) && printed.length > embedded.length * 1.2) || embedded.includes('#_#'))
      ? printed
      : embedded
  return {
    title: title.slice(0, 1000),
    authors: authors.replace(/\s+\.(?=,|$)/g, '').slice(0, 600),
    year,
    doi,
    abstract: articleAbstract(first),
  }
}
