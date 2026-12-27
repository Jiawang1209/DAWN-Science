import { useState } from 'react'
import { Button } from '../primitives.js'
import { Modal, goLabel, x } from './common.js'
import type { StudyPaper, StudyPage } from './types.js'

const fields = {
  title: ['题名', 'Title'],
  authors: ['作者', 'Authors'],
  year: ['年份', 'Year'],
  doi: ['DOI', 'DOI'],
  abstract: ['摘要', 'Abstract'],
} as const
type Key = keyof typeof fields
export interface ReparsePreview {
  suggestions: { field: Key; before: string; after: string }[]
  id: string
  title: string
  before: StudyPage[]
  after: StudyPage[]
  changed: number[]
  protected: number
  restoring: boolean
}
export function pageUpgrade(
  p: StudyPaper,
  parsed: StudyPage[],
  restoring = false,
  metadata?: StudyPaper,
): ReparsePreview {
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
  const suggestions =
    !restoring && metadata
      ? (Object.keys(fields) as Key[]).flatMap((field) => {
          const before = p[field],
            after = metadata[field].trim()
          return after && before.trim() !== after ? [{ field, before, after }] : []
        })
      : []
  return {
    suggestions,
    id: p.id,
    title: p.title,
    before: p.pages,
    after,
    changed,
    protected: protectedPages,
    restoring,
  }
}

export function updatedVersion(paper: StudyPaper, preview: ReparsePreview, selected: Key[] = []) {
  if (paper.id !== preview.id || paper.pages !== preview.before)
    throw Error(x('本文已更新，请重新预览', 'The paper changed. Preview again.'))
  const edits: Partial<Pick<StudyPaper, Key>> = {}
  for (const s of preview.suggestions) {
    if (!selected.includes(s.field)) continue
    if (paper[s.field] !== s.before) throw Error(x('题录已更新，请重新预览', 'Metadata changed. Preview again.'))
    edits[s.field] = s.after
  }
  if (!preview.changed.length) return Object.keys(edits).length ? { ...paper, ...edits, modified: Date.now() } : paper
  const changed = new Set(preview.changed)
  const { priorLayout: _old, ...rest } = paper
  return {
    ...rest,
    ...edits,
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
  apply: (fields: Key[]) => Promise<void>
  close: () => void
}) {
  const [selected, select] = useState<Key[]>([])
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
          '默认只更新原生文本和版面。保留原 PDF、OCR、人工校正、笔记和未勾选的题录。原文变化时需要重新核对摘录和证据。',
          'By default only native text and layout change. The PDF, OCR, corrections, notes and unselected fields stay intact. Recheck evidence when its source changes.',
        )}
      </p>
      {!!plan.suggestions.length && (
        <details>
          <summary>
            {x('逐项核对题录', 'Compare metadata')} · {plan.suggestions.length}
          </summary>
          <small>
            {x(
              '默认全部保留。勾选后才会替换该项。恢复上次解析只恢复页面，不撤销题录修改。',
              'Select fields to replace. Restoring previous pages does not undo metadata edits.',
            )}
          </small>
          {plan.suggestions.map(({ field, before, after }) => (
            <section key={field}>
              <label className="study-check">
                <input
                  type="checkbox"
                  disabled={saving}
                  checked={selected.includes(field)}
                  onChange={(e) =>
                    select(e.target.checked ? [...selected, field] : selected.filter((f) => f !== field))
                  }
                />
                {x('采用新', 'Replace ') + x(fields[field][0], fields[field][1])}
              </label>
              <div className="study-before-after">
                <section>
                  <strong>{x('当前', 'Current')}</strong>
                  <pre>{before || '—'}</pre>
                </section>
                <section>
                  <strong>{x('采用后', 'Proposed')}</strong>
                  <pre>{after}</pre>
                </section>
              </div>
            </section>
          ))}
        </details>
      )}
      {!!n && (
        <>
          <select
            className="control"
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
        {(!!n || !!selected.length) && (
          <Button
            size="sm"
            variant="primary"
            disabled={saving}
            onClick={() => {
              wait(true)
              void apply(selected)
            }}
          >
            {plan.restoring
              ? x('确认恢复', 'Restore')
              : !n
                ? x('更新选中题录', 'Update selected fields')
                : x('采用新版解析', 'Apply new text')}
          </Button>
        )}
      </div>
    </Modal>
  )
}
