import { DiscussionTools } from './discussion-tools.js'
import { useLayoutEffect, useEffect, useState, useMemo, useRef } from 'react'
import {
  distill,
  readable,
  citations,
  singlePrompt,
  bindAnswer,
  distillPrompt,
  purposes,
  topicTerms,
  type Citation,
  type Digest,
  type Purpose,
} from './distill.js'
import { Button } from '../primitives.js'
import { x, goLabel, message } from './common.js'
import { downloadText, visitPapers } from './storage.js'
import { safeCsv } from './synthesis-export.js'
import type { ResearchProps } from './research.js'
import type { EvidenceNote } from './research-model.js'
import { outcomeKeys } from './compare-outcomes.js'
import { checkDraft, crossPrompt, facets, questionFromDraft, sourceGroups } from './cross-study.js'
import './distill.css'
const title = (kind: Purpose) =>
  ({
    design: x('设计与方法', 'Methods'),
    sample: x('样本与时段', 'Sample & period'),
    result: x('主要发现', 'Findings'),
    mechanism: x('机制与解释', 'Mechanisms'),
    limit: x('局限与展望', 'Limitations'),
  })[kind]
const kindName = (kind: Digest['kind']) =>
  ({
    review: x('综合研究', 'Evidence synthesis'),
    data: x('数据产品', 'Data product'),
    experiment: x('处理或试验', 'Treatment study'),
    observation: x('观测研究', 'Observation'),
    unclear: x('待判断', 'Unclassified'),
  })[kind]
