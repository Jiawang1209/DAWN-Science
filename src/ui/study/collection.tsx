import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../primitives.js'
import {
  PDF文件图标,
  上传图标,
  研究文稿图标,
  搜索图标,
  星图标,
  铅笔图标,
  网页图标,
  下载图标,
  对话描边图标,
} from '../icons.js'
import { x, coverage, goLabel, kindLabel, Modal } from './common.js'
import { matches, reviewDecision, chapterOf, sourceStale } from './model.js'
import type { useLibraryIndex } from './navigation.js'
import { downloadText, readOne, type MarkOwner } from './storage.js'
import { incomplete, sparseNative, textCount } from './catalog.js'
import { ReferenceOptions, ReferenceTable, compareReferences, useReferenceView } from './reference-table.js'
import { useTextSearch } from './use-text-search.js'
import type { StudyPaper, StudyMark } from './types.js'

const emptyFacets = { from: '', to: '', author: '', journal: '', tag: '', material: '' }
function matchesFacets(p: StudyPaper, f: typeof emptyFacets) {
  if (f === emptyFacets) return true
  const year = Number(/\b\d{4}\b/.exec(p.year)?.[0])
  if (f.from && !(year >= Number(f.from))) return false
  if (f.to && !(year <= Number(f.to))) return false
  if (f.author && !p.authors.toLowerCase().includes(f.author.trim().toLowerCase())) return false
  if (f.journal && !p.journal?.toLowerCase().includes(f.journal.trim().toLowerCase())) return false
  if (f.tag.trim() && !p.tags.some(t => t.toLowerCase() === f.tag.trim().toLowerCase())) return false
  switch (f.material) {
    case 'pdf': return p.hasPdf
    case 'text': return p.hasPdf && textCount(p) > 0
    case 'ocr': return p.deferred ? p.deferred.ocr > 0 : p.pages.some(page => page.origin === 'ocr')
    case 'abstract': return !p.hasPdf && !!p.abstract.trim()
    case 'metadata': return !p.hasPdf && !p.abstract.trim()
    default: return true
  }
}

