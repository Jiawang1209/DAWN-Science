import {afterEach, expect, it, vi} from 'vitest'
import {act, cleanup, fireEvent, render, screen, within} from '@testing-library/react'
import {TeamSnapshotSchema, type TeamSnapshot} from '../../src/protocol/events.js'
import {stageContract, type PipelineStage} from '../../src/protocol/science-pipeline.js'
import {serializeTaskArrangement, type TaskArrangement} from '../../src/protocol/task-arrangement.js'
import {方案卡} from '../../src/ui/plan-card.js'
import {ApprovedPlanProgress} from '../../src/ui/approved-plan-progress.js'
import {collaborationTaskKey} from '../../src/ui/collaboration-model.js'
import {CollaborationOutcomePanel} from '../../src/ui/collaboration-outcome-panel.js'
import {selectCollaborationOutcome} from '../../src/ui/collaboration-outcome.js'
import {projectRoleDiscussion} from '../../src/ui/session-discussion-model.js'
import {SessionProgressDock} from '../../src/ui/session-progress-dock.js'
import type {WorkbenchClient} from '../../src/ui/client.js'
import {$团队, setItems} from '../../src/ui/state/transcript.js'
import {resetCollaborationViews} from '../../src/ui/state/collaboration-view.js'
import {setActiveSessionId} from '../../src/ui/state/view.js'

afterEach(() => { cleanup(); $团队.set(undefined); resetCollaborationViews() })

const definition = {inputs: ['input.csv'], outputs: ['mean.csv'], requireExecution: true}
const stages = ['check', 'analyze', 'review'] as const
const plan: TaskArrangement = {
  mode: 'science', dispatch: 'team-v1', maxRevisions: 1, independentReview: true, rationale: 'Separate analysis and review', questions: [],
  tasks: stages.map((stage, i) => {
    const contract = stageContract(definition,stage)
    return {id: stage, title: stage, role: stage, goal: stage, acceptance: stage, review: stage === 'review',
      inputs: contract.inputs, outputs: contract.outputs, dependencies: i ? [stages[i-1]!] : [], execution: {agent: stage, contract}}
  }),
}
const markdown = (maxRevisions: number) => ['自动修正上限：1', serializeTaskArrangement({...plan,maxRevisions}), '## Notes', '自动修正上限：1'].join('\n').replaceAll('\n','\r\n')
const item = {type: 'plan', id: 'plan:a', planId: 'a', status: 'proposed', version: 1, title: 'Mean', markdown: markdown(1)} as const

it('keeps the planner receipt separate from execution and edits only the declared policy before approval', async () => {
  const planner = {id:'planner-1',role:'planner' as const,provider:'local',model:'research',startedAt:1,submittedAt:2,
    priorPlanId:'prior',reads:[{tool:'get_plan_contracts',toolCallId:'read-1'}]}
  const answer = vi.fn().mockResolvedValue(undefined)
  render(<方案卡 item={{...item,planner}} 能答 onAnswer={answer}/>)
  expect(screen.getByText('Planner · 只读规划 · 1 次只读调用')).toBeTruthy()
  expect(screen.getByText('read-1')).toBeTruthy()
  expect(screen.getByText('prior')).toBeTruthy()
  expect(screen.getByText('Reviewer · 独立审阅')).toBeTruthy()
  expect(screen.getAllByText('Worker · 执行')).toHaveLength(2)
  fireEvent.change(screen.getByRole('combobox',{name:'自动返工上限'}), {target:{value:'0'}})
  expect(screen.getByText(/Orchestrator · 如需返工/)).toBeTruthy()
  expect(answer).not.toHaveBeenCalled()
  await act(async () => {fireEvent.click(screen.getByRole('button',{name:'照这个做'}))})
  expect(answer).toHaveBeenCalledWith('approve', markdown(0))
})

it('synchronizes the selector with the text editor, and never offers automatic revisions on undeclared plans', () => {
  const answer = vi.fn()
  const view = render(<方案卡 item={item} 能答 onAnswer={answer}/>)
  fireEvent.click(screen.getByText('改一改'))
  fireEvent.change(screen.getByRole('combobox'), {target:{value:'2'}})
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toContain('自动修正上限：2')
  fireEvent.change(screen.getByRole('textbox'), {target:{value:markdown(0)}})
  expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('0')
  fireEvent.click(screen.getByText('不改方案了'))
  expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('1')
  const legacy = {...plan}
  delete legacy.maxRevisions
  view.rerender(<方案卡 item={{...item,markdown:serializeTaskArrangement(legacy)}} 能答 onAnswer={answer}/>)
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(view.container.textContent).not.toContain('Planner')
  expect(view.container.textContent).not.toContain('复审')
})

