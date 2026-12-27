import { useEffect, useMemo, useState } from 'react'
import { Button, Row } from '../primitives.js'
import { goLabel, message, x } from './common.js'
import { checkTranslation, loadTerms, termKey, saveTerms, type Term } from './glossary.js'
import { recordIdentity, type SourceWatch } from './research-model.js'
import type { ReadyResearch } from './research.js'
import { downloadText } from './storage.js'
import type { StudyMark } from './types.js'

export function TrackingDesk(props: ReadyResearch & { initial: string; consume: () => void }) {
  const { state, ledger, topic } = props
  const [query, write] = useState(props.initial),
    [source, from] = useState<'OpenAlex' | 'Crossref'>('OpenAlex')
  const [daily, repeat] = useState(false),
    [chosen, pick] = useState('')
  const [showIgnored, toggle] = useState(false)
  const [removing, remove] = useState('')
  useEffect(() => {
    props.consume()
  }, [])
  const watches = state.watches.filter((w) => w.topic === topic)
  const current = watches.find((w) => w.id === chosen) ?? watches[0]
  const existing = useMemo(() => new Set(props.all.map(recordIdentity)), [props.all])
  const same = watches.some((w) => w.query.toLowerCase() === query.toLowerCase().trim() && w.source === source)
  function add() {
    if (!query.trim() || same) return
    const watch: SourceWatch = {
      id: crypto.randomUUID(),
      query: query.trim(),
      source,
      daily,
      topic,
      last: 0,
      attempted: 0,
      total: 0,
      reports: [],
      seen: [],
      ignored: [],
      error: '',
      added: 0,
    }
    ledger.edit((s) => ({ ...s, watches: [watch, ...s.watches] }))
    pick(watch.id)
    write('')
    repeat(false)
    toggle(false)
  }
  function update(part: Partial<SourceWatch>) {
    ledger.edit((s) => ({ ...s, watches: s.watches.map((w) => (w.id === current?.id ? { ...w, ...part } : w)) }))
  }
  const available =
    current?.reports.filter(
      (row) => !existing.has(recordIdentity(row)) && current.ignored.includes(recordIdentity(row)) === showIgnored,
    ) ?? []
  return (
    <div className="ex-split">
      <aside className="ex-pane">
        <h3>{x('保存检索', 'Save a search')}</h3>
        <input
          className="control"
          aria-label={x('跟踪关键词', 'Tracked query')}
          placeholder={x('关键词，如 soil respiration', 'e.g. soil respiration')}
          maxLength={300}
          value={query}
          onChange={(e) => write(e.target.value)}
        />
        <select
          className="control"
          aria-label={x('跟踪来源', 'Database')}
          value={source}
          onChange={(e) => from(e.target.value as typeof source)}
        >
          <option>OpenAlex</option>
          <option>Crossref</option>
        </select>
        <label className="study-check">
          <input type="checkbox" checked={daily} onChange={(e) => repeat(e.target.checked)} />
          {x('允许每天自动检索', 'Allow daily searches')}
        </label>
        <small>
          {x(
            '手动更新或启用自动检索后，仅向所选来源提交检索词。自动检索只在文献窗口开启时运行，最多每日一次。',
            'Only the query goes to the chosen source, on refresh or when you opt in. Daily refresh runs only with this window open.',
          )}
        </small>
        <Button size="sm" variant="primary" disabled={!query.trim() || same} onClick={add}>
          {same ? x('已在跟踪', 'Already tracked') : x('保存跟踪', 'Save search')}
        </Button>
        <div className="ex-scroll">
          {watches.map((w) => (
            <Row
              key={w.id}
              className="ex-pick"
              aria-pressed={current?.id === w.id}
              onClick={() => {
                pick(w.id)
                toggle(false)
              }}
            >
              {w.query}
              <small>
                {w.source} · {w.daily ? x('每天', 'Daily') : x('手动', 'Manual')}
              </small>
            </Row>
          ))}
        </div>
      </aside>
      <div className="ex-pane">
        {!current ? (
          <p className="ex-empty">
            {x(
              '为专题保存检索词，更新后逐篇查看新线索。默认手动检索，结果需自行选择入库。',
              'Save a search to inspect new hits. Searches and imports are manual by default.',
            )}
          </p>
        ) : (
          <>
            <div className="ex-meta">
              <h3>{current.query}</h3>
              <Button
                size="sm"
                disabled={!!ledger.checking}
                variant="primary"
                onClick={() => void ledger.check(current.id)}
              >
                {ledger.checking === current.id ? x('检索中…', 'Checking…') : x('立即更新', 'Refresh now')}
              </Button>
            </div>
            <small>
              {current.source} ·{' '}
              {current.last
                ? new Date(current.last).toLocaleString() +
                  ' · ' +
                  x('上次新增 ', 'Added ') +
                  current.added +
                  ' · ' +
                  x('来源共 ', 'Source total ') +
                  current.total
                : x('尚未检索', 'Not yet checked')}
            </small>
            <small>
              {x(
                '每次检查相关性排序的前 20 条，仅展示近 300 条中的未入库记录。未返回的文献可能仍然存在。',
                'Checks the top 20 ranked hits and keeps the latest 300. Other relevant works may exist.',
              )}
            </small>
            <div className="ex-meta">
              <label className="study-check">
                <input type="checkbox" checked={current.daily} onChange={(e) => update({ daily: e.target.checked })} />
                {x('每日自动更新', 'Refresh daily')}
              </label>
              <Button size="sm" variant="outline" onClick={() => toggle(!showIgnored)}>
                {showIgnored ? x('返回待筛', 'To review') : x('查看已忽略', 'Ignored')} ·{' '}
                {showIgnored ? available.length : current.ignored.length}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={ledger.checking === current.id}
                onClick={() => {
                  if (removing !== current.id) {
                    remove(current.id)
                    return
                  }
                  ledger.edit((s) => ({ ...s, watches: s.watches.filter((w) => w.id !== current.id) }))
                  remove('')
                }}
              >
                {removing === current.id
                  ? x('确认移除，已入库文献保留', 'Confirm removal, keep imported papers')
                  : x('移除跟踪', 'Remove search')}
              </Button>
              {removing === current.id && (
                <Button size="sm" variant="ghost" onClick={() => remove('')}>
                  {x('取消', 'Cancel')}
                </Button>
              )}
            </div>
            {current.error && <p role="alert">{current.error}</p>}
            <div className="ex-scroll">
              {!available.length && current.last > 0 && (
                <p className="ex-empty">{x('此列表暂无其他记录。', 'No other records in this list.')}</p>
              )}
              {available.map((r) => (
                <article className="ex-entry" key={recordIdentity(r)}>
                  <strong>{r.title}</strong>
                  <small>{[r.authors.join(', '), r.year, r.journal, r.doi].filter(Boolean).join(' · ')}</small>
                  {r.abstract && (
                    <details>
                      <summary>{x('展开摘要', 'Read abstract')}</summary>
                      {r.abstract}
                    </details>
                  )}
                  <div className="study-actions">
                    <Button variant="outline" size="sm" disabled={props.busy} onClick={() => props.add([r])}>
                      {x('收录题录', 'Import record')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        update({
                          ignored: showIgnored
                            ? current.ignored.filter((k) => k !== recordIdentity(r))
                            : [...current.ignored, recordIdentity(r)],
                        })
                      }
                    >
                      {showIgnored ? x('恢复候选', 'Restore') : x('忽略此条', 'Dismiss')}
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export function GlossaryDesk(props: ReadyResearch) {
  const [terms, update] = useState(loadTerms)
  const [zh, write] = useState(''),
    [en, other] = useState('')
  const [error, report] = useState(''),
    [editing, change] = useState(-1)
  const [item, select] = useState<StudyMark>()
  const [all, show] = useState(false)
  const [target, language] = useState<'zh' | 'en'>('zh')
  const byId = useMemo(() => new Map(props.papers.map((p) => [p.id, p])), [props.papers])
  const translations = useMemo(
    () =>
      props.marks
        .filter((m) => m.kind === 'translation' && !!m.note && byId.has(m.paperId))
        .map((m) => ({ m, ...checkTranslation(m.text, m.note!, terms, target) })),
    [props.marks, byId, terms, target],
  )
  const issues = translations.filter((t) => t.missing.length || t.numbers)
  const save = (rows: Term[]) => {
    try {
      saveTerms(rows)
      update(rows)
      change(-1)
      other('')
      write('')
      report('')
    } catch (e) {
      report(message(e))
    }
  }
  const duplicate = terms.some(
    (t, i) => i !== editing && (termKey(t.en) === termKey(en) || termKey(t.zh) === termKey(zh)),
  )
  return (
    <div className="ex-split">
      <aside className="ex-pane">
        <h3>
          {x('本机文献术语表', 'Local terminology')} · {terms.length}
        </h3>
        <small>
          {x(
            '新翻译只附上原文命中的词对。修改术语不会覆盖已有译文。',
            'New translations receive only matching pairs. Previous translations stay unchanged.',
          )}
        </small>
        <input
          className="control"
          aria-label={x('中文术语', 'Chinese term')}
          placeholder={x('中文术语', 'Chinese term')}
          value={zh}
          onChange={(e) => write(e.target.value)}
          maxLength={150}
        />
        <input
          className="control"
          aria-label={x('英文术语', 'English term')}
          placeholder={x('英文术语', 'English term')}
          value={en}
          onChange={(e) => other(e.target.value)}
          maxLength={150}
        />
        <div className="study-actions">
          <Button
            variant="primary"
            size="sm"
            disabled={duplicate || !zh.trim() || !en.trim() || (editing < 0 && terms.length >= 2000)}
            onClick={() => {
              const rows = [...terms]
              rows[editing < 0 ? terms.length : editing] = { zh: zh.trim(), en: en.trim() }
              save(rows)
            }}
          >
            {editing < 0 ? x('添加术语', 'Add term') : x('保存修改', 'Save changes')}
          </Button>
          {editing >= 0 ? (
            <Button size="sm" variant="outline" onClick={() => save(terms.filter((_, i) => i !== editing))}>
              {x('移除术语', 'Remove')}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={!terms.length}
              onClick={() => downloadText('terms.json', 'application/json', JSON.stringify(terms, null, 2))}
            >
              {x('导出术语', 'Export')}
            </Button>
          )}
        </div>
        {duplicate && <small>{x('已有相同术语，点击下方原词条修改。', 'Select the existing term to edit.')}</small>}
        {error && <p role="alert">{error}</p>}
        <div className="ex-scroll">
          {terms.map((t, i) => (
            <Row
              key={i}
              className="ex-pick"
              aria-pressed={editing === i}
              onClick={() => {
                change(i)
                write(t.zh)
                other(t.en)
              }}
            >
              {t.zh}
              <small>{t.en}</small>
            </Row>
          ))}
        </div>
      </aside>
      <div className="ex-pane">
        <div className="ex-meta">
          <h3>
            {x('译文校对', 'Translation checks')} · {issues.length} / {translations.length}
          </h3>
          <select
            className="control"
            aria-label={x('译文语言', 'Translation language')}
            value={target}
            onChange={(e) => language(e.target.value as 'zh' | 'en')}
          >
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
          <label className="study-check">
            <input type="checkbox" checked={all} onChange={(e) => show(e.target.checked)} />
            {x('全部译文', 'All translations')}
          </label>
        </div>
        <small>
          {x(
            '对照数字、正负号、不等号及术语。仅标出可能的差异，仍需人工核实原意。',
            'Checks numbers, signs, inequalities and terms. Verify the meaning manually.',
          )}
        </small>
        <div className="ex-scroll">
          {!(all ? translations : issues).length && (
            <p className="ex-empty">
              {x(
                '暂无待核译文。精读时可选段翻译，也可整页对照翻译。',
                'No translations to check. Translate a selection or a full page in the reader.',
              )}
            </p>
          )}
          {(all ? translations : issues).map(({ m, numbers, missing }) => (
            <article key={m.id} className="ex-entry">
              <Button
                variant="text"
                size="inline"
                className="ex-link"
                onClick={() => props.open(m.paperId, m.page, m.text)}
              >
                {byId.get(m.paperId)?.title} · {goLabel(m.page)}
              </Button>
              <strong>
                {numbers && x('请核对数值与符号。', 'Check values and signs. ')}
                {missing.length ? x('待核术语 ', 'Check terms ') + missing.join(' / ') : ''}
              </strong>
              <blockquote>{m.text}</blockquote>
              {item?.id === m.id ? (
                <>
                  <textarea
                    className="control"
                    rows={4}
                    aria-label={x('修订译文', 'Revise translation')}
                    value={item.note ?? ''}
                    onChange={(e) => select({ ...item, note: e.target.value })}
                  />
                  <div className="study-actions">
                    <Button
                      size="sm"
                      disabled={!item.note?.trim()}
                      onClick={() => {
                        props.updateMark(item)
                        select(undefined)
                      }}
                    >
                      {x('采用译文', 'Apply')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => select(undefined)}>
                      {x('取消', 'Cancel')}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p>{m.note}</p>
                  <Button size="sm" variant="outline" onClick={() => select(m)}>
                    {x('修订', 'Edit')}
                  </Button>
                </>
              )}
            </article>
          ))}
        </div>
      </div>
    </div>
  )
}
