import { memo, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Artifact } from '../protocol/entities.js'
import type { TranscriptItem } from '../protocol/events.js'
import { processToolCommand, processToolFile, processToolPurpose, responseSections, type PhaseEntry, type ResponseProcess } from './response-process.js'
import { BrainCircuitIcon } from './brain-circuit.js'
import { 对话描边图标, 文本文件图标, 终端图标, 铅笔图标 } from './icons.js'
import { ServiceMark } from './service-mark.js'
import { Button } from './primitives.js'
import { formatDuration } from './format.js'
import { $lang, t, tf } from './i18n/index.js'

export const ResponseIdentity = memo(function ResponseIdentity({provider,label,model}: {provider?: string | undefined; label: string; model?: string | undefined}) {
  return <div className="response-identity"><ServiceMark provider={provider} label={label}/><span className="response-provider">{label}</span>{model ? <span className="response-model">{model}</span> : null}</div>
})

export function responseToolLabel(name: string): string {
  switch (name) {
    case 'todo_write': return t("更新任务清单")
    case 'create_goal': return t("创建持续目标")
    case 'report_goal': return t("报告目标进度")
    case 'bash': return t("运行命令")
    case 'read': case 'read_file': return t("读取文件")
    case 'write': case 'write_file': return t("写入文件")
    case 'edit': case 'edit_file': return t("编辑文件")
    case 'grep': return t("搜索内容")
    case 'find': return t("查找文件")
    case 'ls': return t("查看目录")
    case 'run_code': return t("运行代码")
    default: return name
  }
}

export function responseToolIcon(name: string): ReactNode {
  const Icon = name === 'bash' || name === 'run_code' ? 终端图标
    : name === 'edit' || name === 'edit_file' || name === 'write' || name === 'write_file' ? 铅笔图标
    : 文本文件图标
  return <Icon className="response-row-icon"/>
}

function toolActivity(item: Extract<TranscriptItem, {type: 'tool'}>, workspace?: string, waiting = false): string {
  const file = processToolFile(item, workspace)
  const command = firstCommandLine(item)
  const action = waiting ? responseToolLabel(item.name)
    : item.name === 'bash' ? t("正在运行命令")
    : item.name === 'read' || item.name === 'read_file' ? t("正在读取文件")
    : tf("正在执行 · {0}", responseToolLabel(item.name))
  const purpose = processToolPurpose(item)
  if (!waiting && !purpose && file && command && /^Rscript\s/.test(command) && /\.r$/i.test(file)) {
    return tf("正在运行 R 脚本 · {0}", file)
  }
  return activityWithDetail(action, purpose ?? file ?? command)
}

function firstCommandLine(item: Extract<TranscriptItem, {type: 'tool'}>): string | undefined {
  return processToolCommand(item)?.trim().split(/\r?\n/, 1)[0]
}

function activityWithDetail(action: string, detail?: string): string {
  if (!detail) return action
  return `${action} · ${detail.length > 160 ? `${detail.slice(0, 159)}…` : detail}`
}

function completedAction(name: string): string {
  switch (name) {
    case 'bash': return t("运行了命令")
    case 'read': case 'read_file': return t("读取了文件")
    case 'edit': case 'edit_file': case 'write': case 'write_file': return t("修改了文件")
    case 'run_code': return t("运行了代码")
    default: return responseToolLabel(name)
  }
}

function phaseSummary(entries: readonly PhaseEntry[], workspace?: string): string {
  const tools = entries.flatMap(entry => entry.kind === 'tool' ? [entry.item] : [])
  if (!tools.length) return t("已思考")
  if (tools.length === 1) {
    const tool = tools[0]!
    const action = tool.status === 'ok' ? completedAction(tool.name) : responseToolLabel(tool.name)
    const detail = processToolPurpose(tool) ?? processToolFile(tool, workspace) ?? firstCommandLine(tool)
    return activityWithDetail(action, detail)
  }
  const successes = new Set(tools.filter(tool => tool.status === 'ok').map(tool => completedAction(tool.name)))
  const actions = successes.size > 0 ? successes : new Set(tools.map(tool => responseToolLabel(tool.name)))
  return [...actions].slice(0, 3).join(t("、"))
}

export function ResponseToolFiles({file, artifacts, onOpenFile, onOpenArtifact}: {
  file?: string | undefined
  artifacts?: readonly Artifact[] | undefined
  onOpenFile?: ((path: string) => void) | undefined
  onOpenArtifact?: ((path: string) => void) | undefined
}) {
  const outputs = onOpenArtifact ? artifacts?.filter(item => item.exists !== false && item.path !== file) : undefined
  if (!(file && onOpenFile) && !outputs?.length) return null
  return <div className="response-tool-files">
    <span className="response-row-separator" aria-hidden="true">·</span>
    {file && onOpenFile ? <Button variant="text" size="inline" onClick={() => onOpenFile(file)}>{file}</Button> : null}
    {outputs?.map(item => <Button key={item.path} variant="text" size="inline" onClick={() => onOpenArtifact?.(item.path)}>{item.path}</Button>)}
  </div>
}

