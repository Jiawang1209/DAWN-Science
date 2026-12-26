import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { TeamSnapshotSchema, type TeamSnapshot } from '../../src/protocol/events.js'
import type { RunOverview } from '../../src/protocol/run-overview.js'
import { stageContract } from '../../src/protocol/science-pipeline.js'
import { BatchLiveGraph } from '../../src/ui/batch-live-graph.js'

const stages = ['check', 'analyze', 'review'] as const
const sites = ['north', 'south']
function batchTeam() {
  const tasks = sites.flatMap(site => stages.map((stage,index) => {
    const id = site + '-' + stage
    const outputs = [site + '-result.csv']
    return {
      id, subject:id, assignee:stage === 'analyze' ? 'analyst' : id,
      contract:stageContract({inputs:[site + '.csv'], outputs, requireExecution:true},stage),
      dependencies:index ? [site + '-' + stages[index-1]] : [],
      status:'completed', attempt:1, createdAt:1, updatedAt:2 + index,
      receipt:{version:1, state:'accepted', summary:'Receipt ' + id, deliverables:[],
        result:{summary:'Submitted ' + id, blockers:[], deliverables:[],
          data:stage === 'review' ? {kind:'review',verdict:'pass',findings:[],reviewedPaths:outputs} :
            stage === 'check' ? {kind:'data-summary',rows:20,columns:[],issues:[]} :
              {kind:'model-metrics',method:'mean',metrics:{mean:15},caveats:[]},
          execution:{state:'completed',note:id},verification:{state:'reviewed',note:id}}},
    }
  }))
  const aggregate = {id:'summary', subject:'Summary', assignee:'aggregate', status:'completed',
    dependencies:[], createdAt:5, updatedAt:6, attempt:1, output:'Summary ready'}
  const members = [...new Set(tasks.map(task => task.assignee)), 'aggregate']
  return TeamSnapshotSchema.parse({
    id:'science',name:'Research',captainSessionId:'owner',goal:'Mean',createdAt:1,taskSeq:7,messages:[],
    members:members.map(name => ({name,agent:name === 'aggregate' ? 'science-host-summary' : name,
      status:'idle',sessionDir:name,joinedAt:1,turns:1})),
    tasks:[tasks[0],tasks[3],tasks[1],tasks[4],tasks[2],tasks[5],aggregate],
    scienceBatch:{version:1,concurrency:2,template:{id:'tabular-ecology',version:1},stateRevision:5,
      index:1,total:2,completed:2,status:'completed',summaryOutputs:['index.csv','report.md'],
      taskIds:[...tasks.map(task => task.id),aggregate.id],aggregateTaskId:aggregate.id,
      items:sites.map(id => ({id,label:'Site ' + id,status:'completed',stage:'review',currentTaskId:id + '-review'}))},
  })
}

function graph(team:TeamSnapshot, overrides:Partial<RunOverview> = {}) {
  return <BatchLiveGraph team={team} snapshot={{ownerSessionId:'owner', source:'live', runs:[], team, ...overrides}}/>
}
const node = (id:string) => document.querySelector<HTMLButtonElement>('[data-node-id="' + id + '"]')!
const entry = (id:string) => document.querySelector<HTMLButtonElement>('[data-entry-id="' + id + '"]')!
const edges = (kind:string) => [...document.querySelectorAll<SVGPathElement>('[data-edge="' + kind + '"]')]
  .map(path => [path.dataset.from, path.dataset.to])
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('draws real batch members and separates declared edges from verified host aggregation conditions', () => {
  const team = batchTeam()
  team.tasks.unshift({...team.tasks[0]!,id:'unrelated',assignee:'unrelated'})
  const before = structuredClone(team)
  const view = render(graph(team))
  expect(view.container.querySelectorAll('.team-live-graph [data-node-id]')).toHaveLength(7)
  expect(node('unrelated')).toBeNull()
  expect(node('north-check').textContent).toContain('Worker 01')
  expect(node('south-check').textContent).toContain('Worker 02')
  for (const site of sites) expect(node(site + '-analyze').textContent).toContain('Worker 03')
  expect(node('north-review').textContent).toContain('Reviewer 01')
  expect(node('south-review').textContent).toContain('Reviewer 02')
  expect(node('summary').textContent).toContain('宿主汇总')
  expect(edges('dependency')).toEqual(sites.flatMap(site =>
    [[site + '-check',site + '-analyze'],[site + '-analyze',site + '-review']]))
  expect(edges('aggregate')).toEqual([['north-review','summary'],['south-review','summary']])
  expect(view.container.textContent).toContain('汇总条件')
  expect(view.container.querySelector('[data-entry-id]')).toBe(entry('summary'))
  expect(team).toEqual(before)
})

