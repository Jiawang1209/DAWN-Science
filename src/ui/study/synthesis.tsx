import { useMemo } from 'react'
import { useStore } from '@nanostores/react'
import { $lang } from '../i18n/index.js'
import { visibleSources } from './synthesis-model.js'
import { label, useLedger } from './synthesis-store.js'
import { ExtractPage } from './synthesis-extract.js'
import { ReviewPage } from './synthesis-review.js'
import type { StudySynthesisProps } from './types.js'
import './synthesis.css'

export function StudySynthesis(props: StudySynthesisProps) {
  return <TopicSynthesis key={props.topic} {...props} />
}
function TopicSynthesis(props: StudySynthesisProps) {
  const english = useStore($lang) === 'en'
  const { ledger, edit, problem, saving } = useLedger(props.topic)
  const { papers, mode } = props
  const sources = useMemo(
    () => (ledger ? visibleSources(ledger, papers) : new Map()),
    [ledger?.cells, ledger?.rows, ledger?.units, ledger?.fields, ledger?.hidden, papers],
  )
  if (!ledger) return <div className="syn-muted">{label('载入专题…', 'Loading topic…')}</div>
  const Page = mode === 'extract' ? ExtractPage : ReviewPage
  const scope = JSON.stringify(papers.map((p) => p.id))
  return (
    <section className="syn-workspace" data-testid={'study-' + mode}>
      <div className="syn-title">
        <strong>{label('研究问题', 'Research question')}</strong>
        <input
          className="control"
          placeholder={label(
            '例如不同研究怎样定义放牧强度？',
            'Research question, e.g. how is grazing intensity defined?',
          )}
          aria-label={label('研究问题', 'Research question')}
          maxLength={2000}
          value={ledger.question}
          onChange={(e) => {
            const question = e.currentTarget.value
            edit((s) => ({ ...s, question }))
          }}
        />
        {!problem && (
          <small className="syn-muted">
            {saving ? label('保存中…', 'Saving…') : label('本机保存', 'On this device')}
          </small>
        )}
      </div>
      {problem && (
        <div role="alert" className="syn-danger">
          {problem}
        </div>
      )}
      <Page key={mode + scope} {...props} ledger={ledger} edit={edit} sources={sources} english={english} />
    </section>
  )
}
