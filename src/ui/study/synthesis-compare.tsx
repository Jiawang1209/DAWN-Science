import { useState } from 'react'
import { Button } from '../primitives.js'
import { downloadResult } from '../result-check.js'
import { Modal } from './common.js'
import {
  bindClaim,
  cellKey,
  columns,
  pendingLink,
  rowsFor,
  type Comparison,
  type StudyUnit,
} from './synthesis-model.js'
import { blankUnit, compareField, studyTable } from './synthesis-units.js'
import { safeCsv, stateLabels } from './synthesis-export.js'
import { label as l, type SynthesisPageProps } from './synthesis-store.js'

export function StudyComparison(
  props: SynthesisPageProps & { initialField?: string; onCell?: (row: Comparison, field: string) => void },
) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" size="sm" disabled={!props.papers.length} onClick={() => setOpen(true)}>
        {l('研究分组与差异', 'Studies & differences')}
      </Button>
      {open && <ComparisonView {...props} close={() => setOpen(false)} />}
    </>
  )
}

function ComparisonView({
  ledger,
  sources,
  edit,
  english,
  papers,
  close,
  onOpen,
  onCell,
  initialField,
}: SynthesisPageProps & {
  close: () => void
  initialField?: string
  onCell?: (row: Comparison, field: string) => void
}) {
  const fields = columns(ledger)
  const [fieldId, focus] = useState(initialField || fields.find((f) => f.id === 'f3')?.id || fields[0]!.id)
  const [page, turn] = useState(0)
  const [editing, keep] = useState('')
  const [view, filter] = useState<'all' | 'different' | 'shared' | 'gap' | 'unknown'>('all')
  const [checked, select] = useState<string[]>([])
  const [text, write] = useState('')
  const [success, report] = useState('')
  const [sectionId, choose] = useState(ledger.activeSection)
  const field = fields.find((f) => f.id === fieldId) ?? fields[0]!
  const index = english ? 1 : 0
  const rows = rowsFor(ledger, papers)
  const byId = new Map(papers.map((p) => [p.id, p]))
  const { results, unassigned, secondary, conflicts, gaps, incomplete, shared, distribution } = compareField(
    rows,
    field,
    sources,
  )
  const mixed = new Set(conflicts.flatMap((r) => r.group.map((a) => a.id)))
  const visible = rows.filter((row) => {
    if (row.id === editing) return true
    if (view === 'different') return mixed.has(row.id)
    if (view === 'shared') return shared.has(row.id)
    if (view === 'gap') return !row.unit?.secondary && sources.get(cellKey(row.id, field.id))?.state !== 'verified'
    if (view === 'unknown') return !row.unit?.secondary && !row.unit?.study.trim()
    return true
  })
  const size = 40
  const current = Math.min(page, Math.max(0, Math.ceil(visible.length / size) - 1))
  const section = ledger.sections.find((s) => s.id === sectionId) ?? ledger.sections[0]!
  const active = section.claims.find((c) => c.id === ledger.activeClaim) ?? section.claims[0]
  const valid = checked.filter((k) => sources.get(k)?.state === 'verified')
  const extra = valid.filter((k) => !active?.links.some((link) => link.key === k))
  function assign(row: Comparison, patch: Partial<StudyUnit>) {
    edit((s) => ({ ...s, units: { ...s.units, [row.id]: { ...(s.units?.[row.id] ?? blankUnit), ...patch } } }))
  }
  function attach(existing: boolean) {
    const claim =
      existing && active
        ? { ...active, links: [...active.links, ...extra.map(pendingLink)] }
        : bindClaim(text.trim(), valid)
    edit((s) => ({
      ...s,
      activeSection: section.id,
      activeClaim: claim.id,
      sections: s.sections.map((part) =>
        part.id !== section.id
          ? part
          : {
              ...part,
              claims: existing ? part.claims.map((c) => (c.id === claim.id ? claim : c)) : [...part.claims, claim],
            },
      ),
    }))
    select([])
    if (!existing) write('')
    report(l('已关联到综述，逐项判定支持程度后再引用。', 'Linked to the review. Assess each source before citing.'))
  }
  function download() {
    downloadResult(
      new Blob([safeCsv(studyTable(ledger, papers, english))], { type: 'text/csv;charset=utf-8' }),
      'DAWN-studies.csv',
    )
  }
  return (
    <Modal close={close} title={l('研究分组与差异', 'Studies & differences')}>
      <div className="syn-research syn-column">
        <p>
          {l(
            '同一试验、同源样本或多篇报告填相同研究编号。共用对照时再填相同对照编号。重复报告保留供引用，另行标注后不参与计数。未分组的比较不计入独立研究。',
            'Reuse a study ID for reports from the same trial or cohort. Match control IDs within each study. Unassigned comparisons and marked duplicate reports are excluded from counts.',
          )}
        </p>
        <div className="syn-row">
          <select
            className="control"
            aria-label={l('比较字段', 'Compare field')}
            value={field.id}
            onChange={(e) => {
              focus(e.target.value)
              select([])
              turn(0)
              keep('')
              report('')
            }}
          >
            {fields.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <select
            className="control"
            aria-label={l('筛选比较行', 'Comparison filter')}
            value={view}
            onChange={(e) => {
              filter(e.target.value as typeof view)
              keep('')
              turn(0)
            }}
          >
            <option value="all">{l('所有比较', 'All comparisons')}</option>
            <option value="different">{l('研究内多值', 'Within-study differences')}</option>
            <option value="shared">{l('共享对照', 'Shared controls')}</option>
            <option value="gap">{l('缺已核值', 'Evidence gaps')}</option>
            <option value="unknown">{l('未分组', 'Unassigned')}</option>
          </select>
          <span className="syn-expand">
            {l('独立研究', 'Independent studies')} {results.length} · {l('未分组', 'Unassigned')} {unassigned} ·{' '}
            {l('重复报告', 'Duplicates')} {secondary}
          </span>
          <Button variant="outline" size="sm" onClick={download} disabled={!results.length}>
            {l('独立研究 CSV', 'Studies CSV')}
          </Button>
        </div>
        <div className="syn-summary">
          <strong>{field.name}</strong> · {l('研究内多值', 'Mixed')} {conflicts.length} ·{' '}
          {l('无已核值', 'No confirmed values')} {gaps.length} · {l('部分缺失', 'Incomplete')} {incomplete.length}
          <div>
            {[...distribution].map(([value, list]) => (
              <span key={value}>
                {value} × {list.length} · {list.map((r) => r.study).join(' / ')}　
              </span>
            ))}
          </div>
          {!!gaps.length && (
            <details>
              <summary>{l('缺证据的研究', 'Studies without evidence')}</summary>
              {gaps.map((r) => r.study).join(' / ')}
            </details>
          )}
          {!!conflicts.length && (
            <details>
              <summary>{l('展开研究内差异', 'Show within-study differences')}</summary>
              {conflicts.map((r) => (
                <p key={r.study}>
                  {r.study} · {[...r.values.keys()].join(' ／ ')}
                </p>
              ))}
            </details>
          )}
          <small>
            {l(
              '每项研究最多计一次，取值不同的研究单列。文字差异不代表结论冲突。CSV 按研究和字段各一行，保留多值，不累加样本量。分组改变后，相关论断需重核。',
              'Each study contributes once. Different wording need not indicate disagreement. CSV retains multiple values per study and field without summing sample sizes. Changes require reassessment.',
            )}
          </small>
        </div>
        <datalist id="syn-studies">
          {results.map((r) => (
            <option key={r.study} value={r.study} />
          ))}
        </datalist>
        <div className="syn-research-table">
          <table>
            <thead>
              <tr>
                {[
                  l('论文与比较', 'Paper and comparison'),
                  l('研究编号', 'Study ID'),
                  l('处理组', 'Treatment'),
                  l('对照编号', 'Control ID'),
                  l('重复报告', 'Duplicate'),
                  l('取值与原句', 'Value and excerpt'),
                ].map((name) => (
                  <th key={name}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.slice(current * size, (current + 1) * size).map((row) => {
                const paper = byId.get(row.paperId)!
                const unit = row.unit ?? blankUnit
                const name = [paper.title, row.label].filter(Boolean).join(' · ')
                const key = cellKey(row.id, field.id)
                const source = sources.get(key)
                const data = source?.cell.data
                const numbered = (k: 'study' | 'treatment' | 'control', title: string) => (
                  <td>
                    <input
                      className="control"
                      list={k === 'study' ? 'syn-studies' : undefined}
                      aria-label={title + ' · ' + name}
                      value={unit[k]}
                      maxLength={100}
                      onFocus={() => keep(row.id)}
                      onChange={(e) => assign(row, { [k]: e.target.value })}
                    />
                  </td>
                )
                return (
                  <tr key={row.id}>
                    <td>
                      {name}
                      {shared.has(row.id) && <small>{l('共享对照', 'Shared control')}</small>}
                      {mixed.has(row.id) && <small>{l('研究内多值', 'Multiple values')}</small>}
                    </td>
                    {numbered('study', l('研究编号', 'Study ID'))}
                    {numbered('treatment', l('处理组', 'Treatment'))}
                    {numbered('control', l('对照编号', 'Control ID'))}
                    <td>
                      <input
                        type="checkbox"
                        aria-label={l('重复报告', 'Duplicate') + ' · ' + name}
                        checked={unit.secondary}
                        onChange={(e) => assign(row, { secondary: e.target.checked })}
                      />
                    </td>
                    <td>
                      {source?.state === 'verified' ? (
                        <label className="study-check">
                          <input
                            type="checkbox"
                            aria-label={l('选择证据', 'Select evidence') + ' · ' + name}
                            checked={checked.includes(key)}
                            onChange={(e) =>
                              select(e.target.checked ? [...checked, key] : checked.filter((k) => k !== key))
                            }
                          />
                          {data?.value}
                        </label>
                      ) : (
                        stateLabels[source?.state ?? 'empty'][index]
                      )}
                      {!!data?.quote && (
                        <details>
                          <summary>{l('查看原句', 'Check excerpt')}</summary>
                          {data.quote}
                        </details>
                      )}
                      {data && data.page > 0 && (
                        <Button variant="text" size="xs" onClick={() => onOpen(paper.id, data.page, data.quote)}>
                          {l('原文', 'Source')} · {data.page}
                        </Button>
                      )}
                      {onCell && (
                        <Button
                          variant="text"
                          size="xs"
                          onClick={() => {
                            close()
                            onCell(row, field.id)
                          }}
                        >
                          {l('定位单元格', 'Open cell')}
                        </Button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!visible.length && <p>{l('当前筛选无匹配。', 'No matches.')}</p>}
        </div>
        {visible.length > size && (
          <div className="syn-row">
            <Button disabled={!current} size="xs" onClick={() => turn(current - 1)}>
              {l('上一页', 'Previous')}
            </Button>
            {current + 1} / {Math.ceil(visible.length / size)}
            <Button
              disabled={current + 1 >= Math.ceil(visible.length / size)}
              size="xs"
              onClick={() => turn(current + 1)}
            >
              {l('下一页', 'Next')}
            </Button>
          </div>
        )}
        <div className="syn-row">
          <select
            className="control"
            aria-label={l('目标章节', 'Destination section')}
            value={section.id}
            onChange={(e) => choose(e.target.value)}
          >
            {ledger.sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <input
            className="control syn-expand"
            aria-label={l('新论断', 'New claim')}
            maxLength={8000}
            value={text}
            placeholder={l('勾选证据并写下异同或适用条件', 'Select sources and describe differences or conditions')}
            onChange={(e) => write(e.target.value)}
          />
          <Button size="sm" disabled={!valid.length || !text.trim()} onClick={() => attach(false)}>
            {l('加入综述', 'Add to review')} ({valid.length})
          </Button>
        </div>
        {active && (
          <div className="syn-row">
            <span className="syn-expand">
              {l('本节当前论断', 'Current claim')} · {active.text.slice(0, 140)}
            </span>
            <Button variant="outline" size="xs" disabled={!extra.length} onClick={() => attach(true)}>
              {l('补充到该论断', 'Link to claim')} ({extra.length})
            </Button>
          </div>
        )}
        {success && <p role="status">{success}</p>}
      </div>
    </Modal>
  )
}
