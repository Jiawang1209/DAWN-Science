import { useEffect, useMemo, useState } from 'react'
import { Button, Row } from '../primitives.js'
import { goLabel, x, message } from './common.js'
import { downloadText, visitPapers } from './storage.js'
import type { ReadyResearch } from './research.js'
import type { StudyPaper } from './types.js'
import { createIndex, sharedReferences, type Network, type Relation, type HandLink } from './reference-index.js'

function relationName(kind: Relation['kind']) {
  switch (kind) {
    case 'doi':
      return x('文末 DOI', 'DOI in references')
    case 'title':
      return x('题名匹配，待核', 'Title match, verify')
    case 'ambiguous':
      return x('多个版本，待核', 'Ambiguous edition')
    case 'mention':
      return x('正文提及，未确认引用', 'Mention only')
    case 'unknown':
      return x('范围外或未收录', 'Not in scope')
    case 'supplement':
      return x('补充材料', 'Supplement')
    case 'same-study':
      return x('同一研究', 'Same study')
    case 'related':
      return x('相关论文', 'Related')
  }
}
function manual(kind: Relation['kind']): kind is HandLink['kind'] {
  return kind === 'supplement' || kind === 'related' || kind === 'same-study'
}
function pair(r: HandLink | Relation, other: HandLink | Relation) {
  return (
    (r.from === other.from && r.to === other.to) ||
    (r.from === other.to && r.to === other.from && r.kind !== 'supplement')
  )
}
function diagram(p: StudyPaper, papers: Map<string, StudyPaper>, links: Relation[], choose: (id: string) => void) {
  const incoming = links.filter((r) => r.to === p.id)
  const outgoing = links.filter((r) => r.from === p.id)
  const draw = (row: Relation, i: number, side: 'in' | 'out', length: number) => {
    const left = side === 'in'
    const y = 50 + (i - (length - 1) / 2) * 32
    const id = left ? row.from : row.to
    const title = papers.get(id)
    return (
      <div className="ex-edge" key={side + i}>
        <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
          <path
            vectorEffect="non-scaling-stroke"
            fill="none"
            d={left ? 'M26 ' + y + ' C32 ' + y + ' 31 50 37 50' : 'M63 50 C69 50 68 ' + y + ' 74 ' + y}
            stroke="currentColor"
            strokeWidth="1.4"
            strokeDasharray={manual(row.kind) || !id ? '4 3' : undefined}
          />
        </svg>
        <button
          type="button"
          className="ex-node"
          style={{ top: y + '%', left: left ? '0%' : '74%' }}
          disabled={!id}
          onClick={() => choose(id)}
          data-tooltip={title?.title || row.label}
        >
          <small>
            {title?.year || ''} {relationName(row.kind)}
          </small>
          <span>{title?.title || row.label}</span>
        </button>
      </div>
    )
  }
  return (
    <div className="ex-chart" role="group" aria-label={x('局部引文图', 'Local graph')}>
      <div className="ex-node ex-center">
        <small>
          {p.year} · {x('当前篇', 'Selected')}
        </small>
        <span data-hint-anchor="" data-tooltip={p.title}>{p.title}</span>
      </div>
      {incoming.slice(0, 3).map((r, i) => draw(r, i, 'in', Math.min(3, incoming.length)))}
      {outgoing.slice(0, 3).map((r, i) => draw(r, i, 'out', Math.min(3, outgoing.length)))}
    </div>
  )
}
export function ReferenceDesk(props: ReadyResearch) {
  const { papers, open, initialPaper, selectPaper: choose, state, ledger } = props
  const [network, set] = useState<Network>()
  const [mode, show] = useState<'focus' | 'missing' | 'check'>('focus')
  const [term, filter] = useState('')
  const [size, more] = useState(60)
  const [dialog, toggle] = useState(false)
  const [kind, relate] = useState<HandLink['kind']>('supplement')
  const [peer, target] = useState(''),
    [title, search] = useState(''),
    [note, explain] = useState('')
  const index = useMemo(() => new Map(papers.map((p) => [p.id, p])), [papers])
  const [failure, fail] = useState('')
  useEffect(() => {
    set(undefined)
    fail('')
    const controller = new AbortController()
    const { signal } = controller
    const { graph, index: scan, add } = createIndex(papers)
    const timer = setTimeout(() => {
      void visitPapers(papers, signal, props.active, (paper) => {
        scan(paper)
        return true
      })
        .then(() => {
          if (signal.aborted) return
          for (const r of state.links)
            if (index.has(r.from) && index.has(r.to)) add({ ...r, label: r.note, page: 0, text: r.note })
          set(graph)
        })
        .catch((e) => {
          if (!signal.aborted) fail(message(e))
        })
    }, 0)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [papers, index, state.links, props.active])
  const current = index.get(initialPaper) ?? papers[0]
  const missing = useMemo(() => (network ? sharedReferences(network) : []), [network])
  const ranking = useMemo(
    () =>
      !network
        ? []
        : papers
            .map((p) => ({
              p,
              n: (network.incoming.get(p.id)?.length ?? 0) + (network.outgoing.get(p.id)?.length ?? 0),
            }))
            .sort((a, b) => b.n - a.n || b.p.year.localeCompare(a.p.year)),
    [network, papers],
  )
  if (failure) return <p role="alert">{failure}</p>
  if (!network) return <p className="ex-empty">{x('正在本机核对参考文献…', 'Indexing references on this device…')}</p>
  if (!current)
    return (
      <p className="ex-empty">{x('请先在文献库添加论文，或清除选择。', 'Add papers or clear the selection first.')}</p>
    )
  const change = (id: string) => {
    choose(id)
    show('focus')
    toggle(false)
    target('')
    search('')
    explain('')
    more(60)
  }
  const outgoing = network.outgoing.get(current.id) ?? [],
    incoming = network.incoming.get(current.id) ?? []
  const edges = [...outgoing, ...incoming]
  const list = ranking.filter(({ p }) =>
    [p.title, p.doi, p.year, p.authors].join(' ').toLowerCase().includes(term.toLowerCase().trim()),
  )
  const possible = papers
    .filter((p) => p.id !== current.id && [p.title, p.doi].join(' ').toLowerCase().includes(title.trim().toLowerCase()))
    .slice(0, 150)
  const exists = state.links.some((r) => r.kind === kind && pair(r, { from: current.id, to: peer, kind, note }))
  const exportGraph = () =>
    downloadText(
      'references.json',
      'application/json',
      JSON.stringify(
        {
          papers: ranking.map(({ p }) => ({
            id: p.id,
            title: p.title,
            year: p.year,
            doi: p.doi,
            referenceSectionDetected: network.listed.has(p.id),
            partial: network.truncated.has(p.id),
          })),
          connections: network.edges,
          unconfirmedMentions: network.unresolved,
        },
        null,
        2,
      ),
    )
  const render = (r: Relation, i: number) => {
    const source = index.get(r.from)!,
      other = index.get(r.to)
    const user = manual(r.kind)
    const below = r.from === current.id && mode === 'focus'
    return (
      <article className="ex-entry" key={i}>
        <div className="ex-meta">
          <strong>{relationName(r.kind)}</strong>
          <Button variant="text" size="inline" className="ex-link" onClick={() => change(source.id)}>
            {source.title}
          </Button>
          {other && (
            <>
              <span>→</span>
              <Button variant="text" size="inline" className="ex-link" onClick={() => change(other.id)}>
                {other.title}
              </Button>
            </>
          )}
        </div>
        {r.text && <blockquote>{r.text}</blockquote>}
        {r.place && <blockquote>{r.place.text}</blockquote>}
        <div className="study-actions">
          {!user && (
            <Button size="xs" variant="outline" onClick={() => open(r.from, r.page, r.text)}>
              {x('核对出处', 'Verify')} · {goLabel(r.page)}
            </Button>
          )}
          {r.place && (
            <Button size="xs" variant="outline" onClick={() => open(r.from, r.place!.page, r.place!.text)}>
              {x('正文引用处', 'In text')} · {goLabel(r.place.page)}
            </Button>
          )}
          {other && (
            <Button size="xs" variant="outline" onClick={() => open(below ? other.id : source.id)}>
              {x('阅读关联文献', 'Open related paper')}
            </Button>
          )}
          {!other && (
            <Button size="xs" variant="ghost" onClick={() => props.lookup(r.doi ?? r.label)}>
              {x('准备在线检索', 'Prepare search')}
            </Button>
          )}
          {user && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() =>
                ledger.edit((s) => ({
                  ...s,
                  links: s.links.filter((t) => !(t.from === r.from && t.to === r.to && t.kind === r.kind)),
                }))
              }
            >
              {x('解除关联', 'Unlink')}
            </Button>
          )}
        </div>
      </article>
    )
  }
  return (
    <div className="ex-split">
      <aside className="ex-pane">
        <input
          className="control"
          type="search"
          aria-label={x('定位网络中的论文', 'Find a paper')}
          placeholder={x('题名、年份、作者、DOI', 'Title, year, author, DOI')}
          value={term}
          onChange={(e) => {
            filter(e.target.value)
            more(60)
          }}
        />
        <small>
          {x('识别到参考文献表', 'Reference section found')} · {network.listed.size} / {papers.length}
        </small>
        <div className="ex-scroll">
          {list.slice(0, size).map(({ p, n }) => (
            <Row className="ex-pick" key={p.id} aria-pressed={current.id === p.id} onClick={() => change(p.id)}>
              {p.title}
              <small>
                {p.year || '—'} · {n} {x('条关系', 'links')}
              </small>
            </Row>
          ))}
          {list.length > size && (
            <Button size="sm" onClick={() => more(size + 60)}>
              {x('更多论文', 'More papers')}
            </Button>
          )}
        </div>
        <Button variant="outline" size="sm" onClick={exportGraph}>
          {x('导出关系与出处', 'Export links and evidence')}
        </Button>
      </aside>
      <div className="ex-pane">
        <div className="study-actions">
          <Button variant={mode === 'focus' ? 'primary' : 'outline'} size="sm" onClick={() => show('focus')}>
            {x('当前关系', 'Connections')} · {edges.length}
          </Button>
          <Button variant={mode === 'missing' ? 'primary' : 'outline'} size="sm" onClick={() => show('missing')}>
            {x('共同引用待补', 'Shared gaps')} · {missing.length}
          </Button>
          <Button variant={mode === 'check' ? 'primary' : 'outline'} size="sm" onClick={() => show('check')}>
            {x('待核线索', 'Unconfirmed')} · {network.unresolved.length}
          </Button>
        </div>
        <div className="ex-scroll">
          {mode === 'focus' ? (
            <>
              <div className="ex-meta">
                <Button variant="text" size="inline" className="ex-link" onClick={() => open(current.id)}>
                  {current.title}
                </Button>
                <Button size="sm" variant="outline" onClick={() => toggle(!dialog)}>
                  {x('关联补充材料或论文', 'Link supplement or paper')}
                </Button>
              </div>
              {dialog && (
                <div className="ex-linker">
                  <div className="ex-tools">
                    <select
                      className="control"
                      aria-label={x('关联类型', 'Link type')}
                      value={kind}
                      onChange={(e) => relate(e.target.value as HandLink['kind'])}
                    >
                      {(['supplement', 'same-study', 'related'] as const).map((k) => (
                        <option value={k} key={k}>
                          {relationName(k)}
                        </option>
                      ))}
                    </select>
                    <input
                      className="control"
                      type="search"
                      value={title}
                      placeholder={x('搜索已入库的附件或论文', 'Find an imported supplement or paper')}
                      onChange={(e) => {
                        search(e.target.value)
                        target('')
                      }}
                    />
                  </div>
                  <select
                    className="control"
                    aria-label={x('关联文献', 'Related paper')}
                    value={peer}
                    onChange={(e) => target(e.target.value)}
                  >
                    <option value="">{x('选择一篇文献或附件', 'Select a paper or supplement')}</option>
                    {possible.map((p) => (
                      <option value={p.id} key={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                  <div className="ex-tools">
                    <input
                      className="control"
                      maxLength={800}
                      placeholder={x('关系说明，可选', 'Optional note')}
                      value={note}
                      onChange={(e) => explain(e.target.value)}
                    />
                    <Button
                      size="sm"
                      disabled={!peer || exists || !index.has(peer) || peer === current.id}
                      onClick={() => {
                        ledger.edit((s) => ({ ...s, links: [...s.links, { from: current.id, to: peer, kind, note }] }))
                        target('')
                        explain('')
                        toggle(false)
                      }}
                    >
                      {exists ? x('已关联', 'Linked') : x('保存关系', 'Save link')}
                    </Button>
                  </div>
                </div>
              )}
              {edges.length > 0 && (
                <>
                  <div className="ex-meta">
                    <small>
                      {x('指向本文', 'Incoming')} · {incoming.length}
                    </small>
                    <small>{x('两侧各显示至多 3 条，更多见下方', 'Up to three per side. See all below.')}</small>
                    <small>
                      {x('本文指向', 'Outgoing')} · {outgoing.length}
                    </small>
                  </div>
                  {diagram(current, index, edges, change)}
                </>
              )}
              {!network.listed.has(current.id) && (
                <p className="ex-empty">
                  {x(
                    '此版本未识别到参考文献表，无法判断是否有引用。正文 DOI 可在待核线索查看。',
                    'Reference list not detected. Citations unknown. Check unconfirmed DOI mentions.',
                  )}
                </p>
              )}
              {network.truncated.has(current.id) && (
                <small>{x('参考文献表过长，仅处理前 1,500 条。', 'Partial list, up to 1,500 entries.')}</small>
              )}
              {!edges.length && network.listed.has(current.id) && (
                <p className="ex-empty">{x('尚未匹配可定位的关系。', 'No resolvable matches yet.')}</p>
              )}
              {edges.slice(0, size).map(render)}
            </>
          ) : mode === 'check' ? (
            <>
              <small>
                {x(
                  '正文出现 DOI 或书目存在多个版本时，保留线索供核对，不计作已确认的引用。',
                  'DOI mentions and ambiguous editions do not count as confirmed references.',
                )}
              </small>
              {network.unresolved.slice(0, size).map(render)}
            </>
          ) : (
            <>
              <small>
                {x(
                  '以下条目被当前范围内至少两篇论文列为参考文献，暂未匹配到范围内的题录。',
                  'Cited in at least two lists, without a matching paper in this scope.',
                )}
              </small>
              {missing.slice(0, size).map((rows) => (
                <details key={rows[0]!.label} className="ex-missing">
                  <summary>
                    {rows.length} {x('篇共同引用', 'citing papers')} · {rows[0]!.label}
                  </summary>
                  {rows.map(render)}
                </details>
              ))}
            </>
          )}
          {(mode === 'focus' ? edges : mode === 'check' ? network.unresolved : missing).length > size && (
            <Button size="sm" onClick={() => more(size + 60)}>
              {x('更多关系', 'More links')}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
