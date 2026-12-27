import { useEffect, useRef, type ReactNode } from 'react'
import { $lang } from '../i18n/index.js'
import { textCount, pageCount } from './catalog.js'
import { Button } from '../primitives.js'
import { 关闭图标 } from '../icons.js'
import type { StudyPaper, StudyMarkKind } from './types.js'

export const x = (zh: string, en: string) => ($lang.get() === 'zh' ? zh : en)
export const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
export const kindLabel = (kind: StudyMarkKind) =>
  ({
    method: x('方法', 'Method'),
    question: x('疑问', 'Question'),
    intro: x('导言', 'Introduction'),
    translation: x('译文', 'Translation'),
    highlight: x('高亮', 'Highlight'),
    figure: x('图表', 'Figure'),
    result: x('结论', 'Result'),
    note: x('笔记', 'Note'),
  })[kind]
export const coverage = (p: StudyPaper) => {
  if (!p.hasPdf) return p.abstract ? x('仅摘要', 'Abstract') : x('仅题录', 'Metadata')
  return textCount(p) + ' / ' + pageCount(p) + x(' 页可检索', ' searchable')
}
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      className="study-dialog"
      data-tooltip-portal=""
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="study-row">
        <h2>{title}</h2>
        <Button variant="ghost" size="icon" data-tooltip={x('关闭', 'Close')} aria-label={x('关闭', 'Close')} onClick={close}>
          <关闭图标 />
        </Button>
      </div>
      {children}
    </dialog>
  )
}
export function goLabel(page: number) {
  return page ? x('第 ' + page + ' 页', 'p. ' + page) : x('摘要', 'Abstract')
}
