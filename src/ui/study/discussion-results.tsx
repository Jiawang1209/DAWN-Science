import { createContext, useContext, useMemo, useState } from 'react'
import { Button } from '../primitives.js'
import { 研究文稿图标 } from '../icons.js'
import { goLabel, x } from './common.js'
import { citationQuote } from './citation-sources.js'
import { pickSources, type Material } from './model.js'
import type { Discussion } from './storage.js'

type Turn = Discussion['turns'][number]
export type Destination = 'note' | 'extract' | 'review' | 'explore' | 'pin' | 'quote' | 'method' | 'figure'
export interface AnswerDraft {
  question: string
  answer: string
  cited: Material[]
  source?: Material
}

export const AnswerRoute = createContext<((to: Destination, draft: AnswerDraft) => void) | null>(null)
export const AnswerPreview = createContext<{ draft: AnswerDraft; close: () => void } | null>(null)

export function AnswerActions({ turn, multiple }: { turn: Turn; multiple: boolean }) {
  const route = useContext(AnswerRoute)
  const [expanded, toggle] = useState(false)
  const [label, choose] = useState('')
  // The model may invent labels. Only pass references resolved against this turn's materials.
  const cited = useMemo(() => pickSources(turn.answer, turn.sources), [turn])
  const source = cited.find(item => item.label === label) ?? cited[0]
  if (!route) return null
  const routeTo = (to: Destination) => {
    route(to, { question: turn.question, answer: turn.answer, cited, ...(source && { source }) })
    toggle(false)
  }
  return (
    <>
      <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
        <研究文稿图标 />
        {x('整理回答', 'Use answer')}
      </Button>
      {expanded && (
        <div className="study-use-answer">
          <div className="study-actions">
            <Button variant="outline" size="sm" onClick={() => routeTo('review')}>{x('加入综述', 'Add to review')}</Button>
            <Button variant="outline" size="sm" onClick={() => routeTo('explore')}>{x('转为研究问题', 'Create question')}</Button>
          </div>
          {source ? (
            <>
              <label>
                {x('选择原文依据', 'Source passage')}
                <select className="control" value={source.label} onChange={e => choose(e.target.value)}>
                  {cited.map(s => (
                    <option key={s.label} value={s.label}>[{s.label}] {s.title} · {goLabel(s.page)}</option>
                  ))}
                </select>
              </label>
              <blockquote>{source.text}</blockquote>
              <div className="study-actions">
                {multiple && (
                  <Button variant="outline" size="sm" onClick={() => routeTo('note')}>{x('存为 AI 笔记', 'Save AI note')}</Button>
                )}
                <Button variant="outline" size="sm" disabled={!citationQuote(source)} onClick={() => routeTo('extract')}>
                  {x('放入对照表', 'Add to table')}
                </Button>
                <Button variant="outline" size="sm" onClick={() => routeTo('method')}>{x('用我的数据分析', 'Use my data')}</Button>
                <Button variant="outline" size="sm" onClick={() => routeTo('figure')}>{x('用我的数据绘图', 'Plot my data')}</Button>
                <Button variant="outline" size="sm" onClick={() => routeTo('quote')}>{x('引用到分析会话', 'Quote in analysis')}</Button>
                <Button variant="outline" size="sm" onClick={() => routeTo('pin')}>{x('作为 IDE 参考', 'Pin beside IDE')}</Button>
              </div>
            </>
          ) : (
            <small>{x('回答没有可定位的引用，可先整理为待核草稿。', 'No matching citations. Save as an unverified draft.')}</small>
          )}
        </div>
      )}
    </>
  )
}

export function useAnswerPreview() {
  return useContext(AnswerPreview)
}

export function PreviewActions({ accept, disabled, label, hint }: {
  accept: (draft: AnswerDraft) => void
  disabled?: boolean
  label: string
  hint: string
}) {
  const preview = useAnswerPreview()
  if (!preview) return null
  const { draft, close } = preview
  return (
    <section className="study-answer-preview" aria-label={x('来自文献问答', 'From discussion')}>
      <div className="study-row">
        <strong>{x('来自文献问答', 'From discussion')}</strong>
        <div className="study-actions">
          <Button size="sm" variant="ghost" onClick={close}>{x('取消', 'Cancel')}</Button>
          <Button size="sm" variant="primary" disabled={disabled} onClick={() => { accept(draft); close() }}>
            {label}
          </Button>
        </div>
      </div>
      <small>{hint}</small>
    </section>
  )
}
