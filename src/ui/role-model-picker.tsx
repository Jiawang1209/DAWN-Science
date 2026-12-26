import {useState} from 'react'
import type {RoleModel, RoleModels} from '../protocol/planner.js'
import type {TranscriptItem} from '../protocol/index.js'
import {useCollaborationView, type RoleModelDraft} from './state/collaboration-view.js'
import {t, tf} from './i18n/index.js'
import {Button} from './primitives.js'

const roles = [
  ['orchestrator', 'Orchestrator'], ['planner', 'Planner'],
  ['worker', 'Worker'], ['reviewer', 'Reviewer'],
] as const
const identity = ({provider, model}:RoleModel) => JSON.stringify([provider, model])
const display = ({provider, model}:RoleModel) => model + ' · ' + provider

/** Keep only explicit overrides. Changing the session model must update every
 * inherited role without rewriting an explicit choice of the former model. */
export function useRoleModelDraft(owner:string|undefined, plan:Extract<TranscriptItem,{type:'plan'}>|undefined, choices:readonly RoleModel[]) {
  const {roleModelDraft, update} = useCollaborationView(owner)
  const [local, setLocal] = useState<RoleModelDraft>()
  const key = JSON.stringify([plan?.planId, plan?.version])
  const draft = owner ? roleModelDraft : local
  const fromPlan = plan?.planner?.mode === 'four-role'
  const {enabled, models} = draft?.key === key ? draft : {
    enabled: fromPlan, models: fromPlan ? plan.planner?.roleModels ?? {} : {},
  }
  const options = new Map(choices.map(choice => [identity(choice), choice]))
  const missing = roles.some(([key]) => models[key] && !options.has(identity(models[key])))
  function change(enabled:boolean, models:RoleModels) {
    const next = {key, enabled, models}
    if (owner) update({roleModelDraft: next})
    else setLocal(next)
  }
  return {enabled, models, options, missing, change}
}

export function RoleModelPicker({models, options, sessionModel, disabled, onChange}:{
  models:RoleModels
  options:ReadonlyMap<string,RoleModel>
  sessionModel:RoleModel|undefined
  disabled:boolean
  onChange:(models:RoleModels)=>void
}) {
  const count = roles.filter(([key]) => models[key]).length
  return <details className="role-model-picker">
    <summary><span>{t("角色模型")}</span><small aria-hidden="true">{count ? tf("已指定 {0}/4", count) : t("跟随当前会话")}</small></summary>
    <div className="role-model-fields">
      <div className="role-model-source">
        {sessionModel ? <span data-authored="1">{tf("当前会话 · {0}", display(sessionModel))}</span> : null}
        {count ? <Button size="sm" variant="ghost" disabled={disabled} onClick={()=>onChange({})}>{t("恢复默认")}</Button> : null}
      </div>
      {roles.map(([key, name]) => {
        const selected = models[key]
        const value = selected ? identity(selected) : ''
        const missing = !!selected && !options.has(value)
        return <label key={key}>
          <span>{name}</span>
          <select className="control" aria-label={tf("{0} 模型", name)} aria-invalid={missing}
            disabled={disabled || (!options.size && !selected)} value={value}
            onChange={event=>{
              const next = {...models}
              const choice = options.get(event.currentTarget.value)
              if (choice) next[key] = choice
              else delete next[key]
              onChange(next)
            }}>
            <option value="">{t("跟随当前会话")}</option>
            {missing ? <option disabled value={value}>{tf("不可用 · {0}", display(selected))}</option> : null}
            {Array.from(options, ([id, model]) => <option key={id} value={id}>{display(model)}</option>)}
          </select>
        </label>
      })}
      {!options.size ? <p className="hint">{t("暂无可单独选择的模型。可在设置中添加模型服务。")}</p> : null}
      <p className="hint">{t("所有分支共用这里的设置。Worker 负责核查、分析和返工，Reviewer 负责初审和复审。")}</p>
      {models.orchestrator ? <p className="hint" role="status">{t("指定 Orchestrator 后，规划前会增加一次只读模型调用，梳理任务和检查点。派单、停止和汇总仍由 DAWN 控制。")}</p> : null}
    </div>
  </details>
}
