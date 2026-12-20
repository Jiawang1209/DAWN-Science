import { Markdown, wrapTextWithAnsi, visibleWidth, truncateToWidth, type MarkdownTheme, type Component, type TuiMouseEvent } from '@earendil-works/pi-tui'
import { plain, toolDetail } from './presentation.js'
import { highlightCliCode } from './code-highlighting.js'
import type { PlanItem } from '../protocol/events.js'
import type { QuestionRecord, QuestionAnswer } from '../protocol/questions.js'
export type CliPlan = Omit<PlanItem, 'id' | 'type'>

export type ToolStart = { toolCallId: string; toolName: string; input: unknown }
export type ToolEnd = { toolCallId: string; toolName: string; isError: boolean; text: string; truncated: boolean; fullOutputPath?: string | undefined }
export type Picture = { id: string; name: string }
export type Placement = { id: string; row: number; col: number; width: number; height: number }
export type ResponseOutcome = '已停止' | '回复失败'
type Timing = {start:number; end?:number; outcome?:ResponseOutcome; waiting?:'等待确认'|'等待回答'|undefined}
type Identity = {kind:'identity';id:string;provider:string;model:string;timing?:Timing}

function elapsed(timing: Timing) {
  const ms = Math.max(0, (timing.end ?? performance.now()) - timing.start)
  const seconds = Math.floor(ms / 1000)
  if (seconds >= 60) return `${Math.floor(seconds/60)} 分 ${String(seconds%60).padStart(2,'0')} 秒`
  return (timing.end !== undefined && seconds < 10 ? Math.round(ms/100)/10 : seconds) + ' 秒'
}
type Node = Identity | { kind: 'user' | 'notice'; text: string } | { kind: 'assistant'; text: string; markdown: Markdown }
  | { kind: 'thought'; id: string; text: string; active: boolean }
  | { kind: 'plan'; plan: CliPlan; markdown: Markdown }
  | { kind: 'question'; record: QuestionRecord; index: number; answers: QuestionAnswer['answers'] }
  | { kind: 'tool'; start: ToolStart; end?: ToolEnd; settled?: boolean } | { kind: 'image'; image: Picture }

