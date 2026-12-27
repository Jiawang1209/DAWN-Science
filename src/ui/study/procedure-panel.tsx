import { useEffect, useMemo, useRef, useState } from 'react'
import ProcedureWorker from './procedure.worker.ts?worker'
import { Button } from '../primitives.js'
import { goLabel, x } from './common.js'
import {
  extractProcedure,
  formulaCheck,
  makeProcedureSelection,
  maxProcedureChars,
  maxProcedureQuotes,
  procedureBundle,
  procedureKinds,
  procedureText,
  suggestProcedure,
  type ProcedureAlgorithm,
  type ProcedureKind,
  type ProcedureSelection,
  type Procedure,
  type ProcedurePaper,
} from './procedure.js'
import type { StudyPaper } from './types.js'
import './procedure.css'

type Label = [string, string]
const kindLabels: Record<ProcedureKind, Label> = {
  algorithm: ['算法与模型', 'Algorithms'],
  parameter: ['参数与阈值', 'Parameters'],
  design: ['研究设计', 'Design'],
  sampling: ['采样与重复', 'Sampling'],
  variable: ['变量与度量', 'Variables'],
  prepare: ['数据处理', 'Preparation'],
  test: ['统计检验', 'Tests'],
  validation: ['验证与评价', 'Validation'],
  software: ['软件与版本', 'Software'],
  formula: ['计算式', 'Equations'],
  figure: ['图表说明', 'Captions'],
}
const methodLabels: Record<ProcedureAlgorithm, Label> = {
  audit: ['只核对数据与方法', 'Review data and method'],
  linear: ['线性回归', 'Linear regression'],
  forest: ['随机森林', 'Random forest'],
  correlation: ['相关分析', 'Correlation'],
  mixed: ['混合模型', 'Mixed model'],
  sem: ['结构方程与路径', 'Path analysis'],
  meta: ['Meta 分析', 'Meta-analysis'],
  group: ['组间比较', 'Group comparison'],
  anova: ['方差分析', 'ANOVA'],
  diversity: ['Shannon 多样性', 'Shannon diversity'],
  spatial: ['全局 Moran’s I', 'Global Moran’s I'],
}
interface Props {
  paper: StudyPaper
  onJump: (page: number, quote: string) => void
  onApply: (selection: ProcedureSelection) => void
}
// Don't pay for a worker on short articles or when the separate study
// window is already isolating the work. Measure text too, for dense OCR.
function useProcedureReport(paper: StudyPaper, inDock: boolean) {
  const { id, pages, abstract } = paper
  const [retry, restart] = useState(0)
  const job = useMemo(() => {
    const offload =
      inDock &&
      typeof Worker !== 'undefined' &&
      (pages.length > 40 || pages.reduce((n, p) => n + p.text.length, 0) > 140000)
    return { inline: offload ? undefined : extractProcedure(paper) }
  }, [id, pages, abstract, inDock, retry])
  const [done, finish] = useState<{ job: typeof job; report: Procedure | null }>()
  useEffect(() => {
    if (job.inline) return
    let worker: Worker | undefined
    let closed = false
    const stop = () => {
      if (closed) return
      closed = true
      worker?.terminate()
    }
    const complete = (report: Procedure | null) => {
      if (closed) return
      stop()
      finish({ job, report })
    }
    try {
      worker = new ProcedureWorker()
      worker.onmessage = (event: MessageEvent<Procedure | null>) => complete(event.data)
      worker.onerror = worker.onmessageerror = () => complete(null)
      // Post only the text, headings and source geometry needed by
      // searchStudyStructure. No PDF, OCR bitmaps, history or user notes.
      worker.postMessage({
        id,
        abstract,
        pages: pages.map(({ page, text, origin, layout }) => ({
          page,
          text,
          origin,
          ...(layout && { layout: { ...layout, running: [], lineNumbers: [] } }),
        })),
      } satisfies ProcedurePaper)
    } catch {
      complete(null)
    }
    return stop
  }, [job])
  return { report: job.inline ?? (done?.job === job ? done.report : undefined), retry: () => restart((n) => n + 1) }
}