type Props = ResearchProps & { create: (name: string, evidence: EvidenceNote[], notes?: string) => void }
const batch = 20
const maxSelected = 24
type Review = { cross?: boolean; answer: string; sources: Citation[]; question: string }
export interface DigestSession {
  current?: {
    topic: string
    order: string[]
    rows: Digest[]
    marked: string[]
    prompt: string
    query: string
    focus: string
    which: Purpose | 'all'
    start: number
    strict: boolean
    separate: boolean
    review: Review | undefined
    accepted: number[]
    edits: Record<number, string>
    changing: number
  }
}
// Reading changes progress and sort order. Keep our original source numbers
// only for unchanged documents and the same selection. No disk persistence.
function resume(props: Props) {
  const saved = props.digestSession.current
  if (!saved || saved.topic !== props.topic || saved.order.length !== props.papers.length) return
  const byId = new Map(props.papers.map((p) => [p.id, p]))
  if (!saved.order.every((id) => byId.has(id))) return
  if (
    saved.rows.some(({ paper }) => {
      const p = byId.get(paper.id)!
      const changed = p.deferred ? p.deferred !== paper.deferred : p.pages !== paper.pages
      return changed || p.abstract !== paper.abstract || p.doi !== paper.doi || p.title !== paper.title
    })
  )
    return
  return { saved, papers: saved.order.map((id) => byId.get(id)!) }
}
export function DistillDesk(props: Props) {
  const [initial] = useState(() => resume(props))
  const saved = initial?.saved
  const [initialPool] = useState(props.papers)
  const [query, input] = useState(saved?.query ?? ''),
    [focus, filter] = useState(saved?.focus ?? ''),
    [which, mode] = useState<Purpose | 'all'>(saved?.which ?? 'result')
  const [start, move] = useState(saved?.start ?? 0),
    [rows, show] = useState<Digest[]>(saved?.rows ?? [])
  const [marked, mark] = useState<string[]>(saved?.marked ?? []),
    [prompt, write] = useState(saved?.prompt ?? '')
  const [strict, setStrict] = useState(saved?.strict ?? false)
  const [review, setReview] = useState<Review | undefined>(saved?.review)
  const [separate, perSource] = useState(saved?.separate ?? false),
    [completed, advance] = useState(0)
  const [working, wait] = useState(false),
    [error, warn] = useState('')
  const ctrl = useRef<AbortController | undefined>(undefined)
  const area = useRef<HTMLDivElement>(null)
  const papers = initial && props.papers === initialPool ? initial.papers : props.papers
  const size = Math.min(batch, Math.max(0, papers.length - start))
  const clear = () => {
    mark([])
    setReview(undefined)
    warn('')
    ctrl.current?.abort()
  }
  useEffect(() => {
    if (
      saved &&
      rows === saved.rows &&
      initialPool === props.papers &&
      start === saved.start &&
      focus === saved.focus &&
      strict === saved.strict
    )
      return () => ctrl.current?.abort()
    const controller = new AbortController()
    const { signal } = controller
    clear()
    show([])
    const collect: Digest[] = []
    const timer = setTimeout(() => {
      void visitPapers(
        papers.slice(start, start + size),
        signal,
        props.active,
        (full, row) => {
          // Keep the catalog identity for resume checks and release page layouts
          // after extracting each paper's evidence.
          collect.push({ ...distill(full, focus, strict), paper: row })
          return true
        },
        () => show([...collect]),
      ).catch((e) => {
        if (!signal.aborted) warn(message(e))
      })
    }, 0)
    return () => {
      controller.abort()
      clearTimeout(timer)
      ctrl.current?.abort()
    }
  }, [start, papers, focus, size, strict, props.active])
  const all = useMemo(() => citations(rows, which), [rows, which])
  const selection = all.filter((h) => marked.includes(h.id))
  const ready = rows.length === size && !working && focus === query.trim()
  const [accepted, approve] = useState<number[]>(saved?.accepted ?? [])
  const [edits, revise] = useState<Record<number, string>>(saved?.edits ?? {})
  const [changing, amend] = useState(saved?.changing ?? -1)
  const order = useMemo(() => papers.map((p) => p.id), [papers])
  useLayoutEffect(() => {
    if (rows.length === size)
      props.digestSession.current = {
        topic: props.topic,
        order,
        rows,
        marked,
        prompt,
        query,
        focus,
        which,
        start,
        strict,
        separate,
        review,
        accepted,
        edits,
        changing,
      }
    else delete props.digestSession.current
  })
  useEffect(() => {
    if (review && saved?.review === review) return
    approve([])
    revise({})
    amend(-1)
  }, [review])
  const selectedReview = useMemo(
    () => review && checkDraft(review.answer, review.sources, edits, !!review.cross),
    [review, edits],
  )
  const count = sourceGroups(selection)
  const checked = questionFromDraft(selectedReview ?? [], accepted, selection, x('zh', 'en') === 'en')
  const missing = selection.filter(
    (source) => !selectedReview?.some((r) => r.valid && r.cites.some((h) => h.id === source.id)),
  )
  const question =
    prompt.trim() ||
    x('分别归纳各项研究的发现、适用范围和不可直接比较之处。', 'Compare findings and identify differences in scope.')
  function select(items: Citation[]) {
    mark(items.map((h) => h.id).slice(0, maxSelected))
    setReview(undefined)
    warn('')
  }
  async function draft(cross = false) {
    if (cross && count < 2) return
    if (!ready || !selection.length || props.busy) return
    const controller = new AbortController()
    ctrl.current = controller
    wait(true)
    warn('')
    setReview(undefined)
    advance(0)
    const en = x('zh', 'en') === 'en'
    try {
      if (separate && !cross) {
        const lines: string[] = []
        for (const source of selection) {
          controller.signal.throwIfAborted()
          const { instructions, material } = singlePrompt(source, question, en)
          const line = await props.ask(instructions, material, controller.signal)
          controller.signal.throwIfAborted()
          lines.push(bindAnswer(source, line))
          advance(lines.length)
          setReview({ answer: lines.join('\n'), question, sources: selection })
        }
      } else {
        const { instructions, material } = (cross ? crossPrompt : distillPrompt)(selection, question, en)
        const answer = await props.ask(instructions, material, controller.signal)
        if (!controller.signal.aborted) setReview({ answer, question, sources: selection, cross })
      }
    } catch (e) {
      if (!controller.signal.aborted) warn(message(e))
    } finally {
      if (ctrl.current === controller) {
        wait(false)
        ctrl.current = undefined
      }
    }
  }
  function csv() {
    const header = ['Source', 'DOI', 'Title', 'Role', 'Location', 'Origin', 'Quote', 'Status']
    downloadText(
      'evidence.csv',
      'text/csv',
      safeCsv([
        header,
        ...selection.map((h) => [h.id, h.doi, h.title, h.purpose, goLabel(h.page), h.origin, h.text, 'candidate']),
      ]),
    )
  }
  function exportNotes() {
    const lines = [
      '# ' + (review?.question || question),
      '',
      x('以下为未核实的研究线索。请回查原页。', 'Unverified research notes. Check the original pages.'),
    ]
    for (const r of checked.reviewed)
      lines.push(
        '',
        '- ' +
          (r.flagged ? x('已人工选用，仍有提醒', 'Chosen with warnings') : x('人工选用', 'Selected by reviewer')) +
          ' · ' +
          r.cites.map((s) => '[' + s.id + ']').join(' ') +
          ' ' +
          r.statement,
      )
    for (const h of selection)
      lines.push(
        '',
        '## [' + h.id + '] ' + h.title,
        '',
        [title(h.purpose), goLabel(h.page), h.doi].filter(Boolean).join(' · '),
        '',
        '> ' + readable(h.text),
      )
    downloadText('evidence.md', 'text/markdown', lines.join('\n'))
  }
  function pickLead() {
    const ids = new Set<string>()
    select(
      all.filter((h) => {
        if (ids.has(h.paperId)) return false
        ids.add(h.paperId)
        return true
      }),
    )
  }
  return (
    <div className="ex-split digest-layout">
      <div className="ex-pane">
        <form
          className="ex-tools"
          onSubmit={(e) => {
            e.preventDefault()
            filter(query.trim())
            move(0)
          }}
        >
          <select
            aria-label={x('凝练角度', 'Evidence type')}
            className="control"
            value={which}
            disabled={working}
            onChange={(e) => {
              mode(e.target.value as Purpose | 'all')
              clear()
            }}
          >
            <option value="all">{x('全部角度', 'All roles')}</option>
            {purposes.map((p) => (
              <option key={p} value={p}>
                {title(p)}
              </option>
            ))}
          </select>
          <input
            className="control"
            type="search"
            aria-label={x('关注指标', 'Indicator')}
            disabled={working}
            value={query}
            maxLength={150}
            onChange={(e) => input(e.target.value)}
            placeholder={x('可选指标，如生物量，放牧', 'Optional terms, e.g. biomass, grazing')}
          />
          <label>
            <input type="checkbox" disabled={working} checked={strict} onChange={(e) => setStrict(e.target.checked)} />
            {x('全部词组', 'All groups')}
          </label>
          <Button type="submit" variant="outline" size="sm" disabled={working}>
            {x('提炼原句', 'Find evidence')}
          </Button>
        </form>
        {focus && (
          <small>
            {strict
              ? x('同一句须命中全部词组，每组含同义词。', 'Match every group, including synonyms.')
              : x('同句命中任一关注词或同义词。', 'Match any term or synonym in one sentence.')}{' '}
            {topicTerms(focus).join(' / ')}
          </small>
        )}
        <div className="ex-meta">
          <span>
            {x('本机提取', 'Local extraction')} · {rows.length}/{size} · {all.length} {x('句', 'sentences')}
          </span>
          <Button size="xs" disabled={!ready || !all.length} onClick={pickLead}>
            {x('每篇取首句', 'Top match per paper')}
          </Button>
          {papers.length > batch && (
            <>
              <Button size="xs" disabled={!start || working} onClick={() => move(start - batch)}>
                {x('上一组', 'Previous')}
              </Button>
              {start + 1}–{start + size}
              <Button size="xs" disabled={start + size >= papers.length || working} onClick={() => move(start + batch)}>
                {x('下一组', 'Next')}
              </Button>
            </>
          )}
        </div>
        <div className="ex-scroll" ref={area} key={focus + which + start}>
          {!papers.length && <p>{x('请先在文献库选择论文。', 'Select papers first.')}</p>}
          {rows.map(({ paper, kind, limited }) => {
            const items = all.filter((h) => h.paperId === paper.id)
            return (
              <article className="digest-paper" data-paper={paper.id} key={paper.id}>
                <h3>{paper.title}</h3>
                <small>
                  {[
                    kindName(kind) + x('（推断）', ' (inferred)'),
                    paper.year,
                    paper.doi,
                    limited ? x('仅前一万句', 'First 10,000 sentences') : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                {!items.length && (
                  <p>{x('无命中原句，请检查范围或原文。', 'No match. Check the scope or original.')}</p>
                )}
                {items.map((h) => (
                  <div id={'digest-' + h.id} key={h.id} className="digest-hit" data-chosen={marked.includes(h.id)}>
                    <label>
                      <input
                        aria-label={x('选取 ', 'Select ') + h.id}
                        type="checkbox"
                        checked={marked.includes(h.id)}
                        disabled={!ready || (!marked.includes(h.id) && marked.length >= maxSelected)}
                        onChange={(e) =>
                          select(e.target.checked ? [...selection, h] : selection.filter((item) => item.id !== h.id))
                        }
                      />
                      <span>
                        {h.id}　{title(h.purpose)} · {goLabel(h.page)}
                      </span>
                    </label>
                    <p>{readable(h.text)}</p>
                    <div className="ex-tools">
                      <Button size="xs" onClick={() => props.open(h.paperId, h.page, h.text)}>
                        {x('回原文', 'Source')}
                      </Button>
                      <Button size="xs" onClick={() => props.saveHit(h)}>
                        {x('存为摘录', 'Save excerpt')}
                      </Button>
                      <Button size="xs" onClick={() => props.send(h)}>
                        {x('在 IDE 旁看', 'Pin by IDE')}
                      </Button>
                    </div>
                  </div>
                ))}
              </article>
            )
          })}
        </div>
      </div>
      <div className="ex-pane">
        <div className="ex-meta">
          <strong>
            {x('对照原句', 'Review evidence')}　{selection.length}/{maxSelected}
          </strong>
          <Button size="xs" disabled={!ready || !selection.length} onClick={() => select([])}>
            {x('清空选择', 'Clear')}
          </Button>
        </div>
        <small>
          {x(
            '原句按规则筛选，研究类型需复核。勿把综述和原始样地重复计数。仅发送勾选的原句、题名、页码、匹配术语和问题。',
            'Rule-based suggestions. Check study types and overlapping samples. Only chosen evidence, titles, pages, matched terms and question go to the model.',
          )}
        </small>
        <DiscussionTools>
          {working ? (
            <Button size="sm" onClick={() => ctrl.current?.abort()}>
              {x('停止', 'Stop')}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={!ready || !selection.length || props.busy}
              onClick={() => void draft()}
            >
              {x('AI 凝练', 'Synthesize')}
            </Button>
          )}
          {!working && (
            <Button
              size="sm"
              variant="outline"
              disabled={!ready || count < 2 || props.busy}
              data-tooltip={x(
                '选择至少两篇不同文献。单次调用，对照发现、边界、可能机制和待验证问题。',
                'Select at least two distinct papers. One model call to compare outcomes and limits.',
              )}
              onClick={() => void draft(true)}
            >
              {x('跨篇归纳', 'Compare papers')}
            </Button>
          )}
          <div className="study-digest-prompt">
            <textarea
              className="control"
              rows={1}
              disabled={working}
              maxLength={800}
              aria-label={x('凝练问题', 'Synthesis question')}
              placeholder={x('比较各研究的发现和适用范围', 'Compare findings and scope')}
              value={prompt}
              onChange={(e) => {
                write(e.target.value)
                setReview(undefined)
              }}
            />
          </div>
        </DiscussionTools>
        <div className="digest-modes">
          <label className="study-check">
            <input
              type="checkbox"
              checked={separate}
              onChange={(e) => perSource(e.target.checked)}
              disabled={working}
            />
            {x('逐句请求', 'Separate requests')} ·{' '}
            {separate ? (working ? completed + ' / ' : '') + selection.length : selection.length ? 1 : 0}{' '}
            {x('次模型调用', 'model calls')}
          </label>
          <small>
            {count} {x('篇可区分来源', 'distinct publications')}
          </small>
        </div>
        <div className="ex-tools">
          <Button
            size="sm"
            variant="outline"
            disabled={!ready || !selection.length}
            onClick={() =>
              props.create(
                question.slice(0, 300),
                selection.map((h) => ({
                  paperId: h.paperId,
                  title: h.title,
                  page: h.page,
                  quote: h.text,
                  role: h.purpose === 'limit' ? 'gap' : 'basis',
                })),
              )
            }
          >
            {x('用原句建立问题', 'Create question')}
          </Button>
          <Button size="xs" disabled={!ready || !selection.length} onClick={csv}>
            CSV
          </Button>
          <Button size="xs" disabled={!ready || !selection.length} onClick={exportNotes}>
            Markdown
          </Button>
        </div>
        {review && !!checked.reviewed.length && (
          <div className="ex-tools">
            <Button
              size="xs"
              disabled={!ready || changing !== -1}
              onClick={() => props.create(review.question.slice(0, 300), checked.evidence, checked.notes)}
            >
              {x('保存已核结论与依据', 'Save reviewed claims and evidence')} · {checked.reviewed.length}
            </Button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="ex-scroll">
          {selectedReview ? (
            <>
              <strong>
                {x('逐句核查', 'Sentence checks')} · {selectedReview.filter((r) => r.flagged).length}{' '}
                {x('处提醒', 'warnings')}
              </strong>
              {review?.cross && (
                <div className="digest-cross">
                  <strong>{x('跨篇归纳', 'Comparison')}</strong>
                  <div>
                    {x(
                      '每行至少引用两篇不同文献。指标和方向仅按关键词筛查，请另查样地、对照与尺度。修订时保留 [S编号] 及分类。',
                      'Cite at least two papers per line. Keyword checks only. Verify sites, controls and scales. Keep IDs and labels.',
                    )}
                  </div>
                  <details>
                    <summary>{x('对照各句的指标词', 'Compare outcome terms')}</summary>
                    {review.sources.map((h) => (
                      <div key={h.id}>
                        <Button
                          variant="text"
                          size="inline"
                          type="button"
                          className="ex-link"
                          onClick={() => props.open(h.paperId, h.page, h.text)}
                        >
                          {h.id} · {goLabel(h.page)}
                        </Button>
                        　{outcomeKeys(h.text).join(' / ') || x('未识别，请查看原句', 'Unknown, check excerpt')}
                      </div>
                    ))}
                  </details>
                  <small>
                    {facets
                      .map(
                        (f, i) =>
                          f[x('zh', 'en') === 'en' ? 1 : 0] +
                          ' ' +
                          selectedReview.filter((r) => r.facet === i && !r.blocked).length,
                      )
                      .join(' · ')}
                  </small>
                </div>
              )}
              {!!missing.length && (
                <p className="digest-warning">
                  {x('未引用原句', 'Uncited') + ' · ' + missing.map((h) => h.id).join(' / ')}
                </p>
              )}
              <p className="digest-warning">
                {x(
                  '提示仅供复核。Markdown 默认只含原句，勾选后才附带相应表述。',
                  'Checks are advisory. Markdown includes source excerpts and only the statements you approve.',
                )}
              </p>
              {selectedReview.map((r, i) => (
                <article className="ex-entry" key={i}>
                  <div className="ex-tools">
                    {r.cites.map((h) => (
                      <Button size="xs" key={h.id} onClick={() => props.open(h.paperId, h.page, h.text)}>
                        {h.id} · {goLabel(h.page)}
                      </Button>
                    ))}
                  </div>
                  {changing === i ? (
                    <textarea
                      className="control"
                      rows={4}
                      aria-label={x('修订表述和引文编号', 'Edit statement and citations')}
                      value={r.line}
                      maxLength={2400}
                      onChange={(e) => {
                        revise((prev) => ({ ...prev, [i]: e.target.value.replace(/[\r\n]+/g, ' ') }))
                        approve(accepted.filter((v) => v !== i))
                      }}
                    />
                  ) : (
                    <p>{r.statement}</p>
                  )}
                  {!!r.cites.length && (
                    <details>
                      <summary>{x('展开依据', 'Show evidence')}</summary>
                      {r.cites.map((h) => (
                        <blockquote key={h.id}>
                          [{h.id}] {readable(h.text)}
                        </blockquote>
                      ))}
                    </details>
                  )}
                  <small className={r.flagged ? 'digest-warning' : ''}>
                    {[
                      r.empty
                        ? x('无有效回答', 'No usable answer')
                        : !r.valid
                          ? x('缺失或未知来源', 'Missing or unknown reference')
                          : '',
                      r.single ? x('跨篇结论需要至少两篇不同来源', 'Cite two distinct publications') : '',
                      r.unlabeled ? x('请保留分类、破折号与有效表述', 'Keep a category, dash and claim') : '',
                      r.risk === 'vague' ? x('请补上双方具体指标。', 'Name each outcome before accepting.') : '',
                      r.risk === 'outcome'
                        ? x(
                            '未识别出相同指标，请选同指标原句，或改写为差异与边界',
                            'No matching outcome detected. Cite similar measures or describe limits.',
                          )
                        : '',
                      r.risk === 'direction'
                        ? x('方向不明或不一致，请复核比较组', 'Inconsistent or unclear direction. Check groups.')
                        : '',
                      r.risk === 'bridge'
                        ? x('不能据此推断因果或研究空白', 'Unsupported causal link or research gap')
                        : '',
                      r.risk === 'mechanism'
                        ? x(
                            '请引用机制与解释原句，并明确为假设',
                            'Cite an explanation excerpt and mark as hypothetical',
                          )
                        : '',
                      r.newValues.length ? x('数字或符号待核 ', 'Check values ') + r.newValues.join(' / ') : '',
                      r.omitted.length
                        ? x('原句中未保留的数值 ', 'Omitted figures ') + r.omitted.slice(0, 8).join(' / ')
                        : '',
                      r.orderedPairs.length
                        ? x('原句按顺序列值，请对照各组与数值', 'Check each group against the ordered values')
                        : '',
                      r.mixing ? x('跨句拼接数值', 'Mixed values') : '',
                      r.reversal ? x('请修订指标、方向或显著性', 'Check outcome, direction or significance') : '',
                      r.scopeDrift ? x('请保留指标的适用范围', 'Retain the scope of the measure') : '',
                      r.expansions.length
                        ? x('原句未定义缩写，请保留原缩写 ', 'Remove unsupported expansion ') + r.expansions.join(' / ')
                        : '',
                      r.terms.length ? x('术语或单位待核 ', 'Check terms or units ') + r.terms.join(' / ') : '',
                      r.qualifications
                        ? x('注意不确定性、区间或无显著差异', 'Check qualifiers, intervals and non-significant results')
                        : '',
                      ...r.restrictions.map(
                        (clause) =>
                          x('核对限定的组别与条件', 'Check the specified group and conditions') + ' · “' + clause + '”',
                      ),
                      r.conflicting ? x('同句多个方向，逐项核对指标', 'Multiple directions. Check each outcome.') : '',
                      r.causal ? x('因果表述待核', 'Check causality') : '',
                      !r.flagged ? x('待人工核查', 'Manual review needed') : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                  <div className="ex-tools">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={working}
                      onClick={() => amend(changing === i ? -1 : i)}
                    >
                      {changing === i ? x('完成修订', 'Done') : x('修订', 'Edit')}
                    </Button>
                    <label>
                      <input
                        type="checkbox"
                        disabled={working || r.blocked || changing === i}
                        title={
                          r.newValues.length || r.mixing
                            ? x('先修订与来源不符的数值或引文', 'First correct the unsupported figures or citations')
                            : undefined
                        }
                        checked={accepted.includes(i)}
                        onChange={(e) => approve(e.target.checked ? [...accepted, i] : accepted.filter((v) => v !== i))}
                      />
                      {x('已核对，附入导出', 'Reviewed, include in export')}
                    </label>
                  </div>
                </article>
              ))}
            </>
          ) : selection.length ? (
            selection.map((h) => (
              <article key={h.id} className="ex-entry">
                <div className="ex-meta">
                  <strong>
                    {h.id} · {goLabel(h.page)}
                  </strong>
                  <Button
                    size="xs"
                    onClick={() => area.current?.querySelector('#digest-' + h.id)?.scrollIntoView({ block: 'nearest' })}
                  >
                    {x('定位原句', 'Locate')}
                  </Button>
                </div>
                <small>{h.title}</small>
                <p>{readable(h.text)}</p>
              </article>
            ))
          ) : (
            <p className="ex-empty">
              {x(
                '先勾选原文依据。可以直接建立研究问题或导出原句，使用模型时请再次核实结论。',
                'Choose evidence. Create a question or export excerpts locally, or request a draft for review.',
              )}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
