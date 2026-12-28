import { PreviewActions, useAnswerPreview } from './discussion-results.js'
import { DiscussionTools } from './discussion-tools.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Loader, Row } from '../primitives.js'
import type { LiteratureCatalogEntry } from '../../protocol/literature-window.js'
import { x, message, goLabel } from './common.js'
import { downloadText, visitPapers } from './storage.js'
import {
  gapStatement,
  questionReport,
  evidencePresent,
  type Question,
  type EvidenceNote,
  type ResearchState,
} from './research-model.js'
import type { ResearchAccess } from './research-store.js'
import { searchStudyStructure, type StudyChapter, type StudyHit, type StudyUnit } from './structure.js'
import { ReferenceDesk } from './reference-view.js'
import { GlossaryDesk, TrackingDesk } from './research-tools.js'
import type { StudyAsk, StudyMark, StudyPaper } from './types.js'
import { DistillDesk } from './distill-desk.js'
import './research.css'

export type ResearchTab = 'digest' | 'search' | 'network' | 'questions' | 'tracking' | 'terms'
export interface ResearchProps {
  active: () => boolean
  papers: StudyPaper[]
  all: StudyPaper[]
  marks: StudyMark[]
  topic: string
  selected: number
  clear: () => void
  ledger: ResearchAccess
  digestSession: import('./distill-desk.js').DigestSession
  tab: ResearchTab
  switchTab: (value: ResearchTab) => void
  open: (id: string, page?: number, text?: string) => void
  startReader: (hit: StudyHit, ask: boolean) => void
  saveHit: (hit: StudyHit) => void
  send: (hit: StudyHit) => void
  ask: StudyAsk
  lookup: (doi: string) => void
  add: (rows: LiteratureCatalogEntry[]) => void
  updateMark: (mark: StudyMark) => void
  analysis: () => void
  initialPaper: string
  selectPaper: (id: string) => void
  busy: boolean
}
const titles: Record<ResearchTab, string[]> = {
  search: ['跨篇检索', 'Passages'],
  digest: ['证据凝练', 'Synthesis'],
  network: ['引文网络', 'References'],
  questions: ['研究问题', 'Questions'],
  tracking: ['课题跟踪', 'Tracking'],
  terms: ['术语校对', 'Terminology'],
}
export type ReadyResearch = ResearchProps & { state: ResearchState }