it('blocks a self-reviewing edit and isolates draft changes from the next proposal', () => {
  const answer = vi.fn()
  const view = render(<方案卡 item={item} 能答 onAnswer={answer}/>)
  fireEvent.change(screen.getByRole('combobox'),{target:{value:'2'}})
  fireEvent.click(screen.getByText('改一改'))
  const editor = screen.getByRole('textbox') as HTMLTextAreaElement
  fireEvent.change(editor,{target:{value:editor.value.replace('- 执行者：review','- 执行者：analyze')}})
  expect(screen.getByRole('alert').textContent).toContain('分析与审阅必须选择不同执行者')
  expect(screen.getByText('照改过的做')).toHaveProperty('disabled',true)
  view.rerender(<方案卡 item={{...item,id:'plan:b',planId:'b'}} 能答 onAnswer={answer}/>)
  expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('1')
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(answer).not.toHaveBeenCalled()
})

it('requires the explicit four-role policy to survive manual edits even when automatic repair is disabled', () => {
  const planner = {id:'planner-1',role:'planner' as const,mode:'four-role' as const,...deepseek,startedAt:1,submittedAt:2,reads:[]}
  render(<方案卡 item={{...item,planner}} 能答 onAnswer={vi.fn()}/>)
  fireEvent.click(screen.getByText('改一改'))
  const undeclared = {...plan}
  delete undeclared.maxRevisions
  fireEvent.change(screen.getByRole('textbox'),{target:{value:serializeTaskArrangement(undeclared)}})
  expect(screen.getByText('照改过的做')).toHaveProperty('disabled',true)
  fireEvent.change(screen.getByRole('textbox'),{target:{value:markdown(0)}})
  expect(screen.getByText('照改过的做')).toHaveProperty('disabled',false)
})

const input = {path: 'input.csv', bytes: 15, sha256: 'a'.repeat(64)}
const output = (round:number) => ({path:'mean.csv',bytes:10,sha256:(round ? 'c' : 'b').repeat(64)})
function task(stage:PipelineStage,round = 0) {
  const review = stage === 'review', revised = round > 0
  const id = stage + (revised ? '_r1' : '')
  const data = review ? {
    kind:'review', reviewedPaths:['mean.csv'], verdict:revised?'pass':'revise',
    findings:revised?[]:['Missing values included'], ...(revised?{}:{revisionInstructions:'Exclude missing observations'}),
  } : stage === 'check' ? {kind:'data-summary',rows:5,columns:[],issues:[]} : {kind:'model-metrics',method:'mean',metrics:{mean:2},caveats:[]}
  return {id,subject:id,assignee:stage,createdAt:1,updatedAt:2,status:review&&!revised?'failed':'completed',
    attempt:1,attemptId:'try-'+id,contract:stageContract(definition,stage),
    dependencies:review?[revised?'analyze_r1':'analyze']:stage==='check'?[]:['check'],
    receipt:{version:1,state:review&&!revised?'blocked':'accepted',summary:id,deliverables:[],
      versions:{version:1,inputs:review?[output(round)]:[input],outputs:stage==='analyze'?[output(round)]:[]},
      result:{summary:id,blockers:[],deliverables:[],data,execution:{state:'completed',note:id},verification:{state:'reviewed',note:id}}}}
}
function revisionTeam() {
  const id = 'plan_' + 'a'.repeat(24)
  return TeamSnapshotSchema.parse({id,name:'Team',goal:'Mean',captainSessionId:'p',createdAt:1,taskSeq:5,messages:[],
    members:stages.map(name=>({name,agent:name,status:'idle',sessionDir:name,joinedAt:1,turns:0})),
    approvedPlan:{version:1,owner:'p',planId:'a',planVersion:1,teamId:id,markdownHash:'d'.repeat(64),externalInputs:[input],
      reviewCycle:{version:1,checkTaskId:'check',analyzeTaskId:'analyze',reviewTaskId:'review',maxRevisions:1},
      tasks:stages.map(stage=>({taskId:stage,memberName:stage,planTaskId:stage,review:stage==='review'}))},
    tasks:[task('check'),task('analyze'),task('review'),task('analyze',1),task('review',1)]})
}
function panel(team:TeamSnapshot,onInspect=vi.fn(),source:'live'|'disk'='live') {
  const snapshot = {ownerSessionId:'p',source,runs:[],team}
  return <CollaborationOutcomePanel snapshot={snapshot} outcome={selectCollaborationOutcome(snapshot)} onInspect={onInspect}/>
}

