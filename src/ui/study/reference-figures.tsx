import { useEffect, useMemo, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { renderPdfRegion } from '../pdf-crop.js'
import { PdfLayoutClient } from '../pdf-layout-client.js'
import { Button } from '../primitives.js'
import { goLabel, x } from './common.js'
import type { StudyPaper, StudyReaderProps } from './types.js'

// Prefer a caption-like start to a body reference such as "Figure 2 shows …".
// A caption by itself is enough to design a plot. Never guess a crop by order.
const prefix = /^(?:fig(?:ure)?\.?|图)\s*([sS]?\d+[a-z]?)(?=[.。:：|｜\s]|$)/i
export function figureIndex(paper: StudyPaper) {
  const result: { page: number; label: string; caption: string; number: string }[] = []
  for (const { page, text } of paper.pages) {
    const lines = text.split('\n').map((s) => s.trim())
    for (let i = 0; i < lines.length && result.length < 350; i++) {
      const line = lines[i]!
      const match = prefix.exec(line)
      if (
        !match ||
        /^(?:shows?|illustrates?|indicates?|displays?|presents?|depicts?|suggests?|所示|中)/i.test(
          line.slice(match[0].length).trim(),
        )
      )
        continue
      const tail = [line]
      for (let j = i + 1; j < Math.min(lines.length, i + 8); j++) {
        const s = lines[j]!
        // Distinct font spans in the middle of a caption can form separate
        // blocks in native PDF text. Only join an obvious continuation.
        if (!s && !/[。.!？?]$/.test(tail.at(-1)!) && /^[a-z(（\d]/.test(lines[j + 1] ?? '')) continue
        if (!s || prefix.test(s) || /^(?:doi\b|table\s*\d|表\s*\d|https?:|references\b)/i.test(s) || s.includes('\t'))
          break
        if (tail.join(' ').length > 1500) break
        tail.push(s)
      }
      result.push({ page, label: match[0], number: match[1]!.toLowerCase(), caption: tail.join(' ').slice(0, 2400) })
    }
    if (result.length >= 350) break
  }
  return result
}
export function ReferenceFigures({
  paper,
  doc,
  jump,
  crop,
  apply,
  current,
}: {
  paper: StudyPaper
  doc: PDFDocumentProxy | undefined
  jump: (p: number, q: string) => void
  crop: () => void
  apply: NonNullable<StudyReaderProps['onApply']>
  current: number
}) {
  const items = useMemo(() => figureIndex(paper), [paper.pages])
  const [idx, select] = useState(() =>
    Math.max(
      0,
      items.findIndex((t) => t.page === current),
    ),
  )
  const item = items[idx]
  const [view, show] = useState<{ item: typeof item; image?: string }>()
  useEffect(() => {
    if (!item || !doc) return
    const job = new AbortController()
    const client = new PdfLayoutClient((p) => p === item.page)
    void (async () => {
      try {
        const list = await client.graphics(doc, item.page, job.signal)
        const hits = list.filter((f) => prefix.exec(f.label)?.[1]?.toLowerCase() === item.number)
        if (hits.length === 1) {
          const img = await renderPdfRegion(doc, item.page, hits[0]!.rect, job.signal)
          if (!job.signal.aborted) show({ item, image: 'data:image/png;base64,' + img })
        } else if (!job.signal.aborted) show({ item })
      } catch {
        if (!job.signal.aborted) show({ item })
      } finally {
        client.close()
      }
    })()
    return () => {
      job.abort()
      client.close()
    }
  }, [doc, item])
  const image = view?.item === item ? view?.image : undefined
  return (
    <section className="study-reference-figures">
      <div className="study-reader-action-row">
        <strong>
          {x('参考论文图形', 'Plot from a paper')} · {items.length}
        </strong>
      </div>
      {item && (
        <>
          <select
            className="control"
            aria-label={x('选择参考图', 'Choose figure')}
            value={idx}
            onChange={(e) => {
              const i = Number(e.target.value)
              select(i)
              jump(items[i]!.page, items[i]!.caption.slice(0, 140))
            }}
          >
            {items.map((f, i) => (
              <option value={i} key={i}>
                {f.label} · {goLabel(f.page)} · {f.caption.slice(f.label.length, 58)}
              </option>
            ))}
          </select>
          {image ? (
            <img src={image} alt={item.label} />
          ) : (
            <small>
              {view?.item === item || !doc
                ? x('未唯一匹配原图，可按图注设计或手动框选。', 'Caption only. Crop manually for a preview.')
                : x('正在匹配图注与原图…', 'Finding the graphic…')}
            </small>
          )}
          <p>{item.caption}</p>
          <div className="study-reader-action-row">
            <Button size="sm" variant="outline" onClick={() => jump(item.page, item.caption.slice(0, 140))}>
              {x('定位原图', 'Go to page')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                apply({ page: item.page, kind: 'figure', text: item.caption, ...(image ? { image } : {}) }, 'figure')
              }
            >
              {x('用项目数据绘图', 'Plot project data')}
            </Button>
          </div>
        </>
      )}
      <small>
        {x(
          '图注和图像按版面推断，请核实图号与范围。只借鉴样式和统计方式，数据由当前项目提供。',
          'Verify the caption and crop. Use the plot design with your project data.',
        )}
      </small>
      <Button variant="ghost" size="sm" disabled={!doc} onClick={crop}>
        {x('手动框选图形', 'Crop figure manually')}
      </Button>
    </section>
  )
}
