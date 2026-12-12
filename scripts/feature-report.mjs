// node scripts/feature-report.mjs vitest.json desktop.json kernel.json ...rechecks.json > report.html
// Only case metadata enters the report. Never embed stdout, traces or failure messages.
import { readFileSync } from 'node:fs'

const areas = [
  ['启动、设置、更新与打包', /^(boot|first-run|setup|electron|config|settings|update|packag|windows-icon|tray|exit|chunk|ci-config|child-resources)/],
  ['文献、PDF 与科研数据源', /^(pdf|literature|library|uniprot|geo-|sra-|crossref|case-card)/],
  ['笔记本、内核、编辑器与图表', /^(kernel|notebook|plot|code-|linked-script|script-)/],
  ['团队、编排、任务与评测', /^(team|subagent|auto-arrangement|bot|orchestration|collab|plan|approved|science|task|observable|evaluation|mode-member)/],
  ['产物、证据、交付与恢复', /^(analysis|artifact|delivery|evidence|submission|provenance|rewind|route-artifact|run-)/],
  ['文件、项目与附件', /^(file|attach|upload|project|workspace|pick-workspace|at-file|csv|visual-file|single-file|preview|panel-preview|paste)/],
  ['远端计算与环境', /^(remote|ssh|server|env|local-tools)/],
  ['终端、CLI 与外部助手', /^(cli|terminal|acp|pty|codex-agent)/],
  ['工具、权限、插件与记忆', /^(mcp|tool|permission|policy|skill|browser|agent-browser|office|memory|csp|web|question|user-question)/],
  ['模型、用量与请求处理', /^(model|service|provider|custom-provider|add-service|agent-|cross-service|base-url|usage|cost|runtime|integration|protocol|context|no-stale|stuck)/],
  ['调度、通知与消息渠道', /^(schedule|channel|notify|desktop-notify)/],
  ['会话、输入与检索', /^(chat|session|sess-|side-session|composer|conversation|app-|user|thinking|turn-|transcript|response|suggestion|enhance|send|store|palette|unified|who-|waiting|bulk|busy|next-prompt|openers)/],
]
function group(file) {
  const key = file.replace(/^(tests\/(ui\/)?|e2e\/)/, '')
  return areas.find(([, pattern]) => pattern.test(key))?.[0] ?? '界面、布局与通用检查'
}
const cases = new Map()
function record(file, title, status, ms, project = '', occurrence = 0) {
  const key = JSON.stringify([file, title, project, occurrence])
  const row = cases.get(key) ?? { file, title, project, area: group(file), history: [] }
  row.history.push({ status, ms: Math.round(ms || 0) })
  cases.set(key, row)
}
function visit(suite, parents = []) {
  for (const spec of suite.specs) {
    for (const test of spec.tests) {
      const title = [...parents, spec.title].join(' › ')
      for (const result of test.results) {
        record('e2e/' + spec.file, title, result.status, result.duration, test.projectName)
      }
      if (!test.results.length) record('e2e/' + spec.file, title, 'unrun', 0, test.projectName)
    }
  }
  for (const child of suite.suites ?? []) visit(child, [...parents, child.title])
}
for (const path of process.argv.slice(2)) {
  const report = JSON.parse(readFileSync(path, 'utf8'))
  if (report.suites) {
    if (report.errors?.length) throw Error('Playwright worker failure in ' + path)
    for (const suite of report.suites) visit(suite)
  } else {
    for (const suite of report.testResults) {
      const file = suite.name.replaceAll('\\', '/').replace(/^.*\/tests\//, 'tests/')
      // Parameterized Vitest cases may share a title. Preserve each occurrence.
      const occurrences = new Map()
      for (const test of suite.assertionResults) {
        const title = test.fullName.trim()
        const occurrence = occurrences.get(title) ?? 0
        occurrences.set(title, occurrence + 1)
        record(file, title, test.status, test.duration, '', occurrence)
      }
      if (!suite.assertionResults.length) record(file, '文件收集', suite.status, 0)
    }
  }
}
if (!cases.size) throw Error('Provide Vitest or Playwright JSON reports in execution order')
const rows = [...cases.values()].map(row => {
  const last = row.history.findLast(h => !['pending','skipped','todo','unrun'].includes(h.status))
  const status = !last ? '未执行'
    : last.status !== 'passed' ? '未通过'
    : row.history.some(h => ['failed','timedOut','interrupted'].includes(h.status)) ? '复测通过' : '通过'
  return { ...row, status, ms: last?.ms ?? 0 }
})
const counts = values => ['通过','复测通过','未通过','未执行'].map(k => values.filter(r => r.status === k).length)
for (const area of new Set(rows.map(r => r.area))) {
  const selected = rows.filter(r => r.area === area)
  console.error(area, ...counts(selected.filter(r => r.file.startsWith('tests/'))), ...counts(selected.filter(r => r.file.startsWith('e2e/'))))
}
console.error('Total', rows.length, ...counts(rows))
console.log(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>DAWN Science · 功能回归</title>
<style>
body{font:15px/1.65 system-ui;margin:3% auto;padding:0 4%;max-width:1400px;background:#f5f7f9;color:#182d3b}
h1{font-size:26px}label{display:inline-grid;gap:4px}nav{display:flex;flex-wrap:wrap;gap:12px}
input,select,button{font:inherit;background:white;border:1px solid #aebec8;padding:6px;border-radius:6px}
table{width:100%;border-collapse:collapse;background:white}td,th{padding:9px;text-align:left;border-bottom:1px solid #dfe7ec;vertical-align:top}
th{background:#193c50;color:white;position:sticky;top:0}td:first-child,td:last-child{white-space:nowrap}
small{display:block;color:#4b6273}td{overflow-wrap:anywhere}strong{color:#006b60}strong[data-bad=true]{color:#a0371c}
</style>
<h1>DAWN Science · 功能回归</h1>
<p>按测试文件归类。复测通过保留此前失败记录。状态和耗时取最后一次实际执行，跳过记录保留在历史中，包含夹具与等待。模拟服务、组件和桌面检查的范围见测试文件，数量不代表功能覆盖率。</p>
<nav><label>领域<select id="area"><option value="">全部</option></select></label>
<label>层级<select id="layer"><option value="">全部</option><option value="tests/">Vitest</option><option value="e2e/">桌面</option></select></label>
<label>状态<select id="status"><option value="">全部</option><option>未通过</option><option>未执行</option><option>复测通过</option><option>通过</option></select></label>
<label>检索<input type="search" id="query" placeholder="标题或文件名"></label></nav>
<p id="count"></p><table><thead><tr><th>结果</th><th>用例与文件</th><th>耗时</th></tr></thead><tbody></tbody></table>
<button id="more">再显示 200 条</button>
<script>
const rows=${JSON.stringify(rows).replaceAll('<','\\u003c')}
const el=id=>document.getElementById(id)
for(const area of new Set(rows.map(r=>r.area)))el('area').add(new Option(area))
const body=document.querySelector('tbody')
function add(parent,tag,value){const node=document.createElement(tag);node.textContent=value;parent.append(node);return node}
function render(){
 const q=el('query').value.trim().toLowerCase()
 const shown=rows.filter(r=>(!el('area').value||r.area===el('area').value)&&r.file.startsWith(el('layer').value)&&(!el('status').value||r.status===el('status').value)&&(r.title+r.file).toLowerCase().includes(q))
 shown.sort((a,b)=>b.ms-a.ms)
 el('count').textContent=shown.length+' / '+rows.length+' 条　'+['通过','复测通过','未通过','未执行'].map(s=>s+' '+shown.filter(r=>r.status===s).length).join('　')
 body.replaceChildren()
 let offset=0
 function more(){
  for(const r of shown.slice(offset,offset+200)){
   const tr=body.insertRow()
   add(tr.insertCell(),'strong',r.status).dataset.bad=r.status.startsWith('未')
   const cell=tr.insertCell()
   cell.textContent=r.title
   add(cell,'small',[r.area,r.file,r.project].filter(Boolean).join(' · '))
   if(r.history.length>1)add(cell,'small',r.history.map(h=>h.status+' '+h.ms+' ms').join(' → '))
   tr.insertCell().textContent=(r.ms/1000).toFixed(2)+' s'
  }
  offset+=200
  el('more').hidden=offset>=shown.length
 }
 el('more').onclick=more
 more()
}
document.querySelector('nav').oninput=render
render()
</script></html>`)