export function Research(props: ResearchProps) {
  const preview = useAnswerPreview()
  const { tab, switchTab, ledger, topic } = props
  const [more, expand] = useState(false)
  const primary: ResearchTab[] = ['search', 'digest', 'questions']
  const extra: ResearchTab[] = ['network', 'tracking', 'terms']
  const [draftQuery, track] = useState('')
  const [question, setQuestion] = useState('')
  const [term, input] = useState(() => sessionStorage.getItem('study.explore.term') ?? '')
  const [unit, unitOf] = useState<StudyUnit>('sentence')
  const [chapter, scope] = useState<StudyChapter | ''>('')
  const state = ledger.state
  const questions = state?.questions.filter((q) => q.topic === topic) ?? []
  const current = questions.find((q) => q.id === question) ?? questions[0]
  const watch = (query: string) => {
    track(query)
    switchTab('tracking')
  }
  const create = (name: string, evidence: EvidenceNote[] = [], notes = '') => {
    const q: Question = { id: crypto.randomUUID(), name, topic, evidence, notes, phase: 'open' }
    ledger.edit((s) => ({ ...s, questions: [q, ...s.questions] }))
    setQuestion(q.id)
    switchTab('questions')
  }
  const update = (q: Question) =>
    ledger.edit((s) => ({ ...s, questions: s.questions.map((prev) => (prev.id === q.id ? q : prev)) }))
  const opts = state ? { ...props, state } : undefined
  return (
    <section className="study-explore">
      <div className="ex-nav">
        <nav>
          {[...primary, ...extra.filter(key => more || tab === key)].map((key) => (
            <Button
              variant="ghost"
              size="menu-row"
              key={key}
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => { switchTab(key); expand(false) }}
            >
              {x(titles[key]![0]!, titles[key]![1]!)}
            </Button>
          ))}
          <Button variant="ghost" size="sm" aria-expanded={more} onClick={() => expand(!more)}>
            {more ? x('收起工具', 'Less') : x('更多工具', 'More tools')}
          </Button>
        </nav>
        <Button variant="ghost" size="sm" onClick={props.analysis}>
          {x('关联分析记录', 'Analysis records')}
        </Button>
      </div>
      <div className="ex-meta ex-scope">
        <span>
          {topic || x('全部文献', 'All papers')} ·{' '}
          {props.selected ? x('所选', 'Selected') : x('未排除', 'Not excluded')} {props.papers.length}{' '}
          {x('篇', 'papers')}
        </span>
        {!!props.selected && (
          <Button variant="text" size="xs" onClick={props.clear}>
            {x('清除选择', 'Clear selection')}
          </Button>
        )}
        <small>
          {ledger.error ? (
            <span role="alert">{ledger.error}</span>
          ) : ledger.saved ? (
            x('本机保存', 'Local')
          ) : (
            x('保存中…', 'Saving…')
          )}
        </small>
      </div>
      {opts && tab === 'questions' && preview && (
        <PreviewActions
          hint={preview.draft.question}
          label={x('保存问题与待核线索', 'Save question and leads')}
          accept={({ question, answer, cited }) => create(
            question.slice(0, 300),
            cited.map(s => ({
              sourceLabel: s.label, paperId: s.id, title: s.title, page: s.page, quote: s.text, role: 'gap',
            })),
            x('AI 解读 · 待核', 'AI interpretation · unverified') + '\n' + answer,
          )}
        />
      )}
      {!opts ? (
        ledger.error ? null : (
          <Loader label={x('正在读取研究记录…', 'Reading research notes…')} />
        )
      ) : tab === 'digest' ? (
        <DistillDesk {...props} create={create} />
      ) : tab === 'network' ? (
        <ReferenceDesk {...opts} />
      ) : tab === 'questions' ? (
        <QuestionDesk
          {...opts}
          {...(current ? { current } : {})}
          questions={questions}
          choose={setQuestion}
          create={create}
          update={update}
          track={watch}
          search={() => switchTab('search')}
        />
      ) : tab === 'tracking' ? (
        <TrackingDesk {...opts} initial={draftQuery} consume={() => track('')} />
      ) : tab === 'terms' ? (
        <GlossaryDesk {...opts} />
      ) : (
        <SearchDesk
          {...opts}
          {...(current ? { current } : {})}
          create={create}
          update={update}
          track={watch}
          query={term}
          input={(v) => {
            input(v)
            sessionStorage.setItem('study.explore.term', v)
          }}
          {...{ unit, unitOf, chapter, scope }}
        />
      )}
    </section>
  )
}

interface QuestionActions {
  current?: Question
  create: (name: string, evidence?: EvidenceNote[]) => void
  update: (q: Question) => void
  track: (query: string) => void
}
const chapters: Record<StudyChapter, string[]> = {
  abstract: ['摘要', 'Abstract'],
  intro: ['引言', 'Introduction'],
  methods: ['方法', 'Methods'],
  results: ['结果', 'Results'],
  discussion: ['讨论与结论', 'Discussion'],
  references: ['参考文献', 'References'],
  other: ['其他', 'Other'],
}
const units: Record<StudyUnit, string[]> = {
  sentence: ['句子', 'Sentences'],
  paragraph: ['段落', 'Paragraphs'],
  heading: ['标题', 'Headings'],
  table: ['表格', 'Tables'],
  formula: ['公式', 'Equations'],
}
const label = (t: string[]) => x(t[0]!, t[1]!)
const roleName = (r: EvidenceNote['role']) =>
  r === 'basis' ? x('依据', 'Basis') : r === 'challenge' ? x('不同发现', 'Counterpoint') : x('待研究', 'Open point')