export function ProcedurePanel({ paper, inDock = false, ...actions }: Props & { inDock?: boolean }) {
  const { report, retry } = useProcedureReport(paper, inDock)
  // A revision while the async desk is loading must not silently reselect
  // passages for a user who already reviewed a different version.
  const previouslyShown = useRef(false)
  useEffect(() => {
    if (report) previouslyShown.current = true
  }, [report])
  if (report === undefined)
    return (
      <p className="hint" role="status">
        {x('正在提取方法和原文…', 'Finding methods and passages…')}
      </p>
    )
  if (!report)
    return (
      <p role="alert">
        {x('未能完成深度解析。', 'Method extraction failed.')}{' '}
        <Button size="sm" onClick={retry}>
          {x('重试', 'Retry')}
        </Button>
      </p>
    )
  return <EvidenceDesk key={paper.id} {...actions} report={report} revised={previouslyShown.current} />
}
function EvidenceDesk({
  report,
  onJump,
  onApply,
  revised,
}: Omit<Props, 'paper'> & { report: Procedure; revised: boolean }) {
  const en = x('zh', 'en') === 'en'
  const defaultAlgorithm = report.algorithms[0] ?? 'audit'
  const [method, setMethod] = useState<ProcedureAlgorithm>(defaultAlgorithm)
  const algorithm = report.algorithms.includes(method) || method === 'audit' ? method : defaultAlgorithm
  const [picks, mark] = useState(() => ({
    report: revised ? undefined : report,
    rows: revised ? [] : suggestProcedure(report, algorithm),
  }))
  // An OCR correction or reparse can invalidate both the IDs and quotes. Do
  // not silently substitute freshly matched sentences for checked evidence.
  const rows = picks.report === report ? picks.rows : []
  const [filter, filterBy] = useState('all')
  const [query, search] = useState('')
  const [shown, show] = useState(12)
  const [warning, warn] = useState('')
  const selected = makeProcedureSelection(rows, algorithm, en)
  const checkFormula = formulaCheck(rows, en)
  const relevant = report.evidence.filter((h) => h.algorithms.includes(algorithm))
  const find = query.trim().toLocaleLowerCase()
  const list = (filter === 'chosen' ? rows : filter === 'algorithmOnly' ? relevant : report.evidence).filter(
    (h) =>
      (filter === 'chosen' || filter === 'all' || filter === 'algorithmOnly' || h.kinds.some((k) => k === filter)) &&
      (!find || procedureText(h.text).toLocaleLowerCase().includes(find)),
  )
  const defaults = (value: ProcedureAlgorithm) => {
    setMethod(value)
    if (value !== 'audit' || !rows.length) mark({ report, rows: suggestProcedure(report, value) })
    filterBy('all')
    show(12)
    search('')
    warn('')
  }
  return (
    <section className="study-procedure">
      <div className="study-reader-action-row">
        <strong>{x('方法解析', 'Method analysis')}</strong>
        <span className="hint">
          {report.evidence.length} {x('条候选', 'candidates')}
        </span>
      </div>
      {!report.evidence.length ? (
        <p className="hint">
          {x(
            '未找到可定位的原文。请检查全文或先识别扫描页。',
            'No matching passages. Check the full text or apply OCR.',
          )}
        </p>
      ) : (
        <>
          <p className="hint">
            {x(
              '本机检索全文。请核对原句与适用条件，换算法会重新推荐选句。',
              'Local search. Check assumptions and excerpts. Changing methods replaces the suggested selection.',
            )}
          </p>
          {report.limited && (
            <small className="caveat">
              {x('已达检索上限，部分内容未列出。', 'Search limit reached. Some content is omitted.')}
            </small>
          )}
          <div className="procedure-row">
            <span>{x('参考算法', 'Method')}</span>
            <select
              className="control"
              aria-label={x('参考算法', 'Method')}
              value={algorithm}
              onChange={(e) => defaults(e.target.value as ProcedureAlgorithm)}
            >
              {[...report.algorithms, 'audit' as const].map((m) => (
                <option value={m} key={m}>
                  {x(...methodLabels[m])}
                </option>
              ))}
            </select>
          </div>
          <div className="study-reader-action-row">
            <Button
              size="sm"
              variant="primary"
              disabled={!selected}
              onClick={() => {
                if (selected) onApply(selected)
              }}
            >
              {x('用所选方法分析', 'Apply selected method')}
            </Button>
            <Button
              size="xs"
              variant="outline"
              aria-pressed={filter === 'chosen'}
              onClick={() => {
                filterBy(filter === 'chosen' ? 'all' : 'chosen')
                search('')
                show(12)
              }}
            >
              {x('已选', 'Selected')} {rows.length} / {maxProcedureQuotes}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                if (!rows.length) defaults(algorithm)
                else {
                  mark({ report, rows: [] })
                  warn('')
                  filterBy('all')
                }
              }}
            >
              {rows.length ? x('清空', 'Clear') : x('推荐', 'Suggest')}
            </Button>
          </div>
          {checkFormula && <p className="caveat">{checkFormula}</p>}
          {warning && (
            <p role="status" className="caveat">
              {warning}
            </p>
          )}
          {!!rows.length && !selected && (
            <p className="caveat">
              {x(
                '请保留一条含所选算法的原句，或改选「只核对数据与方法」。',
                'Include a passage about this algorithm, or choose review only.',
              )}
            </p>
          )}
          {picks.report !== report && (
            <p className="caveat">{x('全文已更新，请重新选择。', 'Text changed. Select sources again.')}</p>
          )}
          {selected && (
            <details className="procedure-audit">
              <summary>
                {x('选句信息与核对项', 'Selection and checks')} · {selected.checks.length}
              </summary>
              {(
                [
                  [x('变量词', 'Terms'), selected.variables],
                  [x('采样单位线索', 'Sampling cues'), selected.samplingUnits],
                  [x('参数与统计量', 'Parameters and statistics'), selected.parameters],
                ] as const
              ).map(([label, values]) => (
                <p key={label}>
                  <b>{label}</b>　{values.join(' · ') || x('未识别', 'Unknown')}
                </p>
              ))}
              <ul>
                {selected.checks.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="procedure-row">
            <select
              className="control"
              value={filter}
              aria-label={x('筛选方法证据', 'Filter passages')}
              onChange={(e) => {
                filterBy(e.target.value)
                show(12)
              }}
            >
              <option value="all">
                {x('全部', 'All')} · {report.evidence.length}
              </option>
              <option value="chosen">
                {x('已选', 'Selected')} · {rows.length}
              </option>
              {algorithm !== 'audit' && (
                <option value="algorithmOnly">
                  {x(...methodLabels[algorithm])} · {relevant.length}
                </option>
              )}
              {procedureKinds.map((k) => (
                <option key={k} value={k}>
                  {x(...kindLabels[k])} · {report.evidence.filter((h) => h.kinds.includes(k)).length}
                </option>
              ))}
            </select>
            <input
              className="control"
              type="search"
              placeholder={x('查原句或参数', 'Search excerpts')}
              aria-label={x('查原句或参数', 'Search excerpts')}
              value={query}
              onChange={(e) => {
                search(e.target.value)
                show(12)
              }}
            />
          </div>
          {!list.length && (
            <p className="hint">
              {x('未匹配到原句，请换个关键词或分类。', 'No matching passages. Try another category or keyword.')}
            </p>
          )}
          <div className="study-reader-pairs">
            {list.slice(0, shown).map((h) => {
              const checked = rows.includes(h)
              return (
                <article key={h.id} data-picked={checked}>
                  <div className="study-reader-action-row">
                    <label className="study-check">
                      <input
                        type="checkbox"
                        checked={checked}
                        aria-label={x('选用原文 ', 'Use excerpt ') + h.id}
                        onChange={() => {
                          const next = checked ? rows.filter((r) => r !== h) : [...rows, h]
                          if (
                            next.length > maxProcedureQuotes ||
                            procedureBundle(next, en).length > maxProcedureChars
                          ) {
                            warn(
                              x(
                                '最多选 8 条、合计 4200 字，请先减少选句。',
                                'Select up to 8 excerpts and 4,200 characters.',
                              ),
                            )
                            return
                          }
                          mark({ report, rows: next })
                          warn('')
                        }}
                      />
                      {x(...kindLabels[h.kind])}
                    </label>
                    <Button size="xs" variant="ghost" onClick={() => onJump(h.page, h.text)}>
                      {goLabel(h.page)}
                    </Button>
                    {h.origin !== 'native' && (
                      <span className="hint">{h.origin === 'ocr' ? 'OCR' : x('校订', 'Edited')}</span>
                    )}
                  </div>
                  <p>{procedureText(h.text)}</p>
                  {h.parameters.length > 0 && <small>{h.parameters.join(' · ')}</small>}
                </article>
              )
            })}
            {shown < list.length && (
              <Button size="sm" variant="ghost" onClick={() => show((n) => n + 12)}>
                {x('查看更多', 'Show more')} · {list.length - shown}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