it('keeps prior feedback accessible during repair and independent re-review without counting stale receipts', () => {
  const team = revisionTeam(), inspect = vi.fn()
  team.tasks[3]!.status = 'in_progress'
  team.tasks[4]!.status = 'pending'
  const view = render(panel(team,inspect))
  expect(screen.getByText(/Worker · 按审阅意见返工/)).toBeTruthy()
  expect(screen.getByText(/返工 1\/1 次/)).toBeTruthy()
  expect(screen.queryByText(/建议通过/)).toBeNull()
  expect(screen.getByText(/Exclude missing observations/)).toBeTruthy()
  expect(screen.getByText(/Missing values included/)).toBeTruthy()
  expect(screen.getByText(/mean.csv · SHA256 bbbbbbbbbbbb/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'查看第 1 条审阅证据'}))
  expect(inspect).toHaveBeenCalledWith(collaborationTaskKey(team.id,'review'),'inspect-artifacts',expect.any(HTMLButtonElement))
  team.tasks[3]!.status = 'completed'
  view.rerender(panel(team,inspect))
  expect(screen.getByText(/Reviewer · 第 1 次复审/)).toBeTruthy()
  expect(screen.getByText('分析阶段已验收，等待独立审阅')).toBeTruthy()
  expect(screen.getByText('提交修正说明')).toBeTruthy()
  expect(view.container.querySelector('[data-handoff="repair"]')!.textContent).toContain('analyze_r1')
  expect(screen.queryByText('最终成果')).toBeNull()
  team.tasks[4]!.status = 'completed'
  view.rerender(panel(team,inspect))
  expect(screen.getByText('本轮成果已验收')).toBeTruthy()
  expect(screen.getByText('最终成果')).toBeTruthy()
  expect(view.container.querySelectorAll('.session-discussion-versions')).toHaveLength(2)
  expect(view.container.querySelector('[data-handoff="pass"]')!.textContent).toContain(output(1).sha256)
  view.rerender(panel(team,inspect,'disk'))
  expect(screen.getByText('历史记录，当前状态未核验')).toBeTruthy()
  expect(screen.queryByText('最终成果')).toBeNull()
})

it('stops at the approved limit and shows the last request for changes, without releasing the result', () => {
  const team = revisionTeam()
  team.tasks.splice(3)
  team.approvedPlan!.reviewCycle!.maxRevisions = 0
  render(<>{panel(team)}<ApprovedPlanProgress team={team} owner="p"/></>)
  expect(screen.getByText('协作需要核对')).toBeTruthy()
  expect(screen.getByText(/请先核对退回意见/)).toBeTruthy()
  expect(screen.getAllByText('要求返工')).toHaveLength(2)
  expect(screen.queryByText('最终成果')).toBeNull()
  expect(screen.queryByText('提交修正说明')).toBeNull()
})

it('shows only the current three stages in both progress views and opens the actual re-review task', () => {
  const team = revisionTeam(), select = vi.fn()
  $团队.set(team)
  const view = render(<><SessionProgressDock owner="p" onChange={vi.fn()} onTeam={vi.fn()}/>
    <ApprovedPlanProgress team={team} owner="p" onSelect={select}/></>)
  const dock = within(view.container.querySelector<HTMLElement>('.session-progress')!)
  expect(dock.getByText('3 已验收')).toBeTruthy()
  expect(dock.queryByText('review')).toBeNull()
  expect(dock.getByText('review_r1')).toBeTruthy()
  expect(view.container.textContent).not.toContain('执行失败')
  expect(screen.getByText('计划 3 项 · 已启动 3 项')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:/review_r1/}))
  expect(select).toHaveBeenCalledWith('review_r1',expect.any(HTMLButtonElement))
})

it('withholds release and role claims for a broken reviewer binding', () => {
  const team = revisionTeam()
  team.members[2]!.agent = team.members[1]!.agent
  const view=render(<>{panel(team)}<ApprovedPlanProgress team={team} owner="p"/></>)
  expect(screen.getByText('当前成果尚未核验')).toBeTruthy()
  expect(screen.queryByText('最终成果')).toBeNull()
  expect(screen.queryByText('宿主验收通过')).toBeNull()
  expect(view.container.querySelector('.review-cycle-progress')).toBeNull()
})