function SearchDesk(
  props: ReadyResearch &
    QuestionActions & {
      query: string
      input: (v: string) => void
      unit: StudyUnit
      unitOf: (v: StudyUnit) => void
      chapter: StudyChapter | ''
      scope: (v: StudyChapter | '') => void
    },
) {
  const { papers, query, input, unit, unitOf, chapter, scope, current } = props
  const [rows, setRows] = useState<StudyHit[]>([])
  const [done, progress] = useState(0)
  const [failure, failed] = useState('')
  const [role, mark] = useState<EvidenceNote['role']>('basis')
  const [cap, limit] = useState(80)
  const [gapsOnly, gaps] = useState(false)
  const byId = useMemo(() => new Map(papers.map((p) => [p.id, p])), [papers])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const hits: StudyHit[] = []
    setRows([])
    progress(0)
    failed('')
    const timer = setTimeout(() => {
      void visitPapers(
        papers,
        signal,
        props.active,
        (paper) => {
          hits.push(
            ...searchStudyStructure([paper], query, {
              unit,
              ...(chapter ? { chapter } : {}),
              ...(gapsOnly ? { accept: gapStatement } : {}),
              limit: cap + 1 - hits.length,
            }),
          )
          return hits.length <= cap
        },
        progress,
      )
        .then(() => {
          if (!signal.aborted) setRows(hits)
        })
        .catch((e) => {
          if (!signal.aborted) failed(message(e))
        })
    }, 120)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [papers, unit, chapter, query, cap, gapsOnly, props.active])
  const counting = done < papers.length && rows.length <= cap
  const shown = rows.slice(0, cap)
  return (
    <div className="ex-pane">
      <div className="ex-tools">
        <input
          className="control"
          type="search"
          aria-label={x('检索正文', 'Search text')}
          placeholder={x('查找样本量、处理定义或关键短语', 'Find phrases in the selected papers')}
          value={query}
          onChange={(e) => input(e.target.value)}
        />
        <select
          className="control"
          aria-label={x('论文章节', 'Section')}
          value={chapter}
          onChange={(e) => scope(e.target.value as StudyChapter | '')}
        >
          <option value="">{x('全部章节', 'All sections')}</option>
          {Object.entries(chapters).map(([key, t]) => (
            <option key={key} value={key}>
              {label(t)}
            </option>
          ))}
        </select>
        <select
          className="control"
          aria-label={x('检索单元', 'Search unit')}
          value={unit}
          onChange={(e) => unitOf(e.target.value as StudyUnit)}
        >
          {Object.entries(units).map(([key, t]) => (
            <option key={key} value={key}>
              {label(t)}
            </option>
          ))}
        </select>
        <Button
          variant={gapsOnly ? 'primary' : 'outline'}
          size="sm"
          aria-pressed={gapsOnly}
          onClick={() => {
            if (!gapsOnly) {
              unitOf('sentence')
              scope('')
              mark('gap')
            } else mark('basis')
            gaps(!gapsOnly)
          }}
        >
          {x('仅看局限与展望', 'Limitations & gaps')}
        </Button>
        <Button variant="outline" size="sm" disabled={!query.trim()} onClick={() => props.track(query.trim())}>
          {x('跟踪检索词', 'Track search')}
        </Button>
      </div>
      {gapsOnly && (
        <small>
          {x(
            '按作者表述查找局限、未解问题和后续研究建议。请核对上下文，这些线索不能代表整个领域的研究空白。',
            'Find explicit limitations and suggestions for future work. Check the context before generalizing.',
          )}
        </small>
      )}
      <div className="ex-meta">
        <small>
          {failure
            ? ''
            : counting
              ? x('正在扫描', 'Searching') + ' ' + done + '/' + papers.length
              : x('显示', 'Showing') +
                ' ' +
                shown.length +
                (rows.length > cap ? ' +' : '') +
                ' · ' +
                new Set(shown.map((r) => r.paperId)).size +
                x(' 篇', ' papers')}
        </small>
        {current && (
          <>
            <span className="ex-short">
              {x('加入问题', 'Add to')} · {current.name}
            </span>
            <select
              className="control"
              value={role}
              onChange={(e) => mark(e.target.value as EvidenceNote['role'])}
              aria-label={x('线索用途', 'Role')}
            >
              {(['basis', 'challenge', 'gap'] as const).map((r) => (
                <option key={r} value={r}>
                  {roleName(r)}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      <div className="ex-scroll">
        {failure && <p role="alert">{failure}</p>}
        {!failure && !counting && !shown.length && (
          <p className="ex-empty">
            {x(
              '当前范围没有匹配文本。可更换章节或检索单元，扫描页请先识别。',
              'No matching text. Change the scope or OCR scanned pages first.',
            )}
          </p>
        )}
        {shown.map((r, i) => {
          const title = byId.get(r.paperId)?.title ?? ''
          const evidence: EvidenceNote = { paperId: r.paperId, title, page: r.page, quote: r.text, role }
          const included = current?.evidence.some(
            (e) => e.paperId === r.paperId && e.page === r.page && e.quote === r.text,
          )
          return (
            <article className="ex-entry ex-passage" key={i}>
              <Button variant="text" size="inline" className="ex-link" onClick={() => props.startReader(r, false)}>
                {title} · {goLabel(r.page)}
              </Button>
              <small>
                {label(chapters[r.chapter]!)}
                {r.heading && ' · ' + r.heading} ·{' '}
                {r.page
                  ? r.origin === 'native'
                    ? x('原生文本', 'PDF')
                    : r.origin === 'ocr'
                      ? 'OCR'
                      : x('已校正', 'Edited')
                  : x('仅摘要', 'Abstract only')}
              </small>
              <blockquote>{r.text}</blockquote>
              <div className="study-actions">
                <Button size="xs" variant="outline" onClick={() => props.saveHit(r)}>
                  {x('存为摘录', 'Save excerpt')}
                </Button>
                <Button size="xs" variant="ghost" onClick={() => props.startReader(r, true)}>
                  {x('问这段', 'Ask about this')}
                </Button>
                <Button size="xs" variant="ghost" onClick={() => props.send(r)}>
                  {x('带入分析', 'Use in analysis')}
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => props.create((query || r.text).slice(0, 100), [evidence])}
                >
                  {x('由此提出问题', 'New question')}
                </Button>
                {current && (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={included}
                    onClick={() =>
                      props.update({ ...current, evidence: [...current.evidence, evidence], phase: 'open' })
                    }
                  >
                    {included ? x('已关联', 'Linked') : x('关联当前问题', 'Link to question')}
                  </Button>
                )}
              </div>
            </article>
          )
        })}
        {rows.length > cap && (
          <Button size="sm" onClick={() => limit(cap + 80)}>
            {x('更多结果', 'More results')}
          </Button>
        )}
      </div>
    </div>
  )
}

function QuestionDesk(
  props: ReadyResearch & QuestionActions & { questions: Question[]; choose: (id: string) => void; search: () => void },
) {
  const { questions, current, update, track, create, papers } = props
  const [draft, change] = useState(''),
    [suggestion, suggest] = useState(''),
    [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const running = useRef<AbortController | undefined>(undefined)
  useEffect(() => {
    suggest('')
    fail('')
    return () => running.current?.abort()
  }, [current?.id])
  async function propose() {
    if (!current || !current.evidence.length || busy) return
    wait(true)
    fail('')
    suggest('')
    const task = new AbortController()
    running.current = task
    try {
      const fragments = current.evidence.filter((e) => {
        const p = papers.find((item) => item.id === e.paperId)
        return p && evidencePresent(e.page ? (p.pages[e.page - 1]?.text ?? '') : p.abstract, e.quote)
      })
      if (!fragments.length) throw Error(x('当前范围无有效原文。', 'No current source in scope.'))
      const answer = await props.ask(
        x(
          '用中文基于这些摘录提出一个可检验的问题，列出相左的证据、适用边界、尚缺的数据和一个最小验证方案。逐项标明 [S1] 等来源，不要把本库未提及当成领域空白。',
          'Suggest a testable question, counterpoints, gaps in these excerpts only and a possible test. Cite [S1] etc. Never infer an absence in the field.',
        ),
        current.name +
          '\n' +
          fragments.map((e, i) => '[S' + (i + 1) + '] ' + e.title + ' ' + goLabel(e.page) + '\n' + e.quote).join('\n'),
        task.signal,
      )
      if (!task.signal.aborted)
        suggest(
          answer +
            '\n\n' +
            fragments.map((e, i) => '[S' + (i + 1) + '] ' + e.title + ' · ' + goLabel(e.page)).join('\n'),
        )
    } catch (e) {
      if (!task.signal.aborted) fail(message(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="ex-split">
      <aside className="ex-pane">
        <form
          className="ex-tools"
          onSubmit={(e) => {
            e.preventDefault()
            if (draft.trim()) {
              create(draft.trim())
              change('')
            }
          }}
        >
          <input
            className="control"
            placeholder={x('新研究问题', 'New question')}
            aria-label={x('新研究问题', 'New question')}
            value={draft}
            maxLength={300}
            onChange={(e) => change(e.target.value)}
          />
          <Button type="submit" size="sm" variant="primary" disabled={!draft.trim()}>
            {x('创建', 'Create')}
          </Button>
        </form>
        <div className="ex-scroll">
          {questions.map((q) => (
            <Row
              key={q.id}
              className="ex-pick"
              aria-pressed={q.id === current?.id}
              onClick={() => props.choose(q.id)}
            >
              {q.name}
              <small>
                {q.evidence.length} {x('条线索', 'passages')}
              </small>
            </Row>
          ))}
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={!questions.length}
          onClick={() => downloadText('research-questions.md', 'text/markdown', questionReport(questions, props.all))}
        >
          {x('导出本专题问题', 'Export questions')}
        </Button>
      </aside>
      <div className="ex-pane">
        {!current ? (
          <p className="ex-empty">
            {x(
              '可以从跨篇检索的任何一段原文创建问题，再把不同研究的证据加入同一个问题。',
              'Start from a passage or add a question and collect evidence from several papers.',
            )}
          </p>
        ) : (
          <>
            <div className="ex-tools">
              <input
                className="control"
                aria-label={x('问题标题', 'Question title')}
                maxLength={300}
                value={current.name}
                onChange={(e) => update({ ...current, name: e.target.value, phase: 'open' })}
              />
              <select
                className="control"
                aria-label={x('研究进度', 'Progress')}
                value={current.phase}
                onChange={(e) => update({ ...current, phase: e.target.value as Question['phase'] })}
              >
                <option value="open">{x('待研究', 'Open')}</option>
                <option value="planned">{x('待验证', 'Planned')}</option>
                <option value="answered">{x('已回答', 'Answered')}</option>
              </select>
            </div>
            <div className="study-actions">
              <Button variant="outline" size="sm" onClick={props.search}>
                {x('补充原文', 'Add passages')}
              </Button>
              <Button variant="outline" size="sm" onClick={() => track(current.name)}>
                {x('跟踪这个问题', 'Track question')}
              </Button>
              <DiscussionTools>
                <Button size="sm" variant="outline" disabled={busy || !current.evidence.length} onClick={() => void propose()}>
                  {busy ? x('分析中…', 'Working…') : x('AI 建议验证方案', 'Suggest test')}
                </Button>
              </DiscussionTools>
            </div>
            <div className="ex-scroll">
              <DiscussionTools>
                {error && <p role="alert">{error}</p>}
                {suggestion && (
                  <article className="study-suggestion">
                    <p>{suggestion}</p>
                    <Button
                      size="sm"
                      onClick={() => {
                        update({ ...current, notes: current.notes + '\n' + x('AI 草稿', 'AI draft') + '\n' + suggestion })
                        suggest('')
                      }}
                    >
                      {x('附到研究笔记', 'Append to notes')}
                    </Button>
                  </article>
                )}
              </DiscussionTools>
              <textarea
                className="control"
                aria-label={x('研究笔记', 'Research notes')}
                value={current.notes}
                rows={5}
                onChange={(e) => update({ ...current, notes: e.target.value })}
                placeholder={x(
                  '记录分歧、适用边界、还缺哪些数据和验证方案',
                  'Record disagreements, scope, missing data and possible tests',
                )}
              />
              {current.evidence.map((e, i) => {
                const p = props.all.find((t) => t.id === e.paperId)
                const currentText = e.page ? p?.pages[e.page - 1]?.text : p?.abstract
                const valid = currentText && evidencePresent(currentText, e.quote)
                return (
                  <article className="ex-entry" key={i}>
                    <div className="ex-meta">
                      <Button
                        variant="text"
                        size="inline"
                        className="ex-link"
                        disabled={!p}
                        onClick={() => props.open(e.paperId, e.page, e.quote)}
                      >
                        {e.sourceLabel && '[' + e.sourceLabel + '] '}
                        {e.title} · {goLabel(e.page)}
                      </Button>
                      <select
                        className="control"
                        aria-label={x('证据用途', 'Evidence role')}
                        value={e.role}
                        onChange={(event) =>
                          update({
                            ...current,
                            phase: 'open',
                            evidence: current.evidence.map((item, n) =>
                              n === i ? { ...item, role: event.target.value as EvidenceNote['role'] } : item,
                            ),
                          })
                        }
                      >
                        {(['basis', 'challenge', 'gap'] as const).map((r) => (
                          <option key={r} value={r}>
                            {roleName(r)}
                          </option>
                        ))}
                      </select>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() =>
                          update({ ...current, phase: 'open', evidence: current.evidence.filter((_, n) => i !== n) })
                        }
                      >
                        {x('解除关联', 'Unlink')}
                      </Button>
                    </div>
                    {!valid && <strong>{x('来源已变更，请重核', 'Recheck source')}</strong>}
                    {!papers.some((row) => row.id === e.paperId) && (
                      <small>{x('不在当前范围，模型不会使用', 'Outside scope, omitted from model')}</small>
                    )}
                    <blockquote>{e.quote}</blockquote>
                  </article>
                )
              })}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
