import { wordBookmark } from './word-roundtrip.js'
import { wordKey, embedSources } from './word-sources.js'
import { paragraphText, xmlText, type Manuscript } from './synthesis-writing.js'
import type { StudyMark } from './types.js'

export type Figure = { data: string; width: number; height: number; caption: string }
/** Only embed manually selected, locally captured PNGs. Never resolve a
 * manuscript URL or copy the source PDF or private annotations into Office. */
export function figureFor(mark: StudyMark, draft: Manuscript): Figure | undefined {
  const entry = draft.entries.find((r) => r.paper.id === mark.paperId)
  if (!entry || mark.kind !== 'figure' || !mark.image?.startsWith('data:image/png;base64,')) return
  const base64 = mark.image.slice(22)
  if (base64.length < 40 || !/^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(base64)) return
  const head = atob(base64.slice(0, 32))
  const view = new DataView(Uint8Array.from(head, (c) => c.charCodeAt(0)).buffer)
  if (head.slice(12, 16) !== 'IHDR') return
  const width = view.getUint32(16),
    height = view.getUint32(20)
  if (!width || !height) return
  return { data: mark.image, width, height, caption: [entry.paper.title, 'p. ' + mark.page].join(' · ') }
}
function fit(figure: Figure, w: number, h: number) {
  const scale = Math.min(w / figure.width, h / figure.height)
  return { width: figure.width * scale, height: figure.height * scale }
}
export async function wordDocument(draft: Manuscript, figures: Figure[] = [], fields = false) {
  const {
    Document,
    Paragraph,
    TextRun,
    ImageRun,
    Packer,
    Footer,
    PageNumber,
    HeadingLevel,
    ImportedXmlComponent,
    Bookmark,
    BookmarkStart,
    BookmarkEnd,
  } = await import('docx')
  const { en } = draft
  const keys = new Map(draft.entries.map((entry, i) => [entry.id, wordKey(i)]))
  class FieldRun extends TextRun {
    constructor(kind: 'begin' | 'separate' | 'end' | 'code', instruction = '') {
      super({})
      const element =
        kind === 'code'
          ? new ImportedXmlComponent('w:instrText', { 'xml:space': 'preserve' })
          : new ImportedXmlComponent('w:fldChar', { 'w:fldCharType': kind })
      if (kind === 'code') element.push(' ' + instruction + ' ')
      this.root.push(element)
    }
  }
  const start = (code: string) => [new FieldRun('begin'), new FieldRun('code', code), new FieldRun('separate')]
  const end = () => new FieldRun('end')
  const body: InstanceType<typeof Paragraph>[] = []
  const heading = (text: string) =>
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, keepNext: true, text: xmlText(text) }))
  const note = (text: string) =>
    new Paragraph({
      children: [new TextRun({ text: xmlText(text), color: '52646A', size: 20 })],
      spacing: { after: 120 },
    })
  body.push(new Paragraph({ text: xmlText(draft.title), heading: HeadingLevel.TITLE }), note(draft.scope))
  const appendix: InstanceType<typeof Paragraph>[] = []
  let bookmarkID = 0
  for (const section of draft.sections) {
    heading(section.name)
    for (const p of section.paragraphs) {
      const bodyRun = new TextRun(xmlText(p.text))
      const name = fields && p.claimId ? await wordBookmark(p.claimId, p.text, p.citedIds) : undefined
      // docx creates a separate numeric sequence per Bookmark. Use one
      // document-wide sequence so Word can match the ends unambiguously.
      if (name) bookmarkID++
      const content = name
        ? Object.assign(new Bookmark({ id: name, children: [bodyRun] }), {
            start: new BookmarkStart(name, bookmarkID),
            end: new BookmarkEnd(bookmarkID),
          })
        : bodyRun
      body.push(
        new Paragraph({
          children: [
            ...(p.status ? [new TextRun({ text: '[' + p.status + '] ', bold: true, color: '9B490D' })] : []),
            content,
            ...(fields && p.citedIds.length
              ? [
                  new TextRun(' '),
                  ...start('CITATION ' + p.citedIds.map((id) => keys.get(id)!).join(' \\m ')),
                  new TextRun({ text: xmlText(p.citation), color: '18645C' }),
                  end(),
                ]
              : [new TextRun({ text: p.citation ? ' ' + xmlText(p.citation) : '', color: '18645C' })]),
          ],
          spacing: { after: 160, line: 360 },
          widowControl: true,
        }),
      )
      if (draft.options.excerpts && p.evidence.length) {
        appendix.push(
          new Paragraph({ text: xmlText(paragraphText(p)), keepNext: true, spacing: { before: 170, after: 140 } }),
          ...p.evidence.map(note),
        )
      }
    }
  }
  if (figures.length) {
    heading(en ? 'Figures' : '图表')
    for (const [i, f] of figures.entries()) {
      const size = fit(f, 520, 620)
      body.push(
        new Paragraph({
          keepNext: true,
          children: [
            new ImageRun({
              type: 'png',
              data: Uint8Array.from(atob(f.data.slice(22)), (v) => v.charCodeAt(0)),
              transformation: {
                width: Math.max(1, Math.round(size.width)),
                height: Math.max(1, Math.round(size.height)),
              },
            }),
          ],
        }),
        note((en ? 'Figure ' : '图 ') + (i + 1) + ' · ' + f.caption),
      )
    }
  }
  if (draft.entries.length) {
    heading(en ? 'References' : '参考文献')
    for (const [i, entry] of draft.entries.entries())
      body.push(
        new Paragraph({
          children: [
            ...(fields && i === 0 ? start('BIBLIOGRAPHY') : []),
            new TextRun(xmlText(entry.reference)),
            ...(fields && i === draft.entries.length - 1 ? [end()] : []),
          ],
          indent: { left: 360, hanging: 360 },
          spacing: { after: 120 },
        }),
      )
  }
  if (appendix.length) {
    body.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        pageBreakBefore: true,
        text: en ? 'Evidence and assessments' : '证据短摘与核对记录',
      }),
    )
    body.push(...appendix)
  }
  const footer = new Footer({
    children: [new Paragraph({ alignment: 'right', children: [new TextRun({ children: [PageNumber.CURRENT] })] })],
  })
  const file = new Document({
    creator: 'DAWN Science',
    sections: [{ footers: { default: footer }, children: body }],
    styles: { default: { document: { run: { font: 'Calibri', size: 23, color: '1D3337' } } } },
  })
  if (fields && draft.entries.length) return embedSources(await Packer.toArrayBuffer(file), draft.entries)
  return Packer.toBlob(file)
}