it('links cards to real submissions in either direction without dispatching and clears focus across teams', () => {
  const invoke = vi.fn()
  vi.stubGlobal('dawn',{invoke})
  const team = batchTeam()
  const view = render(graph(team))
  const row = entry('north-analyze')
  row.scrollIntoView = vi.fn()
  fireEvent.click(node('north-analyze'))
  expect(row.scrollIntoView).toHaveBeenCalledOnce()
  expect(row.getAttribute('aria-pressed')).toBe('true')
  expect(row.textContent).toContain('Submitted north-analyze')
  const card = node('south-review')
  card.scrollIntoView = vi.fn()
  fireEvent.click(entry('south-review'))
  expect(card.scrollIntoView).toHaveBeenCalledOnce()
  expect(card.getAttribute('aria-pressed')).toBe('true')
  view.rerender(graph({...team,id:'another-batch'}))
  expect(node('summary').getAttribute('aria-pressed')).toBe('true')
  expect(invoke).not.toHaveBeenCalled()
})

it('omits all aggregation conditions when either completed review cannot be verified', () => {
  const view = render(graph(batchTeam()))
  for (const change of ['missing','duplicate','analysis','incomplete','no receipt','revise','wrong host']) {
    const team = batchTeam(), batch = team.scienceBatch!, first = batch.items[0]!
    const review = team.tasks.find(task => task.id === 'north-review')!
    if (change === 'missing') delete first.currentTaskId
    if (change === 'duplicate') first.currentTaskId = 'south-review'
    if (change === 'analysis') first.currentTaskId = 'north-analyze'
    if (change === 'incomplete') first.status = 'running'
    if (change === 'no receipt') delete review.receipt
    if (change === 'revise') {
      const data = review.receipt!.result!.data!
      if (data.kind === 'review') data.verdict = 'revise'
    }
    if (change === 'wrong host') batch.aggregateTaskId = 'north-analyze'
    view.rerender(graph(team))
    expect(edges('aggregate'), change).toEqual([])
    expect(view.container.textContent).not.toContain('汇总条件')
    expect(edges('dependency')).toHaveLength(4)
  }
})

it('pulses only the current, executing tasks in a live batch', () => {
  const team = batchTeam(), batch = team.scienceBatch!
  batch.status = 'running'
  batch.completed = 0
  delete batch.aggregateTaskId
  team.tasks.splice(2)
  batch.taskIds = team.tasks.map(task => task.id)
  team.tasks.forEach((task, index) => {
    task.status = index ? 'claimed' : 'in_progress'
    delete task.receipt
    Object.assign(batch.items[index]!,{currentTaskId:task.id,stage:'check',status:'running'})
  })
  const view = render(graph(team))
  const active = () => view.container.querySelectorAll('[data-node-id][data-active="true"]')
  expect(active()).toHaveLength(2)
  team.tasks[1]!.status = 'pending'
  view.rerender(graph(team))
  expect([...active()]).toEqual([node('north-check')])
  view.rerender(graph(team,{source:'disk'}))
  expect(active()).toHaveLength(0)
  batch.status = 'interrupted'
  view.rerender(graph(team))
  expect(active()).toHaveLength(0)
})

it('filters other owners, mismatched teams and absent batch membership', () => {
  const team = batchTeam()
  const view = render(graph(team,{ownerSessionId:'other'}))
  expect(view.container.firstChild).toBeNull()
  for (const current of [null,{...team,id:'other'}, {...team,captainSessionId:'other'},
    {...team,scienceBatch:undefined}, {...team,scienceBatch:{...team.scienceBatch!,taskIds:[]}}]) {
    view.rerender(graph(team,{team:current}))
    expect(view.container.firstChild).toBeNull()
  }
})
