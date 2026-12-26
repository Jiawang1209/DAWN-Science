import {mkdirSync,writeFileSync,readFileSync,readdirSync,copyFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {test,expect,在项目里开会话,进坞} from './fixtures.js'
import type {RunOverview} from '../src/protocol/run-overview.js'
import type {团队} from '../src/team/types.js'
test.use({dawnOptions:{scienceBatch:'parallel'}})
test('two independent science items use bounded checkpoints through the desktop protocol and deliver one host summary',async({dawn},testInfo)=>{
 const {page,workspace}=dawn,out=resolve(process.env.DAWN_SCIENCE_DEMO_DIR??testInfo.outputPath('evidence'))
 mkdirSync(out,{recursive:true});mkdirSync(join(workspace,'.dawn','agents'),{recursive:true})
 for(const file of ['in.csv','other.csv'])writeFileSync(join(workspace,file),'x\n1\n2\n3\n4\n5\n')
 for(const stage of ['check','analyze','review'])writeFileSync(join(workspace,'.dawn','agents',`pipeline-${stage}.md`),`---\nname: pipeline-${stage}\ndescription: ${stage}\ntools: read, write, bash\n---\nUse frozen contract.`)
 await 在项目里开会话(page);await page.getByPlaceholder(/输入问题/).fill('科研批量验收：两个独立 CSV，以并发上限 2 分别完成核查、分析和审阅，再汇总。');await page.getByRole('button',{name:'发送',exact:true}).click()
 let team:any,dir=''
 await expect.poll(()=>{try{for(const id of readdirSync(join(workspace,'.dawn','sessions'))){const sessionDir=join(workspace,'.dawn','sessions',id),current=readFileSync(join(sessionDir,'teams/current'),'utf8').trim();dir=join(sessionDir,'teams',current);team=JSON.parse(readFileSync(join(dir,'team.json'),'utf8'));if(team.scienceBatch)return team.scienceBatch.status}}catch{}},{timeout:45000}).toBe('completed')
 await expect.poll(()=>JSON.parse(readFileSync(join(dir,'team.json'),'utf8')).pipeline.routeSync).toBe('applied')
 team=JSON.parse(readFileSync(join(dir,'team.json'),'utf8'))
 expect(team.scienceBatch.concurrency).toBe(2);expect(team.scienceBatch.items.every((i:any)=>i.completed?.status==='completed'&&i.checkpoint)).toBe(true)
 expect(team.scienceBatch.aggregateTaskIds).toHaveLength(1);expect(team.tasks).toHaveLength(7)
 const summary=JSON.parse(readFileSync(join(workspace,team.scienceBatch.summaryOutputs[0]),'utf8'));expect(summary.items).toHaveLength(2)
 for(const i of team.scienceBatch.items){const result=JSON.parse(readFileSync(join(workspace,i.definition.acceptance.resultPath),'utf8'));expect(result).toEqual({n:5,mean:3,unit:'m'})}
 await 进坞(page,'团队');const status=page.locator('.science-pipeline-status').first();await expect(status).toContainText('并发上限 2');await expect(status).toContainText('已完成 2/2');await expect(status).toContainText('检查通过')
 await page.screenshot({path:join(out,'parallel-completed.png'),fullPage:true});copyFileSync(join(dir,'team.json'),join(out,'desktop-team.json'))
 for(const path of team.scienceBatch.summaryOutputs)copyFileSync(join(workspace,path),join(out,path.endsWith('.json')?'summary.json':'summary.md'))
 const evidence = process.env.DAWN_GRAPH_EVIDENCE_DIR
 if (!evidence) return
 mkdirSync(evidence, { recursive: true })
 const { id, captainSessionId, tasks, scienceBatch } = team as 团队
 const overview = await page.evaluate(async sessionId => {
   const response = await window.dawn!.invoke('getRunOverview', { sessionId })
   if (!response.ok) throw Error(response.error?.message)
   return response.data as RunOverview
 }, captainSessionId)
 expect(overview.team?.id).toBe(id)
 // Team creation is not a start event. Match each actual attempt to its admitted child epoch.
 const events = overview.history?.events ?? []
 const checks = tasks.filter(task => task.contract?.resultType === 'data-summary').map(task => {
   const start = events.find(e => e.type === 'started' && e.taskAttempt?.teamId === id
     && e.taskAttempt.taskId === task.id && e.taskAttempt.attemptId === task.attemptId)
   const epoch = start ? events.filter(e => e.childId === start.childId && e.epoch === start.epoch) : []
   return {
     id: task.id, started: start?.at, settled: epoch.find(e => e.type === 'settled')?.at,
     execution: epoch.find(e => e.type === 'stage' && e.stage === 'execution')?.at,
     acceptance: epoch.find(e => e.type === 'stage' && e.stage === 'acceptance')?.at,
   }
 })
 expect(checks).toHaveLength(2)
 const overlap = (from: 'started' | 'execution', to: 'settled' | 'acceptance') =>
   checks.every(c => c[from] !== undefined && c[to] !== undefined)
     ? Math.max(0, Math.min(...checks.map(c => c[to]!)) - Math.max(...checks.map(c => c[from]!))) : null
 const admittedOverlapMs = overlap('started', 'settled')
 const executionOverlapMs = overlap('execution', 'acceptance')
 // The fixed host summary waits for both reviewed lanes, independently of explicit DAG edges.
 const dependencies = tasks.flatMap(task => task.dependencies.map(from => ({ from, to: task.id })))
 const aggregate = scienceBatch!.items.map(item => ({ from: item.completed!.currentTaskId, to: scienceBatch!.aggregateTaskId! }))
 expect(dependencies).toHaveLength(4)
 expect(aggregate).toHaveLength(2)
 expect(overview.team?.scienceBatch?.items.map(item => item.currentTaskId)).toEqual(aggregate.map(edge => edge.from))
 expect(aggregate.map(edge => edge.from)).toEqual(summary.items.map((item: { reviewTaskId: string }) => item.reviewTaskId))
 expect(tasks.find(task => task.id === scienceBatch!.aggregateTaskId)?.dependencies).toEqual([])
 writeFileSync(join(evidence, 'parallel-graph.json'), JSON.stringify({
   teamId: id, tasks: tasks.map(({id, subject, status}) => ({id, subject, status})), dependencies, aggregate,
   checks, admittedOverlapMs, executionOverlapMs,
 }, null, 2) + '\n')
 if (admittedOverlapMs !== null) expect(admittedOverlapMs).toBeGreaterThan(0)

 await dawn.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 1000))
 await page.getByRole('button', { name: '打开编排视图', exact: true }).click()
 const graph = page.getByRole('dialog', { name: '流程工作台', exact: true }).locator('.team-live-graph')
 await expect(graph).toBeVisible()
 const nodes = graph.locator('[data-node-id]')
 await expect(nodes).toHaveCount(7)
 expect(await nodes.evaluateAll(elements => elements.map(el => el.getAttribute('data-node-id')).sort()))
   .toEqual(tasks.map(task => task.id).sort())
 for (const [kind, expected] of [['dependency', dependencies], ['aggregate', aggregate]] as const) {
   const edges = graph.locator(`[data-edge="${kind}"]`)
   await expect(edges).toHaveCount(expected.length)
   const actual = await edges.evaluateAll(elements => elements.map(el => ({
     from: el.getAttribute('data-from'), to: el.getAttribute('data-to'),
   })))
   expect(actual).toEqual(expect.arrayContaining(expected))
 }
 await graph.scrollIntoViewIfNeeded()
 await page.screenshot({ path: join(evidence, '12-parallel.png') })
 await graph.screenshot({ path: join(evidence, '13-parallel-canvas.png') })
})
