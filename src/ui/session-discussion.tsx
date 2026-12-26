import {useLayoutEffect, useRef} from 'react'
import type {TeamSnapshot} from '../protocol/events.js'
import type {RunOverview} from '../protocol/run-overview.js'
import type {WorkbenchClient} from './client.js'
import {collaborationTaskKey} from './collaboration-model.js'
import {selectCollaborationOutcome,type OutcomeAction,type OutcomeView} from './collaboration-outcome.js'
import {discussionRoleLabel,projectRoleDiscussion,useRoleDiscussion} from './session-discussion-model.js'
import {useRunOverview} from './use-run-overview.js'
import {useCollaborationView} from './state/collaboration-view.js'
import {Button} from './primitives.js'
import {t,tf} from './i18n/index.js'

/** A shortcut only. The complete log lives in the existing team dock. */
export function SessionDiscussionLink({client,owner,teamId,onTeam}:{
  client:WorkbenchClient; owner:string; teamId:string; onTeam:()=>void
}) {
  const {snapshot} = useRunOverview(client,owner)
  const {update} = useCollaborationView(owner)
  const team = snapshot?.team
  const outcome = snapshot && team?.captainSessionId === owner && team.id === teamId
    ? selectCollaborationOutcome(snapshot) : undefined
  const latest = snapshot && team && outcome ? projectRoleDiscussion(snapshot,team,outcome).headline : undefined
  return <Button className="session-discussion-link" variant="ghost" size="sm" onClick={()=>{
    update({expanded:false,reopenInspection:false,discussionRequest:teamId})
    onTeam()
  }}>
    <strong>{t("智能体讨论")}</strong>
    <span aria-live="polite" data-authored="1">{!outcome ? t("查看协作记录")
      : outcome.state === 'history' ? t("历史记录，当前状态未核验")
      : outcome.state === 'unverified' ? t("当前成果尚未核验")
      : outcome.state === 'stopping' ? t("等待执行结束")
      : outcome.state === 'cancelled' ? t("协作已取消")
      : outcome.state === 'failed' ? t("执行未完成")
      : outcome.state === 'blocked' ? (latest ? tf("待核对 · {0}",latest) : t("协作需要核对"))
      : latest ?? t("查看协作记录")}</span>
    <span aria-hidden="true">›</span>
  </Button>
}

export function SessionDiscussion({snapshot,team,outcome,onInspect}:{
  snapshot:RunOverview;team:TeamSnapshot;outcome:OutcomeView
  onInspect:(key:string,action:OutcomeAction,trigger:HTMLButtonElement)=>void
}){
  const owner = team.captainSessionId, teamId = team.id
  const {discussionRequest,update} = useCollaborationView(owner)
  const log = useRef<HTMLDivElement>(null), follow = useRef(true), details = useRef<HTMLDetailsElement>(null)
  const {rows,shared,headline} = useRoleDiscussion(snapshot,team,outcome)
  useLayoutEffect(() => {
    if (!details.current || discussionRequest !== teamId) return
    details.current.open = true
    follow.current = true
    details.current.querySelector('summary')?.focus({preventScroll:true})
    details.current.scrollIntoView?.({block:'nearest'})
    update({discussionRequest:undefined})
  },[discussionRequest,teamId,update])
  useLayoutEffect(() => {
    if (log.current && follow.current) log.current.scrollTop = log.current.scrollHeight
  },[rows.length,headline,discussionRequest])
  if (!rows.length) return null
  return <details className="session-discussion" ref={details} open onToggle={event => {
    if (event.currentTarget.open && log.current) {follow.current = true; log.current.scrollTop = log.current.scrollHeight}
  }}>
    <summary><strong>{t("智能体讨论")}</strong><span>{tf("{0} 条交接记录",rows.length)}</span></summary>
    <div className="session-discussion-context">
      {shared ? <span data-authored="1">{tf("同一模型分角色 · {0}",shared)}</span> : null}
      <span>{t("按实际派单和成员提交整理")}</span>
    </div>
    <div className="session-discussion-log" role="log" aria-label={t("协作交接记录")} ref={log} onScroll={event=>{
      const el = event.currentTarget
      follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 16
    }}>
      <div className="session-discussion-entries">
        {rows.map(row => {
          const task = row.task
          const versions = row.reviewNumber ? task?.receipt?.versions?.inputs : undefined
          return <div key={row.kind+':'+(task?.id ?? '')} data-handoff={row.kind} data-active={row.active}>
            <header>
              <strong>{discussionRoleLabel(row.source,row)} → {discussionRoleLabel(row.target,row)}</strong>
              <span>{row.title}</span>
            </header>
            {!shared && row.model ? <small data-authored="1">{row.model}</small> : null}
            <p data-authored="1">{row.body}</p>
            {versions?.length ? <details className="session-discussion-versions">
              <summary>{tf("审阅版本（{0}）",versions.length)} <span data-authored="1">{versions[0]!.path} · SHA256 {versions[0]!.sha256.slice(0,12)}…</span></summary>
              {versions.map(file=><code key={file.path} data-authored="1">{file.path} · {file.bytes} B · SHA256 {file.sha256}</code>)}
            </details> : null}
            <div className="session-discussion-meta">
              <small>{row.origin === 'member' ? t("成员提交") : row.kind === 'deliver' ? t("系统验收") : t("系统派单")}</small>
              {row.at !== undefined ? <time>{new Date(row.at).toLocaleTimeString()}</time> : null}
              {task ? <Button variant="ghost" size="xs" aria-label={row.reviewNumber?tf("查看第 {0} 条审阅证据",row.reviewNumber):t("查看证据")}
                onClick={event => onInspect(collaborationTaskKey(teamId,task.id),row.origin==='system'?'inspect-feedback':'inspect-artifacts',event.currentTarget)}>
                {t("查看证据")}
              </Button> : null}
            </div>
          </div>
        })}
      </div>
    </div>
  </details>
}
