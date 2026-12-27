import { useEffect, useMemo, useState } from 'react'
import { Button } from '../primitives.js'
import { cleanDoi } from '../../literature/bibliography-text.js'
import { visitPapers } from './storage.js'
import { goLabel, message, Modal, x } from './common.js'
import type { StudyPaper } from './types.js'

export function doiMentions(p: StudyPaper) {
  const found = new Map<string, { page: number; quote: string; context: string }>()
  for (const page of p.pages) {
    for (const match of page.text.matchAll(/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]{1,400}/gi)) {
      const quote = match[0].replace(/[.,;:]+$/, '').replace(/(^[^(]*)\)$/, '$1')
      const doi = cleanDoi(quote)
      if (!doi || found.has(doi) || doi === cleanDoi(p.doi)) continue
      const start = match.index!
      found.set(doi, {
        page: page.page,
        quote,
        context: page.text.slice(Math.max(0, start - 110), start + quote.length + 60),
      })
      if (found.size >= 400) return found
    }
  }
  return found
}
interface Props {
  active: () => boolean
  paper: StudyPaper
  papers: StudyPaper[]
  network: () => void
  close: () => void
  go: (id: string, page?: number, text?: string) => void
  query: (doi: string) => void
}
export function Citations({ paper, papers, go, close, query, network, active }: Props) {
  const [mode, choose] = useState<'out' | 'in' | 'missing'>('out')
  const [term, narrow] = useState('')
  const outgoing = useMemo(() => {
    const known = new Map<string, StudyPaper[]>()
    for (const p of papers) {
      const doi = cleanDoi(p.doi)
      if (doi) known.set(doi, [...(known.get(doi) ?? []), p])
    }
    return [...doiMentions(paper)].map(([doi, hit]) => ({
      doi,
      hit,
      from: paper,
      targets: known.get(doi) ?? [],
    }))
  }, [papers, paper])
  const [incoming, received] = useState<typeof outgoing>()
  const [error, fail] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const id = cleanDoi(paper.doi)
    const matches: typeof outgoing = []
    received(undefined)
    fail('')
    void visitPapers(id ? papers.filter((p) => p.id !== paper.id) : [], signal, active, (p, row) => {
      const hit = doiMentions(p).get(id)
      if (hit) matches.push({ doi: id, hit, from: row, targets: [row] })
      return true
    })
      .then(() => {
        if (!signal.aborted) received(matches)
      })
      .catch((e) => {
        if (!signal.aborted) fail(message(e))
      })
    return () => controller.abort()
  }, [papers, paper, active])
  const links = { out: outgoing, in: incoming ?? [], missing: outgoing.filter((item) => !item.targets.length) }
  return (
    <Modal title={x('库内引文线索', 'DOI connections')} close={close}>
      <strong>{paper.title}</strong>
      <p>
        {x(
          '按原文出现的 DOI 连接本机文献。可能包含脚注、数据集和勘误，请回原页确认。',
          'DOI mentions may include footnotes, datasets and errata. Check each source.',
        )}
      </p>
      <div className="study-actions">
        {(['out', 'in', 'missing'] as const).map((key) => (
          <Button key={key} size="sm" variant={mode === key ? 'primary' : 'outline'} onClick={() => choose(key)}>
            {key === 'out'
              ? x('本文提到', 'Mentioned here')
              : key === 'in'
                ? x('提到本文', 'Mentions this paper')
                : x('库内缺失', 'Missing')}{' '}
            · {key === 'in' && !incoming ? '…' : links[key].length}
          </Button>
        ))}
      </div>
      <Button variant="outline" size="sm" onClick={network}>
        {x('查看引文网络', 'View citation network')}
      </Button>
      <input
        className="control"
        type="search"
        placeholder={x('筛选 DOI 或上下文', 'Filter DOI or context')}
        value={term}
        onChange={(e) => narrow(e.target.value)}
      />
      {mode === 'in' && !paper.doi && <p>{x('先为这篇论文补充 DOI。', 'Add the DOI of this paper first.')}</p>}
      {error && <p role="alert">{error}</p>}
      {mode === 'in' && !incoming && !error && <p role="status">{x('正在查找库内引文…', 'Checking references…')}</p>}
      <div className="study-catalog">
        {links[mode]
          .filter((r) => r.hit.context.toLowerCase().includes(term.toLowerCase()))
          .map((item) => (
            <section key={item.from.id + item.doi}>
              <Button
                variant="ghost" size="sm"
                className="study-source"
                onClick={() => {
                  close()
                  go(item.from.id, item.hit.page, item.hit.quote)
                }}
              >
                {goLabel(item.hit.page)} · {item.doi}
              </Button>
              <p>{item.hit.context}</p>
              {item.targets.map((p) => (
                <Button
                  variant="ghost" size="sm"
                  key={p.id}
                  className="study-hit"
                  onClick={() => {
                    close()
                    go(p.id)
                  }}
                >
                  {p.year} {p.title}
                </Button>
              ))}
              {!item.targets.length && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    close()
                    query(item.doi)
                  }}
                >
                  {x('准备检索此 DOI', 'Look up this DOI')}
                </Button>
              )}
            </section>
          ))}
      </div>
    </Modal>
  )
}
