import { useState } from 'react'
import { Button } from '../primitives.js'
import { x, message } from './common.js'
import type { Ledger } from './synthesis-model.js'
import type { SynthesisPageProps } from './synthesis-store.js'
import type { Manuscript } from './synthesis-writing.js'
import { wordChanges, adoptWordChanges, type WordReview } from './word-roundtrip.js'
import './word-review.css'

type Props = Pick<SynthesisPageProps, 'ledger' | 'edit'> & { draft: Manuscript }
export function WordReviewPane({ draft, ledger, edit }: Props) {
  const [review, preview] = useState<{ from: Ledger; result: WordReview }>()
  const [pending, wait] = useState(false)
  const [status, report] = useState('')
  const [accepted, choose] = useState<string[]>([])
  async function load(file: File) {
    wait(true)
    report('')
    choose([])
    preview(undefined)
    try {
      if (!/\.docx$/i.test(file.name) || file.size > 24 * 1024 ** 2)
        throw Error(x('请选择 24 MiB 以内的 DOCX 副本', 'Select a DOCX copy up to 24 MiB'))
      const result = await wordChanges(await file.arrayBuffer(), draft)
      preview({ from: ledger, result })
    } catch (error) {
      report(message(error))
    } finally {
      wait(false)
    }
  }
  const rows = review?.result
  const selected = rows?.changes.filter((c) => accepted.includes(c.id) && !c.problem) ?? []
  const outdated = review?.from !== ledger
  return (
    <details className="syn-word-compare">
      <summary>{x('核对 Word 修订稿', 'Compare Word revisions')}</summary>
      <p>
        {x(
          '先勾选动态引文导出。在 Word 中保留书签和引文，完成修订后另存为 DOCX。按原论断比对，只采纳勾选的正文。新增、删除、跨段文字和引文调整需手动处理。',
          'Export with dynamic fields. Retain bookmarks and citations, resolve tracked edits and save as DOCX. Review text only. Handle added or deleted paragraphs and citation changes manually.',
        )}
      </p>
      <input
        aria-label={x('选择 Word 修订稿', 'Choose revised Word file')}
        type="file"
        accept=".docx"
        disabled={pending}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void load(file)
          e.target.value = ''
        }}
      />
      {pending && <span>{x('本地对照中…', 'Comparing locally…')}</span>}
      {status && <p role="status">{status}</p>}
      {rows && (
        <>
          <p>
            {x('在导出范围匹配', 'Matched')} {rows.matched} · {x('未改', 'Unchanged')} {rows.unchanged} ·{' '}
            {x('文档中未匹配书签', 'Unknown bookmarks')} {rows.unmatched}
          </p>
          {rows.missing > 0 && (
            <p className="syn-danger">
              {x(
                '本地论断没有对应书签，可能是筛选、删除或书签丢失。已保留本地内容。',
                'Local claims without a bookmark. Check filtering, deletion or missing bookmarks. Local text has been kept.',
              ) +
                ' · ' +
                rows.missing}
            </p>
          )}
          {outdated && (
            <p className="syn-danger">
              {x('本地内容有变化，请重新选择文件。', 'Local draft changed. Choose the file again.')}
            </p>
          )}
          <div className="syn-word-list">
            {rows.changes.map((c) => (
              <article key={c.id}>
                <label className="study-check">
                  <input
                    type="checkbox"
                    disabled={outdated || !!c.problem}
                    checked={accepted.includes(c.id)}
                    onChange={(e) =>
                      choose(e.target.checked ? [...accepted, c.id] : accepted.filter((id) => id !== c.id))
                    }
                  />
                  {x('采纳正文', 'Use text')} · {c.section}
                </label>
                <p>
                  <b>DAWN　</b>
                  {c.before}
                </p>
                <p>
                  <b>Word　</b>
                  {c.after || '—'}
                </p>
                {c.problem && <p className="syn-danger">{c.problem}</p>}
              </article>
            ))}
          </div>
          {!!rows.changes.length && (
            <div className="syn-row">
              <Button
                size="sm"
                disabled={outdated || !selected.length}
                onClick={() => {
                  edit((current) => (current === review.from ? adoptWordChanges(current, selected) : current))
                  report(x('已采纳所选正文，相关依据需重新核对。', 'Text applied. Review evidence again.'))
                  preview(undefined)
                  choose([])
                }}
              >
                {x('采纳并重置依据判定', 'Apply and reset judgments')} · {selected.length}
              </Button>
              <small>
                {x(
                  '保留证据链接及笔记，改过的论断转为待核。',
                  'Evidence links and notes remain. Changed claims need review.',
                )}
              </small>
            </div>
          )}
        </>
      )}
    </details>
  )
}