const ResponseClock = memo(function ResponseClock({timing, active, animated, children}: {
  timing: NonNullable<ResponseProcess['timing']>
  active: boolean
  animated: boolean
  children?: ReactNode
}) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active, timing.startedAt])

  const end = active ? now : timing.endedAt
  if (end === undefined) return null
  const elapsed = Math.max(0, end - timing.startedAt)
  const display = formatDuration(active ? Math.floor(elapsed / 1000) * 1000 : elapsed)
  const label = active ? tf("本轮用时 {0}", display) : tf("总用时 {0}", display)
  // A completed thought keeps its circuit animation, but the clock is stopped.
  return <div className="response-process-clock" data-active={String(active && animated)} data-inline={Boolean(children)}>
    <BrainCircuitIcon active={animated}/>
    {children}
    <span className="response-elapsed" title={label}>{children ? (active && elapsed < 1000 ? null : display) : label}</span>
  </div>
})

type ToolRenderer = (item: Extract<TranscriptItem, {type: 'tool'}>) => ReactNode

function ProcessStatus({waiting = false, stopped = false, failed = 0, failedRun = false}: {
  waiting?: boolean; stopped?: boolean; failed?: number; failedRun?: boolean
}) {
  return <>
    {waiting ? <span className="response-process-waiting">{t("等待确认")}</span> : null}
    {stopped ? <span>{t("已停止")}</span> : null}
    {failed > 0 ? <span className="response-process-failed">{tf("{0} 条失败", failed)}</span>
      : failedRun ? <span className="response-process-failed">{t("执行遇到问题")}</span> : null}
  </>
}

function ProcessDisclosure({phase = false, open, onToggle, bodyId, title, children}: {
  phase?: boolean; open: boolean; onToggle: () => void; bodyId: string; title: string; children?: ReactNode
}) {
  return <Button variant="ghost" size="inline" className={phase ? "response-phase-head" : "response-process-head"}
    aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
    <span className={`caret${open ? ' open' : ''}`} aria-hidden="true"/>
    <span className="response-process-title" title={title}>{title}</span>
    {children}
  </Button>
}

function ResponsePhase({entries, open, onToggle, renderTool, ongoing, waiting, stopped, failedRun, workspace}: {
  entries: readonly PhaseEntry[]
  open: boolean
  onToggle: () => void
  renderTool: ToolRenderer
  ongoing: boolean
  waiting: boolean
  stopped: boolean
  failedRun: boolean
  workspace?: string | undefined
}) {
  const bodyId = useId()
  const currentNode = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const followsLatest = useRef(true)
  const [awayFromLatest, setAwayFromLatest] = useState(false)
  const current = ongoing ? entries.findLast(entry => entry.kind === 'thought'
    ? entry.active
    : entry.item.status === 'running') : undefined
  const title = current && !stopped
    ? current.kind === 'tool' ? toolActivity(current.item, workspace, waiting) : t("正在思考")
    : phaseSummary(entries, workspace)
  const failed = entries.filter(entry => entry.kind === 'tool' && entry.item.status === 'error' && !entry.item.interrupted).length

  useLayoutEffect(() => {
    if (!open) {
      followsLatest.current = true
      setAwayFromLatest(false)
      return
    }
    const element = list.current
    if (ongoing && element && followsLatest.current) element.scrollTop = element.scrollHeight
  }, [open, ongoing, entries.length])

  const jumpToCurrent = () => {
    const row = currentNode.current
    row?.scrollIntoView?.({ block: 'nearest' })
    row?.querySelector<HTMLElement>('summary, button')?.focus({ preventScroll: true })
  }

  return <div className="response-phase">
    <ProcessDisclosure phase title={title} bodyId={bodyId} open={open} onToggle={onToggle}>
      <ProcessStatus waiting={waiting} stopped={stopped} failed={failed} failedRun={failedRun}/>
    </ProcessDisclosure>
    <div id={bodyId} hidden={!open}>
      {open ? <div className="response-process-body">
        {current && awayFromLatest ? <div className="response-process-jump">
          <Button variant="text" size="inline" onClick={jumpToCurrent}>{t("回到当前步骤")}</Button>
        </div> : null}
        <div className="response-process-list" ref={list} role="region" aria-label={t("过程明细")} tabIndex={0}
          onScroll={event => {
            const element = event.currentTarget
            followsLatest.current = element.scrollHeight - element.clientHeight - element.scrollTop < 8
            setAwayFromLatest(!followsLatest.current)
          }}>
          {entries.map(entry => <div
            className="response-process-entry" aria-current={current === entry ? 'step' : undefined}
            key={entry.kind === 'tool' ? entry.item.id : `thought:${entry.id}`}
            ref={current === entry ? currentNode : undefined}>
            {entry.kind === 'tool' ? renderTool(entry.item)
              : <details className="response-thought" data-thought-id={entry.id} data-source-turn-id={entry.turnId}>
                <summary>
                  <对话描边图标 className="response-row-icon"/>
                  <span className="response-thought-label">{t("思考")}</span>
                  <span className="response-row-separator" aria-hidden="true">·</span>
                  <span className="response-thought-preview">{entry.text}</span>
                </summary>
                <div className="response-thought-text">{entry.text}</div>
              </details>}
          </div>)}
        </div>
      </div> : null}
    </div>
  </div>
}