it('follows the fixed pipeline checkpoint, and suppresses role history for unrelated owners and legacy teams', () => {
  const team = revisionTeam()
  delete team.approvedPlan
  const view = render(panel(team))
  expect(view.container.querySelector('.review-cycle-progress')).toBeNull()
  team.tasks[4]!.status='in_progress'
  team.pipeline={version:1,requestId:'r',status:'running',stage:'review',round:1,maxRevisions:2,currentTaskId:'review_r1',
    taskIds:team.tasks.map(t=>t.id),stateRevision:1,startedAt:1,updatedAt:2,routeSync:'pending',route:{routeId:'r',revision:1,stepId:'s'}}
  view.rerender(panel(team))
  expect(screen.getByText(/Reviewer · 第 1 次复审/)).toBeTruthy()
  expect(screen.getByText(/返工 1\/2 次/)).toBeTruthy()
  view.rerender(panel({...team,captainSessionId:'another'}))
  expect(view.container.querySelector('.review-cycle-progress')).toBeNull()
})

const deepseek = {provider:'deepseek',model:'deepseek-chat'}
function discussionFixture() {
  setActiveSessionId('p')
  const team=revisionTeam()
  for(const member of team.members)Object.assign(member,deepseek)
  const proposal={...item,status:'approved' as const,executionTeamId:team.id,
    planner:{id:'planner',role:'planner' as const,...deepseek,startedAt:1,submittedAt:2,reads:[]}}
  $团队.set(team)
  setItems([proposal])
  const client = (source:'live'|'disk'='live') => ({get:vi.fn().mockResolvedValue({ownerSessionId:'p',team,source,runs:[]})}) as unknown as WorkbenchClient
  return {team,proposal,client}
}

it('projects directed role handoffs without confusing system assignments with member replies', () => {
  const {team,proposal} = discussionFixture()
  const snapshot = {ownerSessionId:'p',source:'live' as const,runs:[],team}
  const outcome = selectCollaborationOutcome(snapshot)
  const {rows,shared} = projectRoleDiscussion(snapshot,team,outcome,proposal)
  expect(shared).toBe('deepseek / deepseek-chat')
  expect(rows.map(row=>[row.kind,row.source,row.target,row.origin])).toEqual([
    ['plan','Planner','Orchestrator','member'],
    ['assign','Orchestrator','Worker','system'],
    ['submit','Worker','Orchestrator','member'],
    ['assign','Orchestrator','Worker','system'],
    ['submit','Worker','Orchestrator','member'],
    ['review','Worker','Reviewer','system'],
    ['revise','Reviewer','Worker','member'],
    ['assign','Orchestrator','Worker','system'],
    ['repair','Worker','Orchestrator','member'],
    ['review','Worker','Reviewer','system'],
    ['pass','Reviewer','Orchestrator','member'],
    ['deliver','Orchestrator','User','system'],
  ])
  expect(rows.every(row=>row.active===false)).toBe(true)
  expect(rows[0]!.at).toBe(proposal.planner.submittedAt)
  expect(rows[1]!.at).toBeUndefined()
  expect(projectRoleDiscussion({...snapshot,ownerSessionId:'other'},team,outcome,proposal).rows).toEqual([])
  expect(projectRoleDiscussion(snapshot,team,outcome,{...proposal,executionTeamId:'other'}).rows[0]!.kind).toBe('assign')
})

it('returns an exhausted change request to the orchestrator without suggesting a worker is running', () => {
  const {team,proposal} = discussionFixture()
  team.tasks.splice(3)
  team.approvedPlan!.reviewCycle!.maxRevisions=0
  const snapshot = {ownerSessionId:'p',source:'live' as const,runs:[],team}
  const {rows} = projectRoleDiscussion(snapshot,team,selectCollaborationOutcome(snapshot),proposal)
  expect(rows.at(-1)).toMatchObject({kind:'revise',source:'Reviewer',target:'Orchestrator',active:false})
})

