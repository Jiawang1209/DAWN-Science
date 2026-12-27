import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { FigureCandidate } from '../../protocol/pdf-graphics.js'
import { renderPdfRegion } from '../pdf-crop.js'
import { PdfLayoutClient } from '../pdf-layout-client.js'
import { Button, Loader } from '../primitives.js'
import { message, x } from './common.js'
import type { StudyClip } from './types.js'

/** Inspect only the requested page. Keep one bounded image preview in
 * memory, and never add a guessed figure to the notebook without review. */
export function StudyPageFigures({
  doc,
  page,
  capture,
  manual,
}: {
  doc: PDFDocumentProxy
  page: number
  capture: (clip: StudyClip) => void
  manual: () => void
}) {
  const [figures, setFigures] = useState<FigureCandidate[]>()
  const [index, setIndex] = useState(0)
  const [preview, setPreview] = useState<{ figure: FigureCandidate; image: string }>()
  const [error, setError] = useState('')
  const figure = figures?.[index]
  useEffect(() => {
    const job = new AbortController()
    const layout = new PdfLayoutClient((n) => n === page)
    void layout
      .graphics(doc, page, job.signal)
      .then((list) => {
        if (!job.signal.aborted) setFigures(list)
      })
      .catch((err) => {
        if (!job.signal.aborted) setError(message(err))
      })
      .finally(() => layout.close())
    return () => {
      job.abort()
      layout.close()
    }
  }, [doc, page])

  useEffect(() => {
    if (!figure) return
    const job = new AbortController()
    setError('')
    void renderPdfRegion(doc, page, figure.rect, job.signal)
      .then((data) => {
        if (!job.signal.aborted) setPreview({ figure, image: 'data:image/png;base64,' + data })
      })
      .catch((err) => {
        if (!job.signal.aborted) setError(message(err))
      })
    return () => job.abort()
  }, [doc, page, figure])

  return (
    <section className="study-reader-graphics">
      <div className="study-reader-action-row">
        <strong>
          {x('本页图表', 'Detected figures')} · {page}
        </strong>
        <Button variant="ghost" size="sm" onClick={manual}>
          {x('手动框选', 'Select manually')}
        </Button>
      </div>
      {error ? (
        <p className="caveat" role="alert">
          {error}
        </p>
      ) : !figures ? (
        <Loader inline label={x('正在分析图像和矢量区域…', 'Checking image and vector regions…')} />
      ) : (
        figures.length === 0 && (
          <p className="hint">
            {x('本页未识别出独立图表，可手动框选。', 'No separate figures detected. Try selecting a region.')}
          </p>
        )
      )}
      {figures && figure && (
        <>
          <div className="study-reader-action-row">
            <Button size="sm" variant="ghost" disabled={!index} onClick={() => setIndex(index - 1)}>
              {x('上一张', 'Previous')}
            </Button>
            <span>
              {index + 1} / {figures.length}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={index === figures.length - 1}
              onClick={() => setIndex(index + 1)}
            >
              {x('下一张', 'Next')}
            </Button>
          </div>
          {preview?.figure === figure && (
            <>
              <img alt={figure.label || x('候选图表', 'Candidate figure')} src={preview.image} />
              <p className="hint">
                {x(
                  '请核对范围和图注，自动识别可能遗漏图例或子图。',
                  'Check the crop and caption. Legends or panels may be missing.',
                )}
              </p>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  capture({
                    page,
                    kind: 'figure',
                    image: preview.image,
                    text: figure.caption || figure.label,
                    rects: [figure.rect],
                  })
                }
              >
                {x('核对并摘录', 'Review crop')}
              </Button>
              <p>{figure.caption || figure.label}</p>
            </>
          )}
        </>
      )}
    </section>
  )
}
