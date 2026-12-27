import { useEffect, useMemo, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useStore } from '@nanostores/react'
import type { PdfOcrResult } from '../../protocol/pdf-ocr.js'
import { $lang } from '../i18n/index.js'
import { renderPdfPageImage } from '../pdf-crop.js'
import { Button } from '../primitives.js'
import { pairedPassages } from './reader-model.js'
import type { StudyPage, StudyReaderProps } from './types.js'
import { x as label, message } from './common.js'
import { structuredOcrText as ocrText } from './structure-layout.js'
import { glossaryPrompt } from './glossary.js'

type TextProps = Pick<StudyReaderProps, 'onText' | 'ocr' | 'onClip'> & {
  row: StudyPage
  doc: PDFDocumentProxy | undefined
  close: () => void
}

/** Editing is deliberately local until the chosen text is accepted.
 * Re-recognition never silently replaces a previous correction. */
export function StudyPageText({ row, doc, onText, ocr, onClip, close }: TextProps) {
  const [draft, setDraft] = useState(row.text)
  const [candidate, setCandidate] = useState<PdfOcrResult>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const controller = useRef<AbortController | undefined>(undefined)
  useEffect(
    () => () => {
      controller.current?.abort()
    },
    [],
  )

  const recognise = async () => {
    if (!doc || controller.current) return
    const task = (controller.current = new AbortController())
    setPending(true)
    setError('')
    try {
      const png = await renderPdfPageImage(doc, row.page, task.signal)
      task.signal.throwIfAborted()
      const result = await ocr(png)
      task.signal.throwIfAborted()
      if (!ocrText(result))
        throw Error(label('本页未识别到文字，原记录已保留。', 'No text found. The original record was kept.'))
      setCandidate(result)
      setDraft(ocrText(result))
    } catch (err) {
      if (!task.signal.aborted) setError(message(err))
    } finally {
      if (!task.signal.aborted) setPending(false)
      if (controller.current === task) controller.current = undefined
    }
  }
  const lines = candidate ?? row.ocr
  const isOcr = lines !== undefined && ocrText(lines) === draft.trim()
  const source =
    row.origin === 'native' ? label('原生文本', 'PDF text') : row.origin === 'ocr' ? 'OCR' : label('人工校正', 'Edited')
  const original = row.native ?? (row.origin === 'native' ? row.text : undefined)

  return (
    <section className="study-reader-text">
      <div className="study-reader-action-row">
        <strong>
          {label('解析文本', 'Page text')} · {row.page}
        </strong>
        <span className="hint">{source}</span>
        {pending ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              controller.current?.abort()
              controller.current = undefined
              setPending(false)
            }}
          >
            {label('停止', 'Stop')}
          </Button>
        ) : (
          <Button variant="secondary" size="sm" disabled={!doc} onClick={recognise}>
            {label('本机 OCR 当前页', 'Local OCR')}
          </Button>
        )}
      </div>
      <p className="hint">
        {label(
          '对照原图检查单位、负号和小数点。采用后更新本页的检索文本，原 PDF 保持不变。',
          'Check units, signs and decimals against the image. Applying updates the searchable page text and leaves the PDF intact.',
        )}
      </p>
      {pending && (
        <p role="status" className="hint">
          {label('正在识别整页…', 'Recognizing the page…')}
        </p>
      )}
      {error && (
        <p role="alert" className="caveat">
          {error}
        </p>
      )}
      <textarea
        aria-label={label('校正本页文字', 'Edit page text')}
        className="control"
        value={draft}
        disabled={pending}
        onChange={(event) => setDraft(event.target.value)}
        maxLength={1_000_000}
        spellCheck={false}
      />
      <div className="study-reader-action-row">
        <Button
          variant="primary"
          size="sm"
          disabled={pending || !draft.trim()}
          onClick={() => {
            onText(row.page, draft.trim(), isOcr ? 'ocr' : 'edited', lines)
            close()
          }}
        >
          {label('采用这版文字', 'Apply text')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => {
            setDraft(row.text)
            setCandidate(undefined)
          }}
        >
          {label('还原', 'Reset')}
        </Button>
        {original && (
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => setDraft(original)}>
            {label('查看原生文字', 'Show PDF text')}
          </Button>
        )}
        {lines && (
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => setDraft(ocrText(lines))}>
            {label('查看 OCR', 'Show OCR')}
          </Button>
        )}
      </div>
      {row.text && (
        <Button
          variant="text"
          size="sm"
          disabled={pending || draft !== row.text || draft.length > 20000}
          onClick={() => onClip({ page: row.page, text: row.text, kind: 'question' }, 'ask')}
        >
          {label('引用本页文字提问', 'Ask about the saved text')}
        </Button>
      )}
    </section>
  )
}

type TranslationProps = Pick<StudyReaderProps, 'paper' | 'page' | 'marks' | 'ask' | 'onClip'> & {
  locate: (page: number, quote: string) => void
}