export function EditPaper({
  original,
  save,
  close,
}: {
  original: StudyPaper
  save: (p: StudyPaper) => void
  close: () => void
}) {
  const [draft, change] = useState(original)
  const [tags, edit] = useState(original.tags.join(', '))
  return (
    <Modal title={x('编辑题录', 'Edit reference')} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (draft.title.trim()) {
            save({
              // OCR and annotations can finish while the metadata editor is open.
              ...original,
              authors: draft.authors,
              year: draft.year,
              doi: draft.doi,
              abstract: draft.abstract,
              journal: draft.journal ?? '',
              title: draft.title.trim(),
              tags: tags
                .split(/[,，]/)
                .map((v) => v.trim())
                .filter(Boolean),
            })
            close()
          }
        }}
      >
        <label>
          {x('题名', 'Title')}
          <input
            className="control"
            autoFocus
            required
            value={draft.title}
            maxLength={1000}
            onChange={(e) => change({ ...draft, title: e.target.value })}
          />
        </label>
        <label>
          {x('作者', 'Authors')}
          <input
            className="control"
            value={draft.authors}
            onChange={(e) => change({ ...draft, authors: e.target.value })}
          />
        </label>
        <div className="study-row">
          <label>
            {x('年份', 'Year')}
            <input className="control" value={draft.year} onChange={(e) => change({ ...draft, year: e.target.value })} />
          </label>
          <label>
            {x('期刊', 'Journal')}
            <input
              className="control"
              value={draft.journal ?? ''}
              onChange={(e) => change({ ...draft, journal: e.target.value })}
            />
          </label>
        </div>
        <label>
          DOI
          <input className="control" value={draft.doi} onChange={(e) => change({ ...draft, doi: e.target.value })} />
        </label>
        <label>
          {x('标签，用逗号分开', 'Tags, separated by commas')}
          <input className="control" value={tags} onChange={(e) => edit(e.target.value)} />
        </label>
        <label>
          {x('摘要', 'Abstract')}
          <textarea
            className="control"
            value={draft.abstract}
            rows={6}
            onChange={(e) => change({ ...draft, abstract: e.target.value })}
          />
        </label>
        <div className="study-actions">
          <Button type="submit" variant="primary">
            {x('保存题录', 'Save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

interface MarksProps {
  marks: StudyMark[]
  papers: StudyPaper[]
  go: (id: string, page: number, text?: string) => void
  edit: (m: StudyMark, remove?: boolean) => void
  hand: (m: StudyMark, kind: 'pin' | 'quote', plan?: 'method' | 'figure') => void
}
export function Notebook({ marks, papers, go, edit, hand }: MarksProps) {
  const [q, search] = useState(''),
    [kind, filter] = useState('')
  const [current, change] = useState<StudyMark>()
  const [picture, enlarge] = useState<StudyMark>()
  const byId = useMemo(() => new Map(papers.map(p => [p.id, p])), [papers])
  const counts = new Map<StudyMark['kind'], number>()
  for (const mark of marks) counts.set(mark.kind, (counts.get(mark.kind) ?? 0) + 1)
  const items = marks.filter(
    (m) =>
      (!kind || m.kind === kind) &&
      [m.text, m.note, byId.get(m.paperId)?.title].some((t) =>
        t?.toLowerCase().includes(q.toLowerCase()),
      ),
  )
  return (
    <section className="study-book" data-gallery={kind === 'figure' && items.length > 1}>
      <div className="study-row">
        <input
          className="control"
          type="search"
          placeholder={x('查找摘录和笔记', 'Search notes')}
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <select className="control" aria-label={x('类型', 'Type')} value={kind} onChange={(e) => filter(e.target.value)}>
          <option value="">
            {x('全部', 'All')} · {marks.length}
          </option>
          {[...counts.keys()].map((k) => (
            <option value={k} key={k}>
              {kindLabel(k)} · {counts.get(k)}
            </option>
          ))}
        </select>
      </div>
      {!items.length && (
        <p className="study-caption">
          {x(
            '在原文中选取文字或裁取图表，保存后就能在这里回看。',
            'Select text or capture a figure while reading to start a notebook.',
          )}
        </p>
      )}
      {items.map((m) => {
        const paper = byId.get(m.paperId)
        if (!paper) return null
        const stale = m.kind !== 'figure' && sourceStale(paper, m.page, m.text)
        return (
          <article key={m.id}>
            <div className="study-row">
              <strong>{kindLabel(m.kind)}</strong>
              <Button variant="ghost" size="sm" onClick={() => change(m)}>
                <铅笔图标 />
                {x('编辑', 'Edit')}
              </Button>
            </div>
            <Button variant="ghost" size="sm" className="study-source" onClick={() => go(paper.id, m.page, m.text)}>
              {goLabel(m.page)} · {paper.title}
            </Button>
            {stale && <small className="study-warn">{x('原句未匹配，请复核', 'Quote changed. Check source.')}</small>}
            {m.image && <Button variant="ghost" size="inline" type="button" className="study-figure-preview"
              aria-label={x('放大图表', 'Enlarge figure') + ' · ' + m.text} onClick={() => enlarge(m)}>
              <img loading="lazy" decoding="async" src={m.image} alt={m.text} />
            </Button>}
            <blockquote>{m.text}</blockquote>
            {m.note && <p>{m.note}</p>}
            {marks
              .filter((other) => m.links?.includes(other.id) || other.links?.includes(m.id))
              .map((other) => (
                <Button
                  key={other.id}
                  variant="text"
                  size="sm"
                  onClick={() => go(other.paperId, other.page, other.text)}
                >
                  {kindLabel(other.kind)} · {goLabel(other.page)} {other.text.slice(0, 22)}
                </Button>
              ))}
            <div className="study-actions">
              {(m.kind === 'method' || m.kind === 'figure') && (
                <Button variant="outline" size="sm" disabled={stale}
                  onClick={() => hand(m, 'pin', m.kind === 'method' ? 'method' : 'figure')}>
                  {m.kind === 'method' ? x('用我的数据分析', 'Apply to my data') : x('用我的数据绘图', 'Plot my data')}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => hand(m, 'pin')}>
                {x('在 IDE 旁看', 'Pin by IDE')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => hand(m, 'quote')}>
                {x('带入分析', 'Use in analysis')}
              </Button>
            </div>
          </article>
        )
      })}
      {picture?.image && (
        <Modal title={picture.text || x('图表', 'Figure')} close={() => enlarge(undefined)}>
          <img className="study-enlarged" src={picture.image} alt={picture.text} />
          <Button variant="text" size="sm" onClick={() => { enlarge(undefined); go(picture.paperId, picture.page) }}>
            {goLabel(picture.page)} · {byId.get(picture.paperId)?.title}
          </Button>
        </Modal>
      )}
      {current && (
        <Modal title={x('编辑摘录', 'Edit note')} close={() => change(undefined)}>
          <blockquote>{current.text}</blockquote>
          <label>
            {x('类型', 'Type')}
            <select
              className="control"
              value={current.kind}
              onChange={(e) => change({ ...current, kind: e.target.value as StudyMark['kind'] })}
            >
              {(['method', 'intro', 'result', 'figure', 'note', 'question', 'highlight', 'translation'] as const).map(
                (k) => (
                  <option key={k} value={k}>
                    {kindLabel(k)}
                  </option>
                ),
              )}
            </select>
          </label>
          <label>
            {x('我的笔记', 'My notes')}
            <textarea
              className="control"
              rows={6}
              autoFocus
              value={current.note ?? ''}
              onChange={(e) => change({ ...current, note: e.target.value })}
            />
          </label>
          {marks
            .filter(
              (m) =>
                m.paperId === current.paperId && m.id !== current.id && (m.kind === 'figure' || m.kind === 'method'),
            )
            .map((m) => (
              <label key={m.id} className="study-check">
                <input
                  type="checkbox"
                  checked={current.links?.includes(m.id) ?? false}
                  onChange={(e) =>
                    change({
                      ...current,
                      links: e.target.checked
                        ? [...(current.links ?? []), m.id]
                        : (current.links?.filter((id) => id !== m.id) ?? []),
                    })
                  }
                />
                {x('关联', 'Link')} {kindLabel(m.kind)} · {goLabel(m.page)} {m.text.slice(0, 35)}
              </label>
            ))}
          <div className="study-row">
            <Button
              variant="ghost"
              onClick={() => {
                edit(current, true)
                change(undefined)
              }}
            >
              {x('移除摘录', 'Remove note')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                edit(current)
                change(undefined)
              }}
            >
              {x('保存', 'Save')}
            </Button>
          </div>
        </Modal>
      )}
    </section>
  )
}

function Revisions({ paper }: { paper: StudyPaper }) {
  const [loaded, load] = useState<StudyPaper>()
  const [error, fail] = useState(false)
  const count = paper.deferred?.revisions ?? paper.edits?.length ?? 0
  if (!count) return null
  const edits = paper.edits ?? loaded?.edits
  return (
    <details
      onToggle={(event) => {
        if (event.currentTarget.open && !edits) {
          fail(false)
          void readOne('papers', paper.id)
            .then((original) => (original ? load(original) : fail(true)))
            .catch(() => fail(true))
        }
      }}
    >
      <summary>
        {x('文本更正记录', 'Text revisions')} · {count}
      </summary>
      {error ? (
        <p role="alert">{x('读取失败', 'Could not read revisions')}</p>
      ) : (
        edits?.map((item, i) => (
          <p key={i}>
            {goLabel(item.page)} · {new Date(item.at).toLocaleString()}
            <br />
            {item.before.slice(0, 120)} → {item.after.slice(0, 120)}
          </p>
        ))
      )}
    </details>
  )
}

export interface CollectionProps extends MarksProps {
  owners: MarkOwner[]
  index: ReturnType<typeof useLibraryIndex>
  onCurrent: (id: string) => void
  browser: ReturnType<typeof useLibraryBrowser>
  setScope: (value: string) => void
  active: () => boolean
  pending: boolean
  upload: (folder?: boolean, attach?: string) => void
  references: (paper: StudyPaper) => void
  discover: (source: 'library' | 'OpenAlex') => void
  topic: string
  topics: string[]
  create: () => void
  addToTopic: (name: string) => void
  selected: string[]
  select: (ids: string[]) => void
  update: (paper: StudyPaper) => void
  focus: string
  setFocus: (id: string) => void
  compare: (ids: string[]) => void
  extract: () => void
  screening: () => void
  discuss: () => void
  ocr: (id: string) => void
  reparse: (id: string, restore: boolean) => void
  processing: boolean
  pages: Record<string, number>
  query: string
  search: (v: string) => void
  filter: string
}
export function useLibraryBrowser(scopeRevision: number, topic: string, filter: string) {
  const view = useReferenceView()
  const [screen, setScreen] = useState('')
  const [advanced, expand] = useState(false)
  const [notes, searchNotes] = useState(false)
  const [facets, refine] = useState(emptyFacets)
  useLayoutEffect(() => {
    setScreen('')
    expand(false)
    searchNotes(false)
    refine(emptyFacets)
    view.position.current = { x: 0, y: 0, resultKey: '' }
  }, [scopeRevision, topic, filter])
  return { scopeRevision, view, screen, setScreen, advanced, expand, notes, searchNotes, facets, refine }
}

export function StudyCollection(props: CollectionProps) {
  const {
    papers,
    marks,
    go,
    update,
    topic,
    topics,
    selected,
    select,
    filter,
    query,
    search,
    focus,
    setFocus,
  } = props
  const [editing, edit] = useState<StudyPaper>()
  const [reasons, rememberReason] = useState<Record<string, string>>({})
  const { view, screen, setScreen, advanced, expand, notes, searchNotes, facets, refine } = props.browser
  const { sort } = view
  const [intent, guide] = useState<'discuss' | 'screen'>()
  const list = useRef<HTMLElement>(null)
  useLayoutEffect(() => guide(undefined), [props.browser.scopeRevision, topic, filter])
  const count = Object.values(facets).filter(v => v.trim()).length
  const archive = filter === 'archive'
  const notebook = filter === 'notes'
  const { duplicates, section } = props.index
  const { onCurrent } = props
  const { hits, pending, scan } = useTextSearch(papers, query, props.active, notes ? props.owners : undefined)
  const partial = props.pending || pending
  const decision = (p: StudyPaper) => p.decisions?.findLast((d) => d.topic === topic)
  const filtered = useMemo(
    () =>
      papers
        .filter(
          (p) =>
            !!p.archived === archive &&
            (!topic || p.topics?.includes(topic)) &&
            (filter !== 'star' || p.starred) &&
            (filter !== 'duplicates' || duplicates.ids.has(p.id)) &&
            (filter !== 'recent' || props.pages[p.id]) &&
            (filter !== 'incomplete' || incomplete(p)) &&
            matchesFacets(p, facets) &&
            (!screen || (p.decisions?.findLast((d) => d.topic === topic)?.status ?? 'new') === screen) &&
            (hits?.has(p.id) || matches(p, query)),
        )
        .sort(compareReferences(sort, topic)),
    [papers, filter, topic, archive, query, sort, screen, props.pages, duplicates, hits, facets],
  )
  const current = filtered.find((p) => p.id === focus) ?? filtered[0]
  // The middle conversation must follow the row actually visible after filtering.
  const currentId = current?.id ?? ''
  useLayoutEffect(() => onCurrent(currentId), [currentId, onCurrent])
  const reason = current ? (reasons[current.id] ?? '') : ''
  const input = (v: string) => {
    if (current) rememberReason((prev) => ({ ...prev, [current.id]: v }))
  }
  const markIds = new Set(filtered.map((p) => p.id))
  const hiddenCount = selected.filter(id => !markIds.has(id)).length
  const askLabel = x('跨篇提问', 'Ask selected')
  const screenLabel = x('专题筛选', 'Screen')
  function start(action: 'discuss' | 'screen') {
    if (selected.length >= (action === 'discuss' ? 2 : 1)) {
      guide(undefined)
      if (action === 'discuss') props.discuss()
      else props.screening()
      return
    }
    guide(action)
    list.current?.querySelector<HTMLInputElement>(
      '.study-row-paper[data-current=true] input:not(:checked)',
    )?.focus({ preventScroll: true })
  }
  const needsSelection = intent && selected.length < (intent === 'discuss' ? 2 : 1)
  const searchPages =
    current && query.trim()
      ? current.pages.filter((pg) => pg.text.toLowerCase().includes(query.trim().toLowerCase()))
      : []
  return (
    <div className="study-library">
      <main className="study-table" ref={list}>
        <div className="study-head">
          <h2>
            {topic || section?.title} <small>{filtered.length}</small>
          </h2>
          {!notebook && (
            <label className="study-search">
              <搜索图标 />
              <input
                className="control control-integrated"
                type="search"
                aria-label={x('搜索题名、作者、标签或全文', 'Search title, author, tag or text')}
                placeholder={x('搜索题名、作者、标签或全文', 'Search title, author, tag or text')}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
          )}
        </div>
        {!notebook && !!query.trim() && props.owners.length > 0 && (
          <label className="study-actions study-search-notes">
            <input type="checkbox" checked={notes} onChange={e => searchNotes(e.target.checked)} />
            {x('同时查找摘录和笔记', 'Include excerpts and notes')}
          </label>
        )}
        {(pending || scan?.error) && (
          <small role={scan?.error ? 'alert' : 'status'}>
            {scan?.error ?? x('正在检索全文…', 'Searching full text…')} {scan ? scan.done + ' / ' + scan.total : ''}
          </small>
        )}
        {notebook ? (
          !partial && <Notebook {...props} marks={marks.filter((m) => markIds.has(m.paperId))} />
        ) : (
          <>
            <div className="study-filters">
              <select
                className="control"
                value={screen}
                aria-label={x('筛选决定', 'Screening')}
                onChange={(e) => setScreen(e.target.value)}
              >
                <option value="">{x('筛选状态', 'Screening')}</option>
                <option value="new">{x('未筛选', 'Unscreened')}</option>
                <option value="include">{x('已纳入', 'Included')}</option>
                <option value="unsure">{x('待定', 'Pending')}</option>
                <option value="exclude">{x('已排除', 'Excluded')}</option>
              </select>
              <Button variant="ghost" size="sm" aria-expanded={advanced} onClick={() => expand(!advanced)}>
                {x('更多筛选', 'Filters')}{count ? ' · ' + count : ''}
              </Button>
              <ReferenceOptions view={view} hasRows={!!filtered.length}>
                {!archive && (filtered.length > 0 || selected.length > 0) && (
                  <div className="study-selection-tools">
                    <Button size="sm" variant={intent === 'screen' ? 'secondary' : 'ghost'} onClick={() => start('screen')}
                      data-tooltip={x('按纳入和排除标准核对勾选的论文', 'Check the selected papers against your eligibility criteria')}>
                      {screenLabel}
                    </Button>
                    <Button size="sm" variant={intent === 'discuss' ? 'secondary' : 'ghost'} onClick={() => start('discuss')}
                      data-tooltip={x('勾选至少两篇，一起讨论', 'Check at least two papers to discuss them together')}>
                      <对话描边图标 />{askLabel}
                    </Button>
                  </div>
                )}
              </ReferenceOptions>
            </div>
            {advanced && (
              <div className="study-refine">
                {([['from', x('起始年份', 'From year')], ['to', x('截止年份', 'To year')],
                  ['author', x('作者', 'Author')], ['journal', x('期刊', 'Journal')],
                  ['tag', x('标签', 'Tag')]] as const).map(([id, label]) =>
                  <label key={id}>{label}
                    <input className="control" value={facets[id]} {...(id === 'from' || id === 'to'
                      ? { inputMode: 'numeric', maxLength: 4 } as const : {})}
                      onChange={e => refine({ ...facets, [id]: e.target.value })} />
                  </label>)}
                <label>{x('材料', 'Material')}
                  <select className="control" value={facets.material} onChange={e => refine({ ...facets, material: e.target.value })}>
                    <option value="">{x('不限', 'All')}</option>
                    <option value="pdf">{x('有 PDF', 'With PDF')}</option>
                    <option value="text">{x('PDF 有可检索文本', 'Searchable PDF text')}</option>
                    <option value="ocr">{x('含 OCR 页', 'With OCR pages')}</option>
                    <option value="abstract">{x('只有摘要', 'Abstract only')}</option>
                    <option value="metadata">{x('仅题录', 'Metadata only')}</option>
                  </select>
                </label>
                <Button variant="text" size="sm" onClick={() => refine(emptyFacets)}>{x('清空条件', 'Reset filters')}</Button>
                {facets.from && facets.to && Number(facets.from) > Number(facets.to) &&
                  <small role="alert">{x('起始年份晚于截止年份', 'Start year exceeds end year')}</small>}
              </div>
            )}
            {intent && !archive && (
              <div className="study-selection-guide" role="status">
                <span>{intent === 'discuss'
                  ? needsSelection
                    ? x('勾选至少两篇论文，再点「跨篇提问」。', 'Check at least two papers, then choose Ask selected.')
                    : x('已选 ' + selected.length + ' 篇，点「跨篇提问」开始讨论。', selected.length + ' selected. Choose Ask selected to start.')
                  : needsSelection
                    ? x('勾选要核对的论文，再点「专题筛选」。', 'Check papers, then choose Screen.')
                    : x('点「专题筛选」填写纳入与排除标准。', 'Choose Screen to define eligibility criteria.')}</span>
                {!partial && needsSelection && filtered.length > selected.length - hiddenCount && (
                  <Button variant="text" size="xs" onClick={() => select([...new Set([...selected, ...markIds])])}>
                    {x('勾选当前结果', 'Check results')} · {filtered.length}
                  </Button>
                )}
                <Button variant="text" size="xs" onClick={() => guide(undefined)}>{x('收起提示', 'Dismiss')}</Button>
              </div>
            )}
            {selected.length > 0 && (
              <div className="study-bulk">
                <strong>
                  {x('已选', 'Selected')} {selected.length}
                </strong>
                <Button variant="text" size="sm" onClick={() => select([])}>{x('清除选择', 'Clear selection')}</Button>
                {!partial && hiddenCount > 0 && <>
                  <small>{hiddenCount} {x('篇不在当前结果中', 'outside these results')}</small>
                  {filtered.length > 0 && <Button size="sm" variant="text" onClick={() => select([...markIds])}>
                    {x('只选当前结果', 'Select these results only')} · {filtered.length}
                  </Button>}
                </>}
                <select
                  className="control"
                  value=""
                  aria-label={x('加入专题', 'Add to collection')}
                  onChange={(e) => {
                    const name = e.target.value
                    if (name === '__new__') props.create()
                    else if (name) props.addToTopic(name)
                  }}
                >
                  <option value="">{x('加入专题', 'Add to collection')}</option>
                  {topics.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                  <option value="__new__">{x('新建专题', 'New collection')}</option>
                </select>
                {selected.length === 2 && selected.every((id) => papers.find((p) => p.id === id)?.hasPdf) && (
                  <Button size="sm" onClick={() => props.compare(selected)}>
                    {x('双篇对照', 'Compare')}
                  </Button>
                )}
                {!archive && (
                  <Button variant="primary" size="sm" onClick={props.extract}>
                    {x('对照提取', 'Extract')}
                  </Button>
                )}
              </div>
            )}
            {filtered.length > 0 ? (
              <ReferenceTable papers={filtered} topic={topic} current={currentId} selected={selected}
                resultKey={JSON.stringify([props.browser.scopeRevision, filter, topic, query, facets, screen, notes, sort])}
                view={view} partial={partial} focus={setFocus} open={id => go(id, props.pages[id] ?? 1)} select={select} />
            ) : !partial && (
              <div className="study-list">
                <div className="study-welcome">
                  <div className="study-motif">
                    <研究文稿图标 />
                  </div>
                  <h2>
                    {!papers.length
                      ? x('从一篇文献开始', 'Start with a paper')
                      : x('没有符合条件的文献', 'No matching papers')}
                  </h2>
                  <p>
                    {x(
                      '将 PDF 或题录拖到这里，或从电脑选择文件。',
                      'Drop PDFs and references here, or browse your computer.',
                    )}
                  </p>
                  <div className="study-actions">
                    <Button variant="outline" onClick={() => props.upload()}>
                      <上传图标 />
                      {x('选择文件', 'Choose files')}
                    </Button>
                    <Button variant="ghost" onClick={() => props.discover('OpenAlex')}>
                      <网页图标 />
                      {x('检索题名或 DOI', 'Search title or DOI')}
                    </Button>
                  </div>
                  <small>PDF · BibTeX · RIS · CSL JSON · Zotero JSON · EndNote XML/ENW · PubMed NBIB · WoS</small>
                </div>
              </div>
            )}
          </>
        )}
      </main>
      {!notebook && current && view.details && (
        <aside key={current.id} className="study-detail">
          <div className="study-row">
            <strong>{x('文献详情', 'Reference details')}</strong>
            <div className="study-actions">
              <Button
                data-tooltip={
                  current.starred ? x('取消收藏', 'Remove from favorites') : x('收藏文献', 'Add to favorites')
                }
                aria-label={x('切换收藏', 'Toggle favorite')}
                aria-pressed={!!current.starred}
                variant="ghost"
                size="icon"
                onClick={() => update({ ...current, starred: !current.starred })}
              >
                <星图标 />
              </Button>
              <Button
                data-tooltip={x('编辑题录', 'Edit reference')}
                aria-label={x('编辑题录', 'Edit reference')}
                variant="ghost"
                size="icon"
                onClick={() => edit(current)}
              >
                <铅笔图标 />
              </Button>
            </div>
          </div>
          <h3>{current.title}</h3>
          {duplicates.ids.has(current.id) && (
            <section>
              <strong>{x('疑似重复', 'Possible duplicates')}</strong>
              <p>
                {x(
                  'DOI 相同，或题名与年份相同。核对版本后可分别保留或归档。',
                  'Same DOI or title and year. Check the versions before archiving.',
                )}
              </p>
              {duplicates
                .related(current)
                .slice(0, 10)
                .map((other) => (
                  <Button
                    key={other.id}
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      props.setScope('duplicates')
                      setFocus(other.id)
                    }}
                  >
                    {x('核对', 'Check')} · {other.title.slice(0, 34)} · {coverage(other)}
                  </Button>
                ))}
            </section>
          )}
          <dl className="study-reference-info">
            {[[x('作者', 'Author'), current.authors], [x('年份', 'Year'), current.year], [x('期刊', 'Journal'), current.journal],
              ['DOI', current.doi], [x('标签', 'Tags'), current.tags.join(' · ')]].map(([label, value]) =>
                value && <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <div className="study-actions">
            <Button size="sm" variant="primary" onClick={() => go(current.id, props.pages[current.id] ?? 1)}>
              <PDF文件图标 />
              {props.pages[current.id] ? x('继续阅读', 'Resume') : x('打开精读', 'Open reader')}
            </Button>
            {!current.hasPdf ? (
              <Button size="sm" onClick={() => props.upload(false, current.id)}>
                {x('补充 PDF', 'Attach PDF')}
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => update({ ...current, progress: current.progress === 'read' ? 'reading' : 'read' })}
              >
                {current.progress === 'read' ? x('已读', 'Read') : x('标为已读', 'Mark read')}
              </Button>
            )}
          </div>
          {current.abstract && (
            <section>
              <strong>{x('摘要', 'Abstract')}</strong>
              <p>{current.abstract}</p>
            </section>
          )}
          <section>
            <strong>{x('解析情况', 'Parsing')}</strong>
            <p>
              {coverage(current)} · OCR{' '}
              {current.deferred?.ocr ?? current.pages.filter((pg) => pg.origin === 'ocr').length}
            </p>
            {current.hasPdf &&
              (current.deferred?.sparse ??
                current.pages.some(sparseNative)) && (
                <Button size="sm" variant="outline" disabled={props.processing} onClick={() => props.ocr(current.id)}>
                  {x('本机 OCR 空白及少字页', 'OCR sparse pages locally')}
                </Button>
              )}
            {current.hasPdf && (
              <div className="study-actions">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={props.processing}
                  onClick={() => props.reparse(current.id, false)}
                >
                  {x('重新解析全文', 'Reparse PDF')}
                </Button>
                {(current.deferred?.restore ?? !!current.priorLayout?.length) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={props.processing}
                    onClick={() => props.reparse(current.id, true)}
                  >
                    {x('恢复上次解析', 'Restore previous text')}
                  </Button>
                )}
              </div>
            )}
            <Revisions key={current.modified} paper={current} />
            {hits?.get(current.id)?.map((hit) => (
              <Button
                variant="ghost"
                size="sm"
                className="study-hit"
                key={hit.note?.id ?? hit.page}
                onClick={() => go(current.id, hit.page, hit.note ? hit.note.anchor : query.trim())}
              >
                <strong>{hit.note && x('摘录与笔记 · ', 'Note · ')}{goLabel(hit.page)}</strong> {hit.snippet}
              </Button>
            ))}
            {searchPages.slice(0, 12).map((pg) => {
              const at = pg.text.toLowerCase().indexOf(query.trim().toLowerCase())
              return (
                <Button
                  variant="ghost"
                  size="sm"
                  className="study-hit"
                  key={pg.page}
                  onClick={() => go(current.id, pg.page, query.trim())}
                >
                  <strong>{goLabel(pg.page)}</strong> {pg.text.slice(Math.max(0, at - 36), at + 70)}
                </Button>
              )
            })}
          </section>
          <section>
            <strong>
              {x('筛选决定', 'Screening')} · {topic || x('全部文献', 'All')}
            </strong>
            <input
              className="control"
              placeholder={x('记录理由', 'Decision reason')}
              value={reason}
              onChange={(e) => input(e.target.value)}
            />
            <div className="study-actions">
              {(['include', 'unsure', 'exclude'] as const).map((status) => (
                <Button
                  key={status}
                  size="sm"
                  variant={decision(current)?.status === status ? 'primary' : 'outline'}
                  onClick={() => {
                    update(reviewDecision(current, topic, status, reason))
                    input('')
                  }}
                >
                  {status === 'include'
                    ? x('纳入', 'Include')
                    : status === 'exclude'
                      ? x('排除', 'Exclude')
                      : x('待定', 'Pending')}
                </Button>
              ))}
            </div>
            {decision(current) && (
              <p>
                {decision(current)?.reason}{' '}
                <Button
                  size="xs"
                  variant="text"
                  onClick={() =>
                    update({ ...current, decisions: current.decisions!.filter((d) => d !== decision(current)) })
                  }
                >
                  {x('撤销决定', 'Undo decision')}
                </Button>
              </p>
            )}
          </section>
          <Button size="sm" variant="outline" onClick={() => props.references(current)}>
            {x('库内引文线索', 'DOI connections')}
          </Button>
          {!!current.transfers?.length && (
            <details>
              <summary>
                {x('交给分析的记录', 'Staged references')} · {current.transfers.length}
              </summary>
              {current.transfers
                .slice()
                .reverse()
                .map((transfer, i) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    key={i}
                    className="study-hit"
                    onClick={() => go(current.id, transfer.page)}
                  >
                    {goLabel(transfer.page)} · {transfer.project} / {transfer.session} ·{' '}
                    {new Date(transfer.at).toLocaleString()}
                  </Button>
                ))}
              <small>{x('仅表示已传到工作台，不代表采用或执行。', 'Staged only, not evidence of execution.')}</small>
            </details>
          )}
          {current.hasPdf && (
            <section>
              {(current.deferred?.headings ?? current.pages)
                .filter((pg) => pg.heading && chapterOf(pg.heading))
                .slice(0, 8)
                .map((pg) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    key={pg.page}
                    className="study-hit"
                    onClick={() => go(current.id, pg.page)}
                  >
                    {goLabel(pg.page)} · {pg.heading}
                  </Button>
                ))}
            </section>
          )}
          <div className="study-actions">
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                downloadText(
                  'reference.json',
                  'application/json',
                  JSON.stringify(
                    [
                      {
                        title: current.title,
                        author: current.authors ? [{ literal: current.authors }] : [],
                        year: current.year,
                        DOI: current.doi,
                        abstract: current.abstract,
                        tags: current.tags,
                        publicationTitle: current.journal,
                      },
                    ],
                    null,
                    2,
                  ),
                )
              }
            >
              <下载图标 />
              {x('导出题录', 'Export reference')}
            </Button>
            {topic && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  select(selected.filter(id => id !== current.id))
                  update({ ...current, topics: current.topics?.filter(t => t !== topic) ?? [] })
                }}
              >
                {x('移出专题', 'Remove from collection')}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                select(selected.filter((id) => id !== current.id))
                update({ ...current, archived: !current.archived })
              }}
            >
              {archive ? x('恢复到文献库', 'Restore') : x('归档', 'Archive')}
            </Button>
          </div>
        </aside>
      )}
      {editing && (
        <EditPaper
          original={papers.find((p) => p.id === editing.id) ?? editing}
          close={() => edit(undefined)}
          save={update}
        />
      )}
    </div>
  )
}
