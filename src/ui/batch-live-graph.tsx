import { useId, useRef, useState, type CSSProperties } from 'react'
import type { TeamSnapshot } from '../protocol/events.js'
import type { RunOverview } from '../protocol/run-overview.js'
import { t, tf } from './i18n/index.js'
import { Button } from './primitives.js'
import { workersFor } from './session-discussion-model.js'
import { layoutDependencies } from './team-dependency-layout.js'

type Props = {team: TeamSnapshot; snapshot: RunOverview}
type Task = TeamSnapshot['tasks'][number]
type Batch = NonNullable<TeamSnapshot['scienceBatch']>

function passed(task: Task | undefined) {
  const data = task?.receipt?.result?.data
  return task?.contract?.resultType === 'review' && task.status === 'completed' &&
    task.receipt?.state === 'accepted' && data?.kind === 'review' && data.verdict === 'pass'
}

// The host waits for the entire batch. This condition is distinct from the
// scheduler's declared task dependencies and must never be written back.
function summaryInputs(batch: Batch, tasks: Map<string, Task>) {
  const host = batch.aggregateTaskId && tasks.get(batch.aggregateTaskId)
  if (!host || host.assignee !== 'aggregate' || host.contract?.resultType ||
      batch.completed !== batch.total || batch.items.length !== batch.total) return []
  const ids = new Set<string>()
  for (const item of batch.items) {
    if (item.status !== 'completed' || !item.currentTaskId || !passed(tasks.get(item.currentTaskId))) return []
    ids.add(item.currentTaskId)
  }
  return ids.size === batch.total ? [...ids] : []
}

function taskStatus(task: Task, active: boolean) {
  if (task.status === 'cancelled') return t("已取消")
  if (task.receipt?.state === 'blocked') return t("受阻")
  if (task.status === 'failed' || task.receipt?.state === 'invalid') return t("执行失败")
  if (task.status === 'pending') return t("等待执行")
  if (task.status !== 'completed') return active ? t("执行中") : t("记录进行中")
  if (task.contract?.resultType === 'review') return passed(task) ? t("审阅通过") : t("待核对")
  return t("已完成")
}

const glyphs = {
  'data-summary': 'M4 4h16v16H4z M4 9h16 M10 9v11 M4 14h16',
  'model-metrics': 'M3 3v17h18 M7 15l4-6 4 3 6-8',
  review: 'M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5z M8 11.5l3 3 5-6',
  aggregate: 'M3 6l9-4 9 4-9 4-9-4z M3 12l9 4 9-4 M3 18l9 4 9-4',
  task: 'M4 5h16v14H4z M8 10h8 M8 14h5',
}

export function BatchLiveGraph({team, snapshot}: Props) {
  const current = snapshot.team
  if (!current || current.id !== team.id || current.captainSessionId !== snapshot.ownerSessionId ||
      team.captainSessionId !== snapshot.ownerSessionId || current.scienceBatch?.concurrency !== 2 ||
      !current.scienceBatch.taskIds?.length) return null
  return <BatchMap key={JSON.stringify([snapshot.ownerSessionId, current.id])} team={current}
    batch={current.scienceBatch} live={snapshot.source === 'live' && !current.finishedAt}/>
}

