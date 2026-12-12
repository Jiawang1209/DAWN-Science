import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Artifact } from '../protocol/entities.js'
import type { TranscriptItem } from '../protocol/events.js'
import { processToolFile, type ResponseProcess } from './response-process.js'
import { BrainCircuitIcon } from './brain-circuit.js'
import { 对话描边图标, 文本文件图标, 终端图标, 铅笔图标 } from './icons.js'
import { ServiceMark } from './service-mark.js'
import { Button } from './primitives.js'
import { formatDuration } from './format.js'
import { t, tf } from './i18n/index.js'

export function ResponseIdentity({provider,label,model}: {provider?: string | undefined; label: string; model?: string | undefined}) {
  return <div className="response-identity"><ServiceMark provider={provider} label={label}/><span className="response-provider">{label}</span>{model ? <span className="response-model">{model}</span> : null}</div>
}

export function responseToolLabel(name: string): string {
  switch (name) {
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

function toolActivity(item: Extract<TranscriptItem, {type: 'tool'}>, workspace?: string): string {
  const file = processToolFile(item, workspace)
  const args = item.input && typeof item.input === 'object' ? item.input as Record<string, unknown> : undefined
  const command = typeof args?.command === 'string' ? args.command.trim().split(/\r?\n/, 1)[0] : undefined
  if (file && command && /^Rscript\s/.test(command) && /\.r$/i.test(file)) {
    return tf("正在运行 R 脚本 · {0}", file)
  }
  const action = item.name === 'bash' ? t("正在运行命令")
    : item.name === 'read' || item.name === 'read_file' ? t("正在读取文件")
    : tf("正在执行 · {0}", responseToolLabel(item.name))
  const detail = file ?? command
  return detail ? `${action} · ${detail.slice(0, 160)}${detail.length > 160 ? '…' : ''}` : action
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

function ResponseClock({timing, active, animated}: {
  timing: NonNullable<ResponseProcess['timing']>
  active: boolean
  animated: boolean
}) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])

  const end = active ? now : timing.endedAt
  if (end === undefined) return null
  const display = formatDuration(Math.max(0, end - timing.startedAt))
  return <div className="response-process-clock" data-active={String(animated)}>
    <BrainCircuitIcon active={animated}/>
    <span>{active ? tf("本轮用时 {0}", display) : tf("总用时 {0}", display)}</span>
  </div>
}

export function ResponseProcessView({process, open, onToggle, renderTool, waitingForPermission = false, stopped = false, workspace}: {
  process: ResponseProcess
  open: boolean
  onToggle: () => void
  renderTool: (item: Extract<TranscriptItem, {type: 'tool'}>) => ReactNode
  waitingForPermission?: boolean
  stopped?: boolean
  workspace?: string | undefined
}) {
  const bodyId = useId()
  const currentNode = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const followsLatest = useRef(true)
  const [awayFromLatest, setAwayFromLatest] = useState(false)
  useLayoutEffect(() => {
    if (!open) {
      followsLatest.current = true
      setAwayFromLatest(false)
    }
    const element = list.current
    if (element && followsLatest.current) element.scrollTop = element.scrollHeight
  }, [open, process.entries.length])
  const waiting = process.awaitingInput || waitingForPermission
  const ended = process.stopped || stopped
  const stoppedLabel = t("已停止")
  const active = !process.complete
  const current = active && process.entries.findLast(entry => entry.kind === 'thought'
    ? entry.active
    : entry.kind === 'tool' && entry.item.status === 'running')
  const title = !waiting && !ended && current
    ? current.kind === 'tool' ? toolActivity(current.item, workspace) : t("正在思考")
    : t("执行过程")

  const showHeader = process.entries.length > 0 || waiting || ended || process.failedRun
  const jumpToCurrent = () => {
    const row = currentNode.current
    row?.scrollIntoView?.({ block: 'nearest' })
    row?.querySelector<HTMLElement>('summary, button')?.focus({ preventScroll: true })
  }

  if (!showHeader && !process.timing) return null
  return <div className="response-process" data-complete={String(process.complete)}>
    {showHeader ? <>
      <Button variant="ghost" size="inline" className="response-process-head"
        aria-expanded={process.entries.length ? open : undefined}
        aria-controls={process.entries.length ? bodyId : undefined}
        disabled={!process.entries.length} onClick={onToggle}>
        {process.entries.length ? <span className={`caret${open ? ' open' : ''}`} aria-hidden="true"/> : null}
        <span className="response-process-title" title={title}>{title}</span>
        {waiting ? <span className="response-process-waiting"> · {t("等待确认")}</span> : null}
        {ended ? <span> · {stoppedLabel}</span> : null}
        {process.failed > 0 ? <span className="response-process-failed"> · {tf("{0} 条失败", process.failed)}</span>
          : process.failedRun ? <span className="response-process-failed"> · {t("执行遇到问题")}</span> : null}
      </Button>
      {process.entries.length ? <div id={bodyId} hidden={!open}>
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
            {process.entries.map(entry => <div
              className="response-process-entry" aria-current={current === entry ? 'step' : undefined}
              key={entry.kind === 'tool' ? entry.item.id : `${entry.kind}:${entry.id}`}
              ref={current === entry ? currentNode : undefined}>
              {entry.kind === 'tool' ? renderTool(entry.item)
                : entry.kind === 'progress' ? <p className="response-progress" data-turn-id={entry.id}>{entry.text}</p>
                : <details className="response-thought" data-thought-id={entry.id} data-source-turn-id={entry.turnId}>
                  <summary>
                    <对话描边图标 className="response-row-icon"/>
                    <span>{t("思考")}</span>
                    <span className="response-row-separator" aria-hidden="true">·</span>
                    <span className="response-thought-preview">{entry.text}</span>
                  </summary>
                  <div className="response-thought-text">{entry.text}</div>
                </details>}
            </div>)}
          </div>
        </div> : null}
      </div> : null}
    </> : null}
    {process.timing ? <ResponseClock timing={process.timing} active={active} animated={active && !waiting && !ended} /> : null}
  </div>
}