/** Only renderer-owned SGR styles survive; models cannot issue terminal commands. */
const styled = (text: string) => text.split(/(\x1b\[[0-9;]*m)/).map(p => /^\x1b\[[0-9;]*m$/.test(p) ? p : plain(p)).join('')
export function cliTheme(color: boolean) {
  const paint = (code: string, text: string) => color ? `\x1b[${code}m${text}\x1b[0m` : text
  const accent = (text: string) => paint('38;2;30;145;130', text)
  const dim = (text: string) => paint('2', text), bold = (text: string) => paint('1', text)
  const theme: MarkdownTheme = { heading: text => accent(bold(text)), link: accent, linkUrl: dim,
    code: accent, codeBlock: text => text, codeBlockBorder: dim, highlightCode: (text, lang) => highlightCliCode(text, lang, color),
    quote: dim, quoteBorder: dim, hr: dim, listBullet: accent, bold, italic: text => paint('3', text),
    strikethrough: text => paint('9', text), underline: text => paint('4', text) }
  return { paint, accent, dim, bold, theme }
}
export class CliTranscript implements Component {
  private nodes: Node[] = []
  private current: Extract<Node, { kind: 'assistant' }> | undefined
  private expanded = false
  private readonly opened = new Map<string, boolean>()
  private thought: Extract<Node, {kind:'thought'}> | undefined
  private thoughtSeq = 0
  private identitySeq = 0
  private responseIdentity: Identity | undefined
  private selected: {provider:string;model:string}
  models: {id:string;row:number;col:number;provider:string;model:string}[] = []
  private headers: {id:string; row:number; height:number; open:boolean}[] = []
  thoughts: {id:string; row:number; col:number; active:boolean}[] = []
  private trimmed = false
  placements: Placement[] = []
  readonly style: ReturnType<typeof cliTheme>
  constructor(color: boolean, private readonly desktopGlyphs = false, model={provider:'',model:''}) { this.style = cliTheme(color); this.selected=model }
  setModel(provider:string,model:string,restoreCurrent=false) { this.selected={provider:plain(provider),model:plain(model)}; if(restoreCurrent&&this.responseIdentity)Object.assign(this.responseIdentity,this.selected) }
  private identify() {
    if (!this.responseIdentity) {
      this.responseIdentity = {kind:'identity', id:`response:${++this.identitySeq}`, ...this.selected}
      this.add(this.responseIdentity)
    }
    return this.responseIdentity
  }
  invalidate() { for (const n of this.nodes) if (n.kind === 'assistant' || n.kind === 'plan') n.markdown.invalidate() }
  private add(node: Node) {
    this.nodes.push(node)
    // Native conversation owns the complete record; bound the live terminal view.
    if (this.nodes.length > 500) {
      const count=this.nodes.length-500
      const boundary=this.nodes.slice(0,count).findLast(n=>n.kind==='identity'||n.kind==='user')
      this.nodes.splice(0,count)
      // A retained response fragment still needs its original identity and fold control.
      // Replace its oldest content slot so the live view stays bounded at 500 nodes.
      if(boundary?.kind==='identity'&&this.nodes[0]?.kind!=='identity'&&this.nodes[0]?.kind!=='user')this.nodes.splice(0,1,boundary)
      this.trimmed = true
    }
  }
  stopThinking() { if (this.thought) this.thought.active = false; this.thought = undefined }
  // Only a live submit starts a clock. Replaying history also calls user().
  beginResponse(now = performance.now()) {
    if (this.nodes.at(-1)?.kind !== 'user') return false
    this.identify().timing = {start:now}
    return true
  }
  setWaiting(waiting: Timing['waiting']) {
    const timing = this.responseIdentity?.timing
    if (timing && timing.end === undefined) timing.waiting = waiting
  }
  finish(outcome?: ResponseOutcome) {
    this.current = undefined
    this.stopThinking()
    const timing = this.responseIdentity?.timing
    if (timing && outcome) timing.outcome = outcome
  }
  /** Actual host idle, unlike finish() which also flushes between live tool events. */
  endActivity(now = performance.now()) {
    this.finish()
    const timing = this.responseIdentity?.timing
    if (timing) timing.end ??= now
    for(const node of this.nodes)if(node.kind==='tool'&&!node.end)node.settled=true
  }
  thinking(delta: string) {
    if (!delta) return
    this.identify()
    if (!this.thought) {
      this.current = undefined
      this.thought = {kind:'thought',id:`thought:${++this.thoughtSeq}`,text:'',active:true}
      this.add(this.thought)
    }
    this.thought.text = (this.thought.text + plain(delta)).slice(-200_000)
  }
  user(text: string) { this.finish(); this.responseIdentity=undefined; this.add({ kind: 'user', text: plain(text) }) }
  notice(text: string) {
    this.finish(); const last = this.nodes.at(-1)
    if (last?.kind === 'notice') last.text += '\n' + plain(text)
    else this.add({ kind: 'notice', text: plain(text) })
  }
  reply(text: string) {
    this.identify()
    this.stopThinking()
    if (!this.current) {
      this.current = { kind: 'assistant', text: '', markdown: new Markdown('', 0, 0, this.style.theme) }; this.add(this.current)
    }
    this.current.text += plain(text)
    if (this.current.text.length > 1_000_000) this.current.text = '较早正文已收起，返回会话可查看完整记录。\n\n' + this.current.text.slice(-800_000)
    this.current.markdown.setText(this.current.text)
  }
  toolStart(start: ToolStart) { this.identify(); this.finish(); this.add({ kind: 'tool', start }) }
  toolEnd(end: ToolEnd) {
    const node = this.nodes.findLast((n): n is Extract<Node, { kind: 'tool' }> => n.kind === 'tool' && n.start.toolCallId === end.toolCallId)
    if (node) node.end = end
    else this.add({ kind: 'tool', start: { ...end, input: {} }, end })
  }
  image(image: Picture) { this.finish(); this.add({ kind: 'image', image }) }
  question(record: QuestionRecord, index = 0, answers: QuestionAnswer['answers'] = record.answer?.answers ?? []) {
    const next = { kind: 'question' as const, record, index, answers: structuredClone(answers) }
    const existing = this.nodes.find((n): n is Extract<Node, { kind: 'question' }> => n.kind === 'question' && n.record.requestId === record.requestId)
    if (existing) Object.assign(existing, next)
    else { this.finish(); this.add(next) }
  }
  plan(plan: CliPlan) {
    const existing = this.nodes.find((n): n is Extract<Node, { kind: 'plan' }> => n.kind === 'plan' && n.plan.planId === plan.planId)
    if (existing) {
      const old = existing.plan
      if (old.version === plan.version && old.title === plan.title && old.markdown === plan.markdown && old.status === plan.status && old.savedPath === plan.savedPath && old.edited === plan.edited && old.fileChanged === plan.fileChanged) return
      existing.plan = plan; existing.markdown.setText(plain(plan.markdown)); return
    }
    this.finish()
    for (const n of this.nodes) if (n.kind === 'plan' && n.plan.status === 'proposed' && n.plan.version < plan.version) n.plan = { ...n.plan, status: 'superseded' }
    this.add({ kind: 'plan', plan, markdown: new Markdown(plain(plan.markdown), 0, 0, this.style.theme) })
  }
  toggleTools() { this.expanded = !this.expanded; this.opened.clear() }
  handleMouse(event: TuiMouseEvent) {
    if (event.button !== 'left' || event.shift || event.alt || event.ctrl) return undefined
    const hit = this.headers.find(h=>event.y>=h.row && event.y<h.row+h.height)
    if (!hit) return undefined
    if (event.type === 'press') return {handled:true, capture:true}
    if (event.type === 'click') { this.opened.set(hit.id,!hit.open); return {handled:true} }
    return undefined
  }
  render(width: number): string[] {
    const { accent, dim, paint } = this.style, lines: string[] = []
    this.placements = []
    this.thoughts = []; this.models=[]; this.headers = []
    const contentWidth = Math.max(1, width - 4)
    const wrap = (text: string, indent = '  ') => wrapTextWithAnsi(text, Math.max(1, width - indent.length)).map(line => indent + styled(line).trimEnd())
    if (this.trimmed) lines.push(...wrap(dim('较早记录已收起，返回会话可查看完整过程。')), '')
    if (!this.nodes.length) lines.push(...wrap(dim('在下方输入问题，或粘贴文字与图片。')), '')
    // Preserve chronological output, including tools arriving after a spoken partial answer.
    const ordered=this.nodes
    let processOpen=false
    for (let index=0;index<ordered.length;index++) {
      const node=ordered[index]!
      if((node.kind==='thought'||node.kind==='tool')&&!processOpen)continue
      switch (node.kind) {
        case 'identity': {
          const row=lines.length
          const brand=({deepseek:'DeepSeek',openai:'OpenAI',anthropic:'Anthropic',claude:'Claude',google:'Gemini',kimi:'Kimi',moonshot:'Kimi'} as Record<string,string>)[node.provider]??node.provider
          const label=brand&&node.model?`${brand} · ${node.model}`:node.model||brand||'AI 助手'
          lines.push(...wrap(accent(this.style.bold(`${this.desktopGlyphs?'   ':'●'} ${label}`))))
          if(this.desktopGlyphs)this.models.push({id:node.id,row,col:2,provider:node.provider,model:node.model})
          lines.push('')
          let end=index+1;while(end<ordered.length&&ordered[end]?.kind!=='identity'&&ordered[end]?.kind!=='user')end++
          const content=ordered.slice(index+1,end), tools=content.filter((n):n is Extract<Node,{kind:'tool'}>=>n.kind==='tool')
          const thoughts=content.filter((n):n is Extract<Node,{kind:'thought'}>=>n.kind==='thought')
          const active=thoughts.some(n=>n.active),running=tools.some(n=>!n.end&&!n.settled),failed=tools.filter(n=>n.end?.isError).length
          const id=`process:${node.id}`
          processOpen=this.opened.get(id)??(this.expanded||failed>0)
          const timing = node.timing
          const live = timing?.end === undefined ? timing : undefined
          const details = tools.length > 0 || thoughts.length > 0
          if(details || timing){
            const answered = content.some(n=>n.kind==='assistant')
            const phase = active ? '正在思考' : running ? '正在执行'
              : live ? (answered ? '正在回复' : '等待响应')
              : details ? '思考过程' : answered ? '已完成' : '已结束'
            const summary = timing?.outcome ?? live?.waiting ?? phase
            const currentTool=tools.findLast(n=>!n.end&&!n.settled)
            const peek=currentTool?toolDetail(currentTool.start.input).split('\n')[0]!.slice(0,140):''
            const count=tools.length?(running?` · 第 ${tools.length} 步 · ${peek||currentTool?.start.toolName}`:` · 已执行 ${tools.length} 步 · ${tools.every(n=>n.start.toolName==='bash')?'Shell':'工具'}`):''
            const failedText=failed?paint('31',` · ${failed} 步失败`):''
            const headRow=lines.length
            const caret = details ? (processOpen ? '⌄' : '›') : ' '
            const clock = timing ? '  '+elapsed(timing) : ''
            lines.push(...wrap(dim(`${this.desktopGlyphs?'   ':'◇'} ${summary.padEnd(4,'　')} ${caret}${clock}${count}${failedText}`)))
            if (details) this.headers.push({id,row:headRow,height:lines.length-headRow,open:processOpen})
            const animated = live ? !live.waiting && !live.outcome
              : active || running || Boolean(timing && !timing.outcome && thoughts.length && !tools.length)
            this.thoughts.push({id,row:headRow,col:2,active:animated})
          }
          lines.push('');break
        }
        case 'thought': {
          lines.push(...wrap(dim('思考内容 · '+node.text),'        '),'');break
        }
        case 'user': {
          const prefix = '❯ ', indent = ' '.repeat(visibleWidth(prefix))
          lines.push(...wrapTextWithAnsi(node.text, Math.max(1, width - visibleWidth(prefix))).map((line, i) => (i ? indent : dim(prefix)) + styled(line).trimEnd()), '')
          break
        }
        case 'assistant': lines.push(...node.markdown.render(contentWidth).map(line => '  ' + styled(line).trimEnd()), ''); break
        case 'notice': lines.push(...wrap(paint('33', node.text)), ''); break
        case 'question': {
          const { record, index, answers } = node
          const pending = record.state === 'pending'
          if (record.state === 'cancelled' || record.state === 'interrupted') {
            lines.push(...wrap(dim(record.state === 'cancelled' ? '已取消提问' : '提问已中断')), '')
            break
          }
          for (const [i, q] of record.questions.entries()) {
            if (pending && i > index) break
            const a = answers.find(a => a.id === q.id)
            lines.push(...wrap(paint('33', plain(q.question))))
            for (const [optionIndex, option] of (q.options ?? []).entries()) {
              lines.push(...wrap(paint('33', `${optionIndex + 1}. ${plain(option.label)}${option.description ? ' · ' + plain(option.description) : ''}`), '    '))
            }
            if (a) {
              const selected = a.selected.map(plain).join('、')
              const byModel = record.modelAnswerIds?.includes(q.id)
              if (selected) lines.push(...wrap((byModel ? '模型代答：' : '✓ 已选：') + selected))
              if (a.custom) lines.push(...wrap((byModel ? '模型代答：' : '你的回答：') + plain(a.custom)))
              if (!selected && !a.custom) lines.push(...wrap(dim('已跳过')))
            } else if (pending) lines.push(...wrap(paint('33', q.multi_select ? '输入选项编号（逗号分隔）或自己的回答。' : '输入选项编号或自己的回答。')))
            lines.push('')
          }
          if (!pending) lines.push(...wrap(dim('已提交答案')), '')
          else if (index >= record.questions.length) lines.push(...wrap(dim('正在提交答案')), '')
          break
        }
        case 'plan': {
          const p = node.plan
          const status = ({ proposed: '等你看', approved: '已批准', superseded: '已被新的一版取代', discarded: '没采用' })[p.status]
          lines.push(...wrap(accent(`方案 · 第 ${p.version} 版 · ${status}`)), ...wrap(this.style.bold(plain(p.title))))
          lines.push(...node.markdown.render(contentWidth).map(line => '  ' + styled(line).trimEnd()))
          if (p.savedPath) lines.push(...wrap(dim('存档：' + plain(p.savedPath))))
          if (p.edited || p.fileChanged) lines.push(...wrap(dim(p.fileChanged ? '方案文件已由你修改' : '批的是改过的方案')))
          if (p.status === 'proposed') lines.push(...wrap(dim(`/plan approve ${plain(p.planId)}  照这个做`)), ...wrap(dim(`/plan discard ${plain(p.planId)}  不做了`)), ...wrap(dim('需要调整时直接说明；也可返回会话修改方案。')))
          lines.push(''); break
        }
        case 'tool': {
          const end = node.end, status = !end ? node.settled ? '■ 未收到结果' : '◌' : end.isError ? '× 失败' : '✓'
          const id=`tool:${node.start.toolCallId}`, open=this.opened.get(id)??(this.expanded||Boolean(end?.isError))
          const stepIndent='      ',detailIndent=stepIndent+'  '
          const name = ({ bash: '运行命令', read: '读取文件', write: '写入文件', edit: '编辑文件', grep: '搜索内容', find: '查找文件', ls: '查看目录', run_code: '运行代码' } as Record<string, string>)[node.start.toolName] ?? plain(node.start.toolName)
          const detail = toolDetail(node.start.input)
          const summary = (end?.isError ? paint('31', status) : dim(status)) + ' ' + name + (detail && !open ? dim(' · ' + detail.split('\n')[0]!.slice(0, 140)) : '') + dim(open?' ⌄':' ›')
          const row=lines.length
          if (!open) lines.push(stepIndent + truncateToWidth(summary, Math.max(1, width - stepIndent.length), '…'))
          else lines.push(...wrap(summary,stepIndent))
          this.headers.push({id,row,height:lines.length-row,open})
          if (detail && open) lines.push(...wrap(dim(detail), detailIndent))
          if (end && open) {
            const output = plain(end.text).trim().split('\n'), take = 120
            if (end.text.trim()) lines.push(...wrap(output.slice(0, take).join('\n'), detailIndent))
            if (output.length > take) lines.push(...wrap(dim(`其余 ${output.length - take} 行已省略 · Tab ${this.expanded ? '收起' : '展开'}工具详情`), detailIndent))
          }
          if (end?.truncated) lines.push(...wrap(dim('工具输出已截断' + (end.fullOutputPath ? ' · 完整输出：' + plain(end.fullOutputPath) : ' · 返回会话查看过程')), detailIndent))
          lines.push(''); break
        }
        case 'image': {
          lines.push(...wrap(dim('图像 · ' + plain(node.image.name))))
          const height = 7
          this.placements.push({ id: node.image.id, row: lines.length, col: 2, width: Math.max(1, Math.min(36, width - 4)), height })
          lines.push(...Array<string>(height).fill(''), ''); break
        }
      }
    }
    return lines
  }
}
