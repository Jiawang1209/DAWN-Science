import { useEffect, useState } from 'react'
import { Button } from '../primitives.js'
import { goLabel, message } from './common.js'
import { label, type SynthesisPageProps } from './synthesis-store.js'
import type { Claim } from './synthesis-model.js'
import { findSentences, linkSentence, type CandidateSentence } from './review-search.js'

export function ClaimSearch({ claim, props }: { claim: Claim; props: SynthesisPageProps }) {
  const [draft, change] = useState(claim.text)
  const [query, search] = useState<string>()
  const [results, show] = useState<CandidateSentence[]>()
  const [error, fail] = useState('')
  const { papers, onOpen, active, english, edit } = props
  useEffect(() => {
    if (query === undefined) return
    const job = new AbortController()
    fail('')
    show(undefined)
    void findSentences(papers, query, job.signal, active)
      .then(found => { if (!job.signal.aborted) show(found) })
      .catch(err => { if (!job.signal.aborted) fail(message(err)) })
    return () => job.abort()
  }, [query, papers, active])
  if (query === undefined) return (
    <Button variant="outline" size="sm" disabled={!claim.text.trim()}
      onClick={() => { change(claim.text); search(claim.text) }}>
      {label('为这句话找原文', 'Find sources for this claim')}
    </Button>
  )
  return (
    <div className="syn-column syn-find">
      <form className="syn-row" onSubmit={e => { e.preventDefault(); if (draft.trim()) search(draft.trim()) }}>
        <input className="control syn-expand" aria-label={label('原文检索词', 'Passage search terms')}
          value={draft} onChange={e => change(e.target.value)} />
        <Button size="sm" type="submit" variant="outline" disabled={!draft.trim()}>{label('检索', 'Search')}</Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => search(undefined)}>{label('收起', 'Close')}</Button>
      </form>
      <small>{label('仅在当前范围本机检索。原句匹配后仍需判断是否支持论断。',
        'Local search in the current scope. Assess support separately.')}</small>
      {error ? <p role="alert">{error}</p> : !results ? <small role="status">{label('查找原句…', 'Searching…')}</small> :
        !results.length && <p>{label('没有匹配的原句，可改用论文中的关键词。', 'No matches. Try terms from the paper.')}</p>}
      <div className="syn-find-list">
        {results?.map((hit, i) => {
          const { paper, page, quote } = hit
          const linked = claim.links.some(l => {
            const source = props.sources.get(l.key)
            return source?.paper.id === paper.id && source.cell.data.page === page &&
              source.cell.data.quote === quote && source.state === 'verified'
          })
          return <article key={i}>
            <strong>{paper.title} · {goLabel(page)}</strong>
            <blockquote>{quote}</blockquote>
            <div className="syn-row">
              <Button variant="text" size="xs" onClick={() => onOpen(paper.id, page, quote, 'passage-' + claim.id + '-' + i)}>
                {label('查看原文', 'View source')}
              </Button>
              <Button variant="outline" size="xs" disabled={linked || !claim.text.trim() || !papers.includes(paper)}
                onClick={() => { edit(s => linkSentence(s, claim.id, hit, english)); search(undefined) }}>
                {linked ? label('已关联', 'Linked') : label('确认原句并关联', 'Confirm passage and link')}
              </Button>
            </div>
          </article>
        })}
      </div>
    </div>
  )
}