function BatchMap({team, batch, live}: {team:TeamSnapshot; batch:Batch; live:boolean}) {
  const root = useRef<HTMLElement>(null)
  const [selection, select] = useState<string>()
  const arrow = useId()
  const allowed = new Set(batch.taskIds)
  const tasks = team.tasks.filter(task => allowed.has(task.id))
  if (!tasks.length) return null
  const byId = new Map(tasks.map(task => [task.id, task]))
  const inputs = summaryInputs(batch, byId)
  const ordered = [...allowed].flatMap(id => byId.get(id) ?? [])
  const {positions, edges, columns, lanes} = layoutDependencies(ordered.map(task =>
    task.id === batch.aggregateTaskId ? {...task, dependencies:[...task.dependencies, ...inputs]} : task))
  const labels = new Map<string, string>()
  for (const item of batch.items) {
    if (!item.currentTaskId) continue
    const chain = new Set([item.currentTaskId])
    for (const id of chain) {
      labels.set(id, item.label)
      for (const parent of byId.get(id)?.dependencies ?? []) chain.add(parent)
    }
  }
  const workers = workersFor({...team, tasks})
  const reviewers = [...new Set(tasks.flatMap(task => task.assignee && task.contract?.resultType === 'review' ? [task.assignee] : []))]
  const activeIds = new Set(batch.items.filter(item => item.status === 'running').map(item => item.currentTaskId))
  const cards = ordered.map(task => {
    const active = live && (task.status === 'claimed' || task.status === 'in_progress') &&
      (batch.status === 'running' && activeIds.has(task.id) || batch.status === 'aggregating' && task.id === batch.aggregateTaskId)
    const kind = task.contract?.resultType ?? (task.assignee === 'aggregate' ? 'aggregate' : 'task')
    const stage = {'data-summary':t("数据核查"), 'model-metrics':t("统计分析"), review:t("独立审阅"),
      aggregate:t("宿主汇总"), task:t("执行记录")}[kind]
    const member = task.assignee
    const title = kind === 'aggregate' ? stage : !member ? t("待核对") :
      kind === 'review' ? 'Reviewer ' + String(reviewers.indexOf(member) + 1).padStart(2, '0') :
      workers.find(worker => worker.member === member)?.title ?? member
    return {task, kind, stage, title, active, status:taskStatus(task, active)} as const
  })
  const latest = [...cards].sort((a,b) => b.task.updatedAt - a.task.updatedAt)
  const selected = selection && byId.has(selection) ? selection : latest.find(card => card.active)?.task.id ?? latest[0]?.task.id
  function locate(id: string, target: 'node' | 'entry') {
    select(id)
    const buttons = root.current?.querySelectorAll<HTMLButtonElement>('[data-node-id], [data-entry-id]')
    Array.from(buttons ?? []).find(node => node.dataset[target + 'Id'] === id)
      ?.scrollIntoView?.({block:'nearest', inline:'nearest'})
  }
  const size = {'--batch-cols':columns, '--batch-lanes':lanes} as CSSProperties
  return <section ref={root} className="team-live-graph" aria-label={t("并行科研任务")}>
    <div data-batch-header="">
      <strong>{t("并行科研任务")}</strong>
      <span>{tf("已完成 {0} / {1}",batch.completed,batch.total)}</span>
      {!live && !team.finishedAt && <span>{t("历史记录，当前状态未核验")}</span>}
      <span data-batch-key="dependency">{t("任务依赖")}</span>
      {inputs.length > 0 && <span data-batch-key="aggregate">{t("汇总条件")}</span>}
    </div>
    <div data-batch-viewport="">
      <div data-batch-plane="" style={size}>
        <svg aria-hidden="true" viewBox={`0 0 ${columns*200} ${lanes*160}`} preserveAspectRatio="none">
          <defs><marker id={arrow} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0L8 4L0 8Z" fill="currentColor"/>
          </marker></defs>
          {edges.map(({from,to}) => {
            const start = positions.get(from)!, end = positions.get(to)!
            const x = start.column * 200 + 180, y = start.lane * 160 + 80
            const x2 = end.column * 200 + 20, y2 = end.lane * 160 + 80
            const mid = (x + x2) / 2
            const gate = to === batch.aggregateTaskId && inputs.includes(from) && !byId.get(to)?.dependencies.includes(from)
            return <path key={JSON.stringify([from,to])} data-edge={gate ? 'aggregate' : 'dependency'} data-from={from} data-to={to}
              d={`M${x},${y} C${mid},${y} ${mid},${y2} ${x2},${y2}`} markerEnd={`url(#${arrow})`} vectorEffect="non-scaling-stroke"/>
          })}
        </svg>
        {cards.map(({task,kind,title,stage,status,active}) => {
          const {column,lane} = positions.get(task.id)!
          return <Button key={task.id} variant="ghost" size="inline" data-node-id={task.id} data-member={task.assignee}
            data-kind={kind} data-active={active} data-status={task.status} aria-pressed={selected === task.id}
            style={{left:(column+.5)*100/columns+'%',top:(lane+.5)*100/lanes+'%'}} onClick={() => locate(task.id, 'entry')}>
            <strong><svg aria-hidden="true" viewBox="0 0 24 24"><path d={glyphs[kind]}/></svg>{title}</strong>
            <span>{labels.get(task.id) ?? task.subject}</span>
            <small>{kind !== 'aggregate' && <span>{stage}</span>}<span data-batch-status="">{status}</span></small>
          </Button>
        })}
      </div>
    </div>
    <div data-batch-list="">
      <strong>{t("成员提交与执行状态")}</strong>
      {latest.map(({task,kind,title,status}) =>
        <Button key={task.id} variant="ghost" size="inline" data-entry-id={task.id} data-kind={kind}
          aria-pressed={selected === task.id} onClick={() => locate(task.id, 'node')}>
          <strong>{title}<small>{status}</small></strong>
          <span>{task.subject}</span>
          <span>{task.receipt?.result?.summary || task.receipt?.summary || task.output || t("尚无提交记录")}</span>
        </Button>)}
    </div>
  </section>
}