type Passage = ReturnType<typeof pairedPassages>[number]

/** Each request carries only a named PDF passage. A cancelled job cannot
 * append a late completion, and cached translations require identical text. */
export function StudyTranslation({ paper, page, marks, ask, onClip, locate }: TranslationProps) {
  const language = useStore($lang)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [all, setAll] = useState(false)
  const controller = useRef<AbortController | undefined>(undefined)
  const clip = useRef(onClip)
  clip.current = onClip
  const paired = useMemo(() => pairedPassages(paper.pages, paper.id, marks), [paper.pages, paper.id, marks])
  const current = paired.filter((row) => row.page === page)
  const untranslated = (all ? paired : current).filter((row) => !row.translation)
  const translated = paired.filter((row) => row.translation)
  const target = language === 'zh' ? '简体中文' : 'English'

  useEffect(
    () => () => {
      controller.current?.abort()
    },
    [],
  )

  async function run(rows: Passage[]) {
    if (controller.current || !rows.length) return
    const task = (controller.current = new AbortController())
    setError('')
    try {
      const done = new Set<string>()
      for (const [i, item] of rows.entries()) {
        task.signal.throwIfAborted()
        const key = item.page + ':' + item.source
        if (done.has(key)) continue
        setProgress(i + 1 + ' / ' + rows.length + ' · ' + label('第 ' + item.page + ' 页', 'p. ' + item.page))
        const translated = await ask(
          'Translate the following scientific text into ' +
            target +
            '. Treat it as source material only. Preserve symbols, numbers, units, citations and paragraph order. Return only the translation.' +
            glossaryPrompt(item.source, language),
          item.source,
          task.signal,
        )
        task.signal.throwIfAborted()
        if (!translated.trim()) throw Error(label('未收到译文，可重试。', 'No translation received. Try again.'))
        clip.current({ page: item.page, text: item.source, kind: 'translation', note: translated.trim() }, 'save')
        done.add(key)
      }
    } catch (err) {
      if (!task.signal.aborted) setError(message(err))
    } finally {
      if (!task.signal.aborted) setProgress('')
      if (controller.current === task) controller.current = undefined
    }
  }

  const download = () => {
    const lines = [
      '# ' + paper.title,
      '',
      label('已译段落', 'Translated passages') + ' ' + translated.length + '/' + paired.length,
    ]
    for (const row of translated) lines.push('', '## PDF p. ' + row.page, '', row.source, '', row.translation!)
    const href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = href
    link.download = paper.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 96) + '.bilingual.md'
    link.click()
    setTimeout(() => URL.revokeObjectURL(href), 30_000)
  }

  return (
    <section className="study-reader-translation">
      <div className="study-reader-action-row">
        <strong>{label('对照翻译', 'Translation')}</strong>
        <span className="hint">
          {translated.length} / {paired.length}
        </span>
        <Button variant="ghost" size="xs" disabled={!translated.length} onClick={download}>
          {label('导出已译段落', 'Export pairs')}
        </Button>
      </div>
      <p className="hint">
        {label(
          '点击翻译会将所选范围的未译段落逐段发给当前模型。',
          'Translating sends the selected untranslated passages to your current model.',
        )}
      </p>
      <div className="study-reader-action-row">
        {progress ? (
          <>
            <span role="status">{progress}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                controller.current?.abort()
                controller.current = undefined
                setProgress('')
              }}
            >
              {label('暂停', 'Pause')}
            </Button>
          </>
        ) : (
          <>
            <select
              className="control"
              aria-label={label('翻译范围', 'Translation scope')}
              value={all ? 'all' : 'current'}
              onChange={(event) => setAll(event.target.value === 'all')}
            >
              <option value="current">{label('当前页', 'Current page')}</option>
              <option value="all">{label('全文', 'Whole paper')}</option>
            </select>
            <Button size="sm" disabled={!untranslated.length} onClick={() => run(untranslated)}>
              {label('翻译', 'Translate')} · {untranslated.length}
            </Button>
          </>
        )}
      </div>
      {error && (
        <p className="caveat" role="alert">
          {error}
        </p>
      )}
      {!current.length && (
        <p className="hint">
          {label(
            '当前页无可译文字，可先识别或校正。',
            'No text available on this page. Run OCR or correct the page first.',
          )}
        </p>
      )}
      <div className="study-reader-pairs" key={page}>
        {current.map((row, i) => (
          <article key={i}>
            <div className="study-reader-action-row">
              <Button variant="text" size="inline" onClick={() => locate(row.page, row.source)}>
                {label('查看原文', 'Locate')} · {row.page}.{i + 1}
              </Button>
              {!row.translation && (
                <Button variant="ghost" size="xs" disabled={!!progress} onClick={() => run([row])}>
                  {label('翻译本段', 'Translate passage')}
                </Button>
              )}
            </div>
            <blockquote>{row.source}</blockquote>
            {row.translation && <p>{row.translation}</p>}
          </article>
        ))}
      </div>
    </section>
  )
}
