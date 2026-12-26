import {useState} from 'react'
import type {RoleModel, RoleModels} from '../protocol/planner.js'
import type {TranscriptItem} from '../protocol/index.js'
import {useCollaborationView, type RoleModelDraft} from './state/collaboration-view.js'
import {t, tf} from './i18n/index.js'
import {Button} from './primitives.js'
import {下拉图标, 分支图标, 回退图标, 审阅图标, 终端描边图标, 规划图标, 调度图标, 链接图标} from './icons.js'
import {ServiceMark} from './service-mark.js'

const roles = [
  ['orchestrator', 'Orchestrator', 调度图标, () => t("调度与交付")],
  ['planner', 'Planner', 规划图标, () => t("规划与拆解")],
  ['worker', 'Worker', 终端描边图标, () => t("执行与返工")],
  ['reviewer', 'Reviewer', 审阅图标, () => t("初审与复审")],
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
    <summary>
      <span>{t("角色模型")}</span>
      <small>{count ? tf("已指定 {0}/4", count) : t("跟随当前会话")}</small>
      <下拉图标/>
    </summary>
    <div className="role-model-fields">
      {sessionModel ? <div className="role-model-source">
        <ServiceMark provider={sessionModel.provider} label={sessionModel.model}/>
        <div data-authored="1">
          <small>{tf("当前会话 · {0}", sessionModel.provider)}</small>
          <strong>{sessionModel.model}</strong>
        </div>
      </div> : null}
      {roles.map(([key, name, Icon, duty]) => {
        const selected = models[key]
        const value = selected ? identity(selected) : ''
        const missing = !!selected && !options.has(value)
        const effective = selected ?? sessionModel
        return <label key={key} data-role={key}>
          <span className="role-model-symbol"><Icon/></span>
          <span className="role-model-name">{name}<small>{duty()}</small></span>
          <span className="role-model-choice" data-assigned={!!selected} title={effective && display(effective)}>
            <span className="role-model-value" aria-hidden="true">
              {selected ? <span data-authored="1">
                {missing ? tf("不可用 · {0}", selected.model) : selected.model}
                {selected.provider !== sessionModel?.provider ? <small>{selected.provider}</small> : null}
              </span> : <><链接图标/>{t("跟随会话")}</>}
              <下拉图标/>
            </span>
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
          </span>
        </label>
      })}
      <div className="role-model-footer">
        <span><分支图标/>{t("所有分支共用")}</span>
        {count ? <Button size="sm" variant="ghost" disabled={disabled} onClick={()=>onChange({})}><回退图标/>{t("恢复默认")}</Button> : null}
      </div>
      {!options.size ? <p className="hint">{t("暂无可单独选择的模型。可在设置中添加模型服务。")}</p> : null}
      {models.orchestrator ? <p className="hint" role="status">{t("指定 Orchestrator 后，规划前会增加一次只读模型调用，梳理任务和检查点。派单、停止和汇总仍由 DAWN 控制。")}</p> : null}
    </div>
  </details>
}
