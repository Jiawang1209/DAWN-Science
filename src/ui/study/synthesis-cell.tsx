import { useState } from 'react'
import { Button } from '../primitives.js'
import type { StudyPaper } from './types.js'
import {
  attestation,
  cellKey,
  choices,
  extractSource,
  locate,
  original,
  updateCell,
  validValue,
  type Comparison,
  type Evidence,
  type EvidenceStatus,
  type Field,
  type Ledger,
} from './synthesis-model.js'
import { unitLabel } from './synthesis-units.js'
import { stateLabels } from './synthesis-export.js'
import { label, type SynthesisPageProps } from './synthesis-store.js'

type Draft = Ledger['drafts'][string]
export function CellEditor({
  props,
  paper,
  row,
  field,
  next,
  close,
}: {
  props: SynthesisPageProps
  paper: StudyPaper
  row: Comparison
  field: Field
  next: () => void
  close: () => void
}) {
  const { ledger, edit, sources, english, onSend, onOpen } = props
  const key = cellKey(row.id, field.id)
  const source = sources.get(key),
    saved = source?.cell.data,
    draft = ledger.drafts[key]
  const active: Draft = draft ?? saved ?? { page: paper.pages[0]?.page ?? 0, value: '', quote: '', note: '' }
  const { page, value, quote, note } = active
  const [finding, setFinding] = useState('')
  const update = (patch: Partial<Draft>) => {
    setFinding('')
    const data = { page, value, quote, note, ...patch }
    edit((current) => ({ ...current, drafts: { ...current.drafts, [key]: data } }))
  }
  const checked = attestation(paper, page, quote)
  const canVerify = validValue(field, value) && checked.matched
  const chosen = choices(value)
  const currentPage = original(paper, page)
  const marks = props.marks.filter((m) => m.paperId === paper.id && m.kind !== 'translation' && m.text.trim())
  const reset = (state: Ledger) => {
    const drafts = { ...state.drafts }
    delete drafts[key]
    return { ...state, drafts }
  }
  function save(status: EvidenceStatus) {
    if (status === 'verified' && !canVerify) return
    const data: Evidence = {
      value: value.trim(),
      note: note.trim(),
      page,
      quote: quote.trim(),
      status,
      at: Date.now(),
      stamp: checked.stamp,
      origin: checked.origin,
      author: draft ? (draft.scope ? 'model' : 'manual') : (saved?.author ?? 'manual'),
      scope: draft?.scope ?? (!draft && saved ? saved.scope : page ? 'PDF p. ' + page : 'Abstract'),
    }
    edit((s) => updateCell(reset(s), key, data))
  }
  const display = source?.state ?? 'empty'
  const current = display === 'verified' && !draft && canVerify
  const handoff = (kind: 'quote' | 'pin') => {
    if (!current) return
    const content = [
      row.label,
      row.unit && unitLabel(row, english),
      field.name + ' · ' + value,
      (page ? 'PDF p. ' + page : label('仅摘要', 'Abstract only')) + ' · “' + quote + '”',
      note && label('个人备注 · ', 'Personal note · ') + note,
    ]
      .filter(Boolean)
      .join('\n')
    onSend(paper.id, page, content, kind)
  }
  const seek = () => {
    const hit = locate(extractSource(paper, Number.MAX_SAFE_INTEGER), quote)
    if (hit === undefined)
      setFinding(label('无唯一匹配，请手动选择原页。', 'No unique match. Choose the page manually.'))
    else update({ page: hit })
  }
  return (
    <aside className="syn-side syn-column syn-editor" aria-label={label('核对证据', 'Check evidence')}>
      <div className="syn-row syn-editor-head">
        <strong>{field.name}</strong>
        <Button size="xs" variant="ghost" onClick={next}>
          {label('下一篇', 'Next paper')}
        </Button>
        <Button size="xs" variant="ghost" onClick={close}>
          {label('收起', 'Close')}
        </Button>
      </div>
      <div className="syn-column syn-editor-content">
        <p className="syn-muted">
          {paper.title}
          {row.label ? ' · ' + row.label : ''}
        </p>
        {field.hint && <p>{field.hint}</p>}
        <div className="syn-row">
          <span data-state={display}>{stateLabels[display][english ? 1 : 0]}</span>
          {saved && (
            <small className="syn-muted">
              {saved.author === 'model' ? 'AI' : label('人工', 'Manual')} · {saved.scope}
            </small>
          )}
          {draft && (
            <Button variant="text" size="xs" onClick={() => edit(reset)}>
              {label('放弃草稿', 'Revert draft')}
            </Button>
          )}
        </div>
        {draft?.scope && (
          <small>
            {label(
              'AI 新候选，原记录保留到确认或保存时。',
              'New AI candidate. Existing decision unchanged until saved.',
            )}{' '}
            · {draft.scope}
          </small>
        )}
        {saved && draft && (
          <details open={!!draft.scope}>
            <summary>{label('查看原记录', 'Saved record')}</summary>
            <p>{saved.value}</p>
            <blockquote>{saved.quote}</blockquote>
          </details>
        )}
        {field.options ? (
          <div>
            <span>{label('提取值', 'Value')}</span>
            {field.multiple ? (
              <div className="syn-row">
                {field.options.map((option) => (
                  <label key={option}>
                    <input
                      type="checkbox"
                      checked={chosen.includes(option)}
                      onChange={(e) => {
                        const selected = e.target.checked
                          ? [...chosen, option]
                          : chosen.filter((item) => item !== option)
                        update({ value: field.options!.filter((item) => selected.includes(item)).join(' · ') })
                      }}
                    />{' '}
                    {option}
                  </label>
                ))}
              </div>
            ) : (
              <select
                className="control"
                aria-label={label('提取值', 'Value')}
                value={value}
                onChange={(e) => update({ value: e.target.value })}
              >
                <option value="">{label('选择取值…', 'Choose a value…')}</option>
                {field.options.map((item) => (
                  <option value={item} key={item}>
                    {item}
                  </option>
                ))}
              </select>
            )}
            {value && !validValue(field, value) && (
              <p className="syn-danger">
                {label('请核对选项外的值', 'Check unexpected value')} · {value}
              </p>
            )}
          </div>
        ) : (
          <label>
            {label('提取值', 'Value')}
            <textarea
              className="control"
              rows={2}
              value={value}
              maxLength={4000}
              onChange={(e) => update({ value: e.target.value })}
              placeholder={label('保留单位和统计口径', 'Include units and definitions')}
            />
          </label>
        )}
        {marks.length > 0 && (
          <select
            className="control"
            aria-label={label('引用阅读摘录', 'Use a clipping')}
            value=""
            onChange={(e) => {
              const mark = marks.find((m) => m.id === e.target.value)
              if (mark) update({ page: mark.page, quote: mark.text.slice(0, 6000) })
            }}
          >
            <option value="">{label('从本篇摘录选择…', 'Use a clipping…')}</option>
            {marks.map((m) => (
              <option key={m.id} value={m.id}>
                p. {m.page} · {m.text.slice(0, 50)}
              </option>
            ))}
          </select>
        )}
        <label>
          {label('原文短摘', 'Exact excerpt')}
          <textarea
            className="control"
            rows={3}
            maxLength={6000}
            value={quote}
            onChange={(e) => update({ quote: e.target.value })}
            placeholder={label('粘贴原句，可自动查找所在页', 'Paste a sentence to locate its page')}
          />
        </label>
        <div className="syn-row">
          <select
            className="control"
            value={page}
            aria-label={label('来源页', 'Source page')}
            onChange={(e) => update({ page: Number(e.target.value) })}
          >
            {(!page || paper.abstract) && <option value={0}>{label('摘要', 'Abstract')}</option>}
            {paper.pages.map((p) => (
              <option key={p.page} value={p.page}>
                p. {p.page}
                {p.origin === 'ocr' ? ' · OCR' : ''}
              </option>
            ))}
          </select>
          <Button size="xs" variant="outline" disabled={!quote.trim()} onClick={seek}>
            {label('定位原句', 'Locate')}
          </Button>
          {page > 0 && (
            <Button size="xs" variant="text" onClick={() => onOpen(paper.id, page, quote)}>
              {label('看原页', 'Open page')}
            </Button>
          )}
        </div>
        {finding && <small>{finding}</small>}
        <small data-state={checked.matched ? 'verified' : 'stale'}>
          {!currentPage?.text.trim()
            ? label('本页无可核文字，请先解析或 OCR。', 'No text. Parse the page or use OCR.')
            : !quote.trim()
              ? label('缺少可定位的原句。', 'No excerpt to verify.')
              : current
                ? label('原句匹配，取值已经人工确认。', 'Text matched. Value manually confirmed.')
                : checked.matched
                  ? label('原句匹配，仍需人工核对取值。', 'Text matched. Verify the value manually.')
                  : label('引文未匹配，检查页码、单位与符号。', 'No match. Check page, units and operators.')}
        </small>
        {!!currentPage?.text && (
          <details>
            <summary>{page ? label('本页文字', 'Page text') : label('原始摘要', 'Original abstract')}</summary>
            <blockquote className="syn-source-text">{currentPage.text}</blockquote>
          </details>
        )}
        <label>
          {label('核对说明', 'Review note')}
          <textarea
            className="control"
            rows={2}
            maxLength={3000}
            value={note}
            onChange={(e) => update({ note: e.target.value })}
            placeholder={label('单位、矛盾、修订原因…', 'Units, conflicts or corrections…')}
          />
        </label>
        {!!source?.cell.history.length && (
          <details>
            <summary>
              {label('修订历史', 'Revisions')} · {source.cell.history.length}
            </summary>
            {source.cell.history.map((old, i) => (
              <div className="syn-item" key={i}>
                <small>
                  {new Date(old.at).toLocaleString()} · {stateLabels[old.status][english ? 1 : 0]}
                </small>
                <p>{old.value}</p>
                <blockquote>{old.quote}</blockquote>
                <p>{old.note}</p>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => update({ value: old.value, quote: old.quote, page: old.page, note: old.note })}
                >
                  {label('作新草稿', 'Restore as draft')}
                </Button>
              </div>
            ))}
          </details>
        )}
      </div>
      <div className="syn-row syn-decisions">
        {!current && (
          <Button size="sm" variant="primary" disabled={!canVerify} onClick={() => save('verified')}>
            {label('确认取值', 'Confirm value')}
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => save('candidate')}>
          {label('存为待核', 'Save pending')}
        </Button>
        <select
          className="control"
          aria-label={label('其他判定', 'Other decision')}
          value=""
          onChange={(e) => {
            const status = e.target.value
            if (status === 'conflict' || status === 'missing' || status === 'figure' || status === 'rejected')
              save(status)
          }}
        >
          <option value="">{label('更多', 'More')}</option>
          {(['conflict', 'figure', 'missing', 'rejected'] as const).map((s) => (
            <option key={s} value={s}>
              {stateLabels[s][english ? 1 : 0]}
            </option>
          ))}
        </select>
      </div>
      {current && (
        <div className="syn-row syn-transfer">
          <Button size="sm" onClick={() => handoff('pin')}>
            {label('在 IDE 旁看', 'Pin to IDE')}
          </Button>
          <Button size="sm" onClick={() => handoff('quote')}>
            {label('引用到会话', 'Cite in chat')}
          </Button>
        </div>
      )}
    </aside>
  )
}
