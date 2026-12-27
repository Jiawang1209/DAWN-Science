import { useState } from 'react'
import { Button } from '../primitives.js'
import { Modal } from './common.js'
import { claimReady, effectiveJudgment, textVersion, type Ledger, type Source } from './synthesis-model.js'
import { label as l, type SynthesisPageProps } from './synthesis-store.js'

export const emptyPlan = { requirements: '', framework: '', checks: '', accepted: '', reviewed: '' }
export function checkWriting(ledger: Ledger, sources: Map<string, Source>) {
  const plan = ledger.plan ?? emptyPlan
  const outline = ledger.sections.map((s) => [s.id, s.name])
  const planVersion = textVersion(JSON.stringify([ledger.question, plan.requirements, plan.framework, outline]))
  const claims = ledger.sections.flatMap((s) => s.claims).filter((c) => c.text.trim())
  const pending = claims.filter((c) => !claimReady(c, sources))
  const mixed = claims.filter(
    (c) =>
      claimReady(c, sources) &&
      c.links.some((link) => effectiveJudgment(c, link, sources.get(link.key)) !== 'supports'),
  )
  const unlinked = claims.filter((c) => !c.links.length)
  const refs = claims.flatMap((c) =>
    c.links.map((link) => {
      const src = sources.get(link.key)
      if (!src) return null
      const { paper } = src
      return [
        src.key,
        src.cell.revision,
        src.state,
        src.row.unit,
        paper.title,
        paper.authors,
        paper.year,
        paper.journal,
        paper.doi,
      ]
    }),
  )
  const version = textVersion(
    JSON.stringify([planVersion, ledger.citationStyle ?? 'numeric', ledger.sections, refs, plan.checks]),
  )
  return {
    plan,
    planVersion,
    version,
    claims,
    pending,
    mixed,
    unlinked,
    accepted: plan.accepted === planVersion,
    reviewed: plan.reviewed === version,
  }
}
export function WritingPlan({ ledger, sources, edit }: SynthesisPageProps) {
  const [open, show] = useState(false)
  const trigger = (
    <Button variant="outline" size="sm" onClick={() => show(true)}>
      {l('写作计划与核查', 'Plan & checks')}
    </Button>
  )
  if (!open && !ledger.plan?.accepted && !ledger.plan?.reviewed) return trigger
  const { plan, planVersion, version, accepted, reviewed, claims, pending, mixed, unlinked } = checkWriting(
    ledger,
    sources,
  )
  function change(patch: Partial<typeof plan>) {
    edit((s) => ({ ...s, plan: { ...(s.plan ?? emptyPlan), ...patch } }))
  }
  return (
    <>
      {trigger}
      {(plan.reviewed || plan.accepted) && (
        <small>
          {reviewed
            ? l('已记录核查', 'Checks recorded')
            : plan.reviewed
              ? l('改动后需复核', 'Review changes')
              : accepted
                ? l('大纲已确认', 'Plan agreed')
                : l('计划有变动', 'Plan changed')}
        </small>
      )}
      {open && (
        <Modal title={l('写作计划与核查', 'Plan & checks')} close={() => show(false)}>
          <div className="syn-column">
            <label>
              {l('写作需求', 'Writing brief')}
              <textarea
                className="control"
                rows={3}
                value={plan.requirements}
                onChange={(e) => change({ requirements: e.target.value })}
                maxLength={4000}
                placeholder={l(
                  '目标读者、研究范围、比较尺度、字数或投稿要求',
                  'Audience, scope, comparisons, length and submission requirements',
                )}
              />
            </label>
            <label>
              {l('既有综述与研究框架', 'Prior reviews and working framework')}
              <textarea
                className="control"
                rows={3}
                value={plan.framework}
                onChange={(e) => change({ framework: e.target.value })}
                maxLength={6000}
                placeholder={l(
                  '记录前人如何组织证据、争议和拟补足的问题。框架可留空。',
                  'Prior approaches, disagreements and questions to resolve. Optional.',
                )}
              />
            </label>
            <div className="syn-summary">
              <strong>{l('当前大纲', 'Current outline')}</strong>
              {ledger.sections.map((s, i) => (
                <p key={s.id}>
                  {i + 1}. {s.name} · {s.claims.filter((c) => c.text.trim()).length} {l('条论断', 'claims')}
                </p>
              ))}
            </div>
            <div className="syn-row">
              <Button
                variant="outline"
                size="sm"
                disabled={!plan.requirements.trim() || accepted}
                onClick={() => change({ accepted: planVersion })}
              >
                {accepted ? l('已确认计划', 'Plan agreed') : l('确认需求与大纲', 'Confirm plan')}
              </Button>
              {plan.accepted && !accepted && (
                <small>
                  {l('研究问题、写作需求、框架或大纲已改变。', 'The question, brief, framework or outline changed.')}
                </small>
              )}
            </div>
            <strong>{l('交付前核查', 'Pre-delivery review')}</strong>
            <p>
              {l('已核对', 'Checked')} {claims.length - pending.length} / {claims.length} · {l('无依据', 'Unlinked')}{' '}
              {unlinked.length} · {l('含分歧或支持不足', 'Mixed or insufficient support')} {mixed.length}
            </p>
            {[...pending, ...mixed].map((c) => (
              <Button
                size="xs"
                variant="text"
                key={c.id}
                onClick={() => {
                  const activeSection = ledger.sections.find((s) => s.claims.includes(c))!.id
                  edit((s) => ({ ...s, activeSection, activeClaim: c.id }))
                  show(false)
                }}
              >
                {pending.includes(c) ? l('待核', 'Pending') : l('保留意见', 'Qualifications')} · {c.text.slice(0, 38)}
              </Button>
            ))}
            <label>
              {l('核查记录', 'Check notes')}
              <textarea
                className="control"
                rows={3}
                maxLength={5000}
                value={plan.checks}
                onChange={(e) => change({ checks: e.target.value })}
                placeholder={l(
                  '确认共享对照、研究独立性、引文与分歧处理，记录还需说明的限制。',
                  'Review shared arms, independence, references and disagreements. Note limitations.',
                )}
              />
            </label>
            <small>
              {l(
                '计划与核查只保存在本机，不限制继续写作或导出。改动正文、引文、依据或分组后需复核。',
                'Stored locally. Writing and export remain available. Recheck after editing text, citations, evidence or study groups.',
              )}
            </small>
            {plan.reviewed && !reviewed && (
              <div role="status">{l('原核查记录对应旧版本。', 'Checks refer to a previous version.')}</div>
            )}
            <div className="syn-row">
              <Button size="sm" variant="outline" onClick={() => show(false)}>
                {l('返回写作', 'Back to writing')}
              </Button>
              <Button
                size="sm"
                disabled={reviewed || !claims.length || pending.length > 0 || !plan.checks.trim()}
                onClick={() => change({ reviewed: version })}
              >
                {reviewed ? l('当前版本已核查', 'Checks current') : l('记录本次核查', 'Record checks')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