it('matches only the live attempt timestamp for an active re-review and shows no active edges on disk', () => {
  const {team,proposal} = discussionFixture()
  const review = team.tasks[4]!
  review.status='in_progress'
  const binding = {teamId:team.id,taskId:review.id,attempt:review.attempt,attemptId:review.attemptId!}
  const history = {truncated:false,events:[
    {seq:1,at:7,type:'started' as const,taskAttempt:{...binding,attemptId:'stale'}},
    {seq:2,at:12,type:'started' as const,taskAttempt:binding},
  ]}
  const snapshot = {ownerSessionId:'p',source:'live' as const,runs:[],team,history}
  const {rows} = projectRoleDiscussion(snapshot,team,selectCollaborationOutcome(snapshot),proposal)
  expect(rows.filter(row=>row.active)).toHaveLength(1)
  expect(rows.at(-1)).toMatchObject({kind:'review',source:'Worker',target:'Reviewer',active:true,at:12,task:review})
  const disk = {...snapshot,source:'disk' as const}
  expect(projectRoleDiscussion(disk,team,selectCollaborationOutcome(disk),proposal).rows.some(row=>row.active)).toBe(false)
})

it('links one conversation update to the existing dock with real handoffs and a shared model', async () => {
  const {team,client} = discussionFixture()
  const open = vi.fn()
  const view = render(<SessionProgressDock owner="p" client={client()} onChange={vi.fn()} onTeam={open}/>)
  const shortcut = await screen.findByRole('button',{name:/智能体讨论.*独立审阅通过，可交付/})
  expect(view.container.querySelector('.session-discussion-log')).toBeNull()
  const inspect = vi.fn()
  const dock = render(panel(team,inspect))
  const detail = dock.container.querySelector<HTMLDetailsElement>('.session-discussion')!
  expect(detail.open).toBe(true)
  fireEvent.click(detail.querySelector('summary')!)
  expect(detail.open).toBe(false)
  fireEvent.click(shortcut)
  expect(open).toHaveBeenCalledOnce()
  expect(detail.open).toBe(true)
  expect(within(detail).getByText('同一模型分角色 · deepseek / deepseek-chat')).toBeTruthy()
  const handoffs = [...detail.querySelectorAll('[data-handoff]')]
  expect(handoffs.map(h=>h.getAttribute('data-handoff'))).toEqual([
    'plan','assign','submit','assign','submit','review','revise','assign','repair','review','pass','deliver',
  ])
  expect(handoffs[0]!.textContent).toContain('Planner → Orchestrator')
  expect(handoffs[1]!.textContent).toContain('系统派单')
  expect(handoffs[5]!.textContent).toContain('Worker 02 → Reviewer')
  expect(handoffs[6]!.textContent).toContain('Reviewer → Worker 02')
  expect(handoffs[6]!.textContent).toContain('成员提交')
  expect(handoffs[6]!.textContent).toContain('Exclude missing observations')
  expect(handoffs[8]!.textContent).toContain('analyze_r1')
  expect(handoffs[9]!.textContent).toContain('第 1 次复审')
  expect(handoffs[11]!.textContent).toContain('mean.csv')
  fireEvent.click(within(handoffs[6] as HTMLElement).getByText('查看证据'))
  expect(inspect).toHaveBeenCalledWith(collaborationTaskKey(team.id,'review'),'inspect-artifacts',expect.any(HTMLButtonElement))
  expect(view.container.querySelectorAll('.progress-strip')).toHaveLength(1)
})

it('shows the active repair, keeps model identities distinct and ignores another plan version or pending receipts', async () => {
  const {team,proposal,client} = discussionFixture()
  setItems([{...proposal,version:2}])
  team.members[2]!.model='review-model'
  team.tasks[3]!.status='in_progress'
  team.tasks[4]!.status='pending'
  const view = render(<SessionProgressDock owner="p" client={client()} onChange={vi.fn()} onTeam={vi.fn()}/>)
  await screen.findByText('Orchestrator → Worker 02 · 第 1 次返工 · 进行中')
  expect(view.container.querySelector('.session-discussion-log')).toBeNull()
  const details = render(panel(team)).container.querySelector('.session-discussion')!
  expect(details.textContent).toContain('deepseek / review-model')
  expect(details.textContent).not.toContain('同一模型分角色')
  expect(details.querySelector('[data-handoff="plan"],[data-handoff="repair"],[data-handoff="pass"],[data-handoff="deliver"]')).toBeNull()
})

it('keeps the discussion read-only on disk and never claims a fresh release from historical submissions', async () => {
  const {team,client} = discussionFixture()
  render(<SessionProgressDock owner="p" client={client('disk')} onChange={vi.fn()} onTeam={vi.fn()}/>)
  await screen.findByText('历史记录，当前状态未核验')
  const view = render(panel(team,vi.fn(),'disk'))
  expect(view.container.querySelector('[data-handoff="revise"]')).toBeTruthy()
  expect(view.container.querySelector('[data-handoff="deliver"]')).toBeNull()
})
