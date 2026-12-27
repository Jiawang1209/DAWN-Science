import { useState } from 'react'
import { Button } from '../primitives.js'
import { Modal, goLabel, x } from './common.js'
import type { StudyPaper, StudyPage } from './types.js'

export interface ReparsePreview {
  id: string
  title: string
  before: StudyPage[]
  after: StudyPage[]
  changed: number[]
  protected: number
  restoring: boolean
}
export function pageUpgrade(p: StudyPaper, parsed: StudyPage[], restoring = false): ReparsePreview {
  const map = new Map(parsed.map((page) => [page.page, page]))
  if (!restoring && (map.size !== p.pages.length || p.pages.some((pg) => !map.has(pg.page))))
    throw Error(x('页数发生变化，已保留原记录', 'The page count changed. Kept the existing record.'))
  const changed: number[] = []
  let protectedPages = 0
  const after = p.pages.map((old) => {
    const next = map.get(old.page)
    if (!next) return old
    if (old.origin !== 'native' || (!restoring && !next.text.trim() && old.text.trim())) {
      protectedPages++
      return old
    }
    if (
      old.text === next.text &&
      old.heading === next.heading &&
      JSON.stringify(old.layout) === JSON.stringify(next.layout)
    )
      return old
    changed.push(old.page)
    return next
  })
  return { id: p.id, title: p.title, before: p.pages, after, changed, protected: protectedPages, restoring }
}

export function updatedVersion(paper: StudyPaper, preview: ReparsePreview) {
  if (paper.id !== preview.id || paper.pages !== preview.before)
    throw Error(x('本文已更新，请重新预览', 'The paper changed. Preview again.'))
  if (!preview.changed.length) return paper
  const changed = new Set(preview.changed)
  const { priorLayout: _old, ...rest } = paper
  return {
    ...rest,
    modified: Date.now(),
    pages: preview.after,
    ...(!preview.restoring ? { priorLayout: paper.pages.filter((p) => changed.has(p.page)) } : {}),
  }
}
export function UpgradePreview({
  plan,
  apply,
  close,
}: {
  plan: ReparsePreview
  apply: () => Promise<void>
  close: () => void
}) {
  const [index, choose] = useState(0)
  const [saving, wait] = useState(false)
  const n = plan.changed[index]
  return (
    <Modal
      title={plan.restoring ? x('恢复上次解析', 'Restore previous text') : x('预览重新解析', 'Preview reparse')}
      close={() => {
        if (!saving) close()
      }}
    >
      <strong>{plan.title}</strong>
      <p>
        {x('涉及页面', 'Changed pages')} · {plan.changed.length} / {plan.before.length}　{x('保留原内容', 'Protected')}{' '}
        · {plan.protected}
      </p>
      <p>
        {x(
          '仅更新原生文本和版面。保留原 PDF、OCR、人工校正、笔记和题录。原文变化时需要重新核对摘录和证据。',
          'Only native text and layout change. The PDF, OCR, corrections, notes and metadata stay intact. Recheck evidence when its source changes.',
        )}
      </p>
      {!!n && (
        <>
          <select
            aria-label={x('查看变更页', 'Review changes')}
            value={index}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {plan.changed.map((pg, i) => (
              <option key={pg} value={i}>
                {goLabel(pg)}
              </option>
            ))}
          </select>
          <div className="study-before-after">
            {[plan.before, plan.after].map((pages, i) => (
              <section key={i}>
                <strong>{i === 0 ? x('当前', 'Current') : x('采用后', 'Proposed')}</strong>
                <pre>{pages[n - 1]!.text || x('无原生文字', 'No native text')}</pre>
              </section>
            ))}
          </div>
          {!plan.restoring && (
            <small>
              {x(
                '只保留上一版解析供恢复。文字相同时，变化可能仅涉及阅读顺序、分栏或定位信息。',
                'One earlier version is retained. Changes may be limited to layout or anchors.',
              )}
            </small>
          )}
        </>
      )}
      {!n && <p>{x('没有需要替换的页面。', 'No pages to replace.')}</p>}
      <div className="study-actions">
        <Button size="sm" variant="outline" disabled={saving} onClick={close}>
          {x('关闭', 'Close')}
        </Button>
        {!!n && (
          <Button
            size="sm"
            variant="primary"
            disabled={saving}
            onClick={() => {
              wait(true)
              void apply()
            }}
          >
            {plan.restoring ? x('确认恢复', 'Restore') : x('采用新版解析', 'Apply new text')}
          </Button>
        )}
      </div>
    </Modal>
  )
}