export function ResponseProcessView({process, open, onToggle, defaultPhaseOpen, revealEntryId, renderTool, renderProgress,
  waitingForPermission = false, stopped = false, workspace}: {
  process: ResponseProcess
  open: boolean
  onToggle: () => void
  defaultPhaseOpen: boolean
  revealEntryId?: string | undefined
  renderProgress?: (id: string, text: string) => ReactNode
  renderTool: ToolRenderer
  waitingForPermission?: boolean
  stopped?: boolean
  workspace?: string | undefined
}) {
  const bodyId = useId()
  const [phaseOverrides, setPhaseOverrides] = useState<Record<string, boolean>>({})
  const waiting = process.awaitingInput || waitingForPermission
  const ended = process.stopped || stopped
  const active = !process.complete
  const sections = responseSections(process.entries)
  const revealedPhase = revealEntryId === undefined ? undefined : sections.find(section =>
    section.kind === 'phase' && section.entries.some(entry =>
      entry.kind === 'tool' ? entry.item.id === revealEntryId : entry.turnId === revealEntryId))?.id
  useEffect(() => {
    if (revealedPhase) setPhaseOverrides(previous => ({ ...previous, [revealedPhase]: true }))
  }, [revealedPhase, revealEntryId])

  const showSections = active || open
  const status = <ProcessStatus waiting={waiting} stopped={ended} failedRun={process.failedRun}/>
  const hasStatus = waiting || ended || process.failedRun
  const showStandaloneStatus = hasStatus && (active ? sections.at(-1)?.kind !== 'phase' : !sections.length)
  if (!sections.length && !hasStatus && !process.timing) return null

  // A plain reply needs just one disclosure, even in standard mode. Keep the
  // same clock and the initial phase's manual choice as the stream grows.
  if (process.timing && !hasStatus && process.entries.every(entry => entry.kind === 'thought')) {
    const thoughts = process.entries
    const expanded = phaseOverrides.initial ?? false
    const title = !active ? (thoughts.length ? t("思考过程") : t("已完成"))
      : process.hasAnswer ? t("正在回复")
      : thoughts.at(-1)?.active ? t("正在思考") : t("等待响应")
    const label = <span className="response-process-title" role="status">{title}</span>
    return <div className="response-process" data-complete={String(process.complete)}>
      <ResponseClock key={$lang.get()} timing={process.timing} active={active} animated={active || thoughts.length > 0}>
        {thoughts.length ? <Button variant="ghost" size="inline"
          className={active ? 'response-phase-head' : 'response-process-head'}
          aria-expanded={expanded} aria-controls={bodyId}
          onClick={() => setPhaseOverrides(previous => ({...previous, initial: !expanded}))}>
          {label}
          <span className={expanded ? 'caret open' : 'caret'} aria-hidden="true"/>
        </Button> : label}
      </ResponseClock>
      {thoughts.length > 0 ? <div id={bodyId} hidden={!expanded} className="response-process-list" tabIndex={0}>
        {expanded && thoughts.map(entry => <div key={entry.id} className="response-thought response-thought-text"
          data-thought-id={entry.id} data-source-turn-id={entry.turnId}>{entry.text}</div>)}
      </div> : null}
    </div>
  }

  return <div className="response-process" data-complete={String(process.complete)}>
    {process.complete && sections.length > 0 ? <ProcessDisclosure title={t("执行过程")} bodyId={bodyId} open={open} onToggle={onToggle}>
      <ProcessStatus waiting={waiting} stopped={ended} failed={process.failed} failedRun={process.failedRun}/>
    </ProcessDisclosure> : null}
    <div id={bodyId} hidden={!showSections} className="response-sections">
      {showSections ? sections.map((section, index) => {
        if (section.kind === 'progress') {
          return <div key={`progress:${section.id}`} className="response-progress" data-turn-id={section.id}>
            {renderProgress?.(section.id, section.text) ?? section.text}
          </div>
        }
        const ongoing = active && index === sections.length - 1
        const phaseOpen = phaseOverrides[section.id] ?? defaultPhaseOpen
        return <ResponsePhase key={section.id} entries={section.entries} renderTool={renderTool} workspace={workspace}
          open={phaseOpen} onToggle={() => setPhaseOverrides(previous => ({ ...previous, [section.id]: !phaseOpen }))}
          ongoing={ongoing} waiting={ongoing && waiting} stopped={ongoing && ended} failedRun={ongoing && process.failedRun}/>
      }) : null}
    </div>
    {showStandaloneStatus ? <div className="response-process-state">{status}</div> : null}
    {process.timing ? <ResponseClock key={$lang.get()} timing={process.timing} active={active} animated={active && !waiting && !ended} /> : null}
  </div>
}