// Count ideographs and explicit line breaks conservatively so that a long
// claim or bibliography flows to additional slides without truncating it.
export function slideChunks(text: string, limit: number) {
  const out: string[] = []
  const chars = Array.from(xmlText(text))
  for (let start = 0; start < chars.length; ) {
    let end = start,
      width = 0,
      sentence = 0,
      word = 0
    while (end < chars.length) {
      const ch = chars[end]!
      const next = ch === '\n' ? 30 : /[\u0000-\u007f]/.test(ch) ? 0.55 : 1
      if (width + next > limit && end > start) break
      width += next
      end++
      if (width < limit * 0.45) continue
      if (/[。！？；!?;\n]/.test(ch) || (ch === '.' && /\s/.test(chars[end] ?? ''))) sentence = end
      if (/[\s，、]/.test(ch)) word = end
    }
    if (end < chars.length) {
      end = sentence || word || end
      // Don't strand a sign or fraction on a different slide.
      if (/[+−±\-<=>≤≥\d.,]/.test(chars[end - 1]!) && /[\d.,]/.test(chars[end]!)) {
        let before = end
        while (before > start && /[+−±\-<=>≤≥\d.,]/.test(chars[before - 1]!)) before--
        if (before > start) end = before
      }
    }
    out.push(chars.slice(start, end).join(''))
    start = end
  }
  return out
}
function compact(text: string, limit: number) {
  const [first, rest] = slideChunks(text.replace(/\s+/gu, ' '), limit)
  return (first ?? '') + (rest ? '…' : '')
}
export async function meetingSlides(draft: Manuscript, figures: Figure[] = []) {
  const { default: Pptx } = await import('pptxgenjs')
  const deck = new Pptx()
  deck.layout = 'LAYOUT_WIDE'
  deck.author = 'DAWN Science'
  deck.title = 'DAWN Science'
  const { en } = draft
  let number = 0
  const ink = '172F34',
    green = '12635E',
    muted = '47666B'
  function page(kicker: string, dark = false) {
    const slide = deck.addSlide()
    number++
    slide.background = { color: dark ? '103B3D' : 'FAFCFB' }
    function text(
      value: string,
      y: number,
      h: number,
      fontSize: number,
      color: string,
      bold = false,
      x = 0.85,
      w = 11.6,
    ) {
      slide.addText(xmlText(value), {
        x,
        y,
        w,
        h,
        margin: 0,
        fit: 'shrink',
        fontSize,
        fontFace: 'Aptos',
        bold,
        color,
        valign: 'middle',
        paraSpaceAfter: 0,
      })
    }
    text(compact(kicker, 60), 0.42, 0.48, 16, dark ? '9FD5CA' : green, true)
    text('DAWN Science     /     ' + String(number).padStart(2, '0'), 6.92, 0.25, 11, dark ? 'ACD7D0' : muted)
    return { slide, text }
  }
  const cover = page(en ? 'Literature review' : '文献组会', true)
  cover.text(compact(draft.title, 88), 1.4, 3.45, 36, 'FFFFFF', true)
  cover.text(draft.scope, 5.35, 0.75, 16, 'CAEBE6')
  cover.slide.addNotes(xmlText(draft.title + '\n' + draft.scope))
  for (const section of draft.sections) {
    for (const p of section.paragraphs) {
      const pages = slideChunks(p.text, 120)
      for (const [i, part] of pages.entries()) {
        const { slide, text } = page(section.name)
        const label = p.status || (en ? 'Supported' : '支持')
        text(
          label + (pages.length > 1 ? ' · ' + (i + 1) + ' / ' + pages.length : ''),
          1.22,
          0.39,
          16,
          p.status ? '9B490D' : green,
          true,
        )
        text(part, 1.85, 3.25, pages.length === 1 && part.length < 84 ? 32 : 24, ink, true)
        text(compact(p.citation || (en ? 'No verified citation' : '无已核引文'), 100), 5.28, 0.74, 16, green)
        const detail = p.evidence[0]
        if (detail) text(compact(detail, 58), 6.12, 0.45, 14, muted)
        slide.addNotes(xmlText([section.name, paragraphText(p), ...p.evidence].join('\n')))
      }
    }
  }
  for (const [i, f] of figures.entries()) {
    const { slide, text } = page((en ? 'Figure ' : '图 ') + (i + 1))
    const { width: w, height: h } = fit(f, 11.6, 4.92)
    slide.addImage({ data: f.data, x: (13.333 - w) / 2, y: 1.03 + (4.92 - h) / 2, w, h })
    text(compact(f.caption, 95), 6.02, 0.74, 16, ink)
    slide.addNotes(xmlText(f.caption))
  }
  const lines = draft.entries.flatMap((r) => slideChunks(r.reference, 92))
  for (let i = 0; i < lines.length; i += 4) {
    const { slide, text } = page(en ? 'References' : '参考文献')
    const slice = lines.slice(i, i + 4)
    slice.forEach((line, n) => text(line, 1.05 + 1.42 * n, 1.3, 17, ink))
    slide.addNotes(xmlText(slice.join('\n')))
  }
  const data = await deck.write({ outputType: 'arraybuffer', compression: true })
  if (!(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) throw Error('PPTX generation failed.')
  return new Blob([new Uint8Array(data)], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  })
}
