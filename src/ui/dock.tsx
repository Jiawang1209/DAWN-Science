import type { SelectionQuote } from '../protocol/selection-quotes.js'
import { TerminalConversationActions } from './terminal-conversation-actions.js'
import type { TerminalSearchRequest } from './terminal-keys.js'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { WorkbenchClient } from './client.js'
/**
 * 原生终端工作区。对话视图中占满主区，只显示一份 xterm；
 * 原对话隐藏并保留草稿，返回时恢复。输入 dawn 启动 CLI Agent，
 * /exit 回到原 Shell。标签、项目归属和 PTY 生命周期仍由 App 管理。
 */
import { useStore } from "@nanostores/react"
import { Button } from "./primitives.js"
import { TerminalImageShell } from './terminal-images.js'
import type { TerminalAgentState } from '../protocol/terminal.js'
import { TerminalPane } from "./terminal.js"
import { $dockChunks } from "./state/index.js"
import type { SessionSummary } from "../protocol/index.js"

import { t, tf } from "./i18n/index.js"
import { SessionMenu } from './session-menu-items.js'
import type { RemoteConnection } from '../protocol/index.js'
import { 终端图标, 加号图标, 返回图标, 服务器描边图标, 加号描边图标, 终端描边图标, 下拉图标 } from './icons.js'
import { TerminalPermissionControl } from './terminal-permissions.js'
type SSHMenu = {
  connections: readonly RemoteConnection[]
  busy: boolean
  picker: React.RefObject<((name: string) => void) | null>
  open: (id: string) => void
  add: () => void
  local: () => void
}

function TerminalServers({ servers }: { servers: SSHMenu }) {
  const button = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const [position, place] = useState<{ top: number; left: number }>()
  const [query, setQuery] = useState('')
  const open = useCallback((name: string, origin: Element | null = document.activeElement) => {
    const rect = button.current?.getBoundingClientRect()
    if (!rect || button.current?.disabled) return
    returnFocus.current = origin instanceof HTMLElement ? origin : button.current
    setQuery(name)
    place({ top: rect.bottom + 4, left: rect.left })
  }, [])
  useEffect(() => {
    servers.picker.current = open
    return () => { servers.picker.current = null }
  }, [servers.picker, open])
  const matches = servers.connections.filter(c => c.label === query || c.host === query || c.username + '@' + c.host === query)
  const visible = matches.length ? matches : servers.connections
  const close = () => place(undefined)
  return <>
    <Button ref={button} className="terminal-ssh-trigger" variant="ghost" size="sm" disabled={servers.busy}
      aria-haspopup="menu" aria-expanded={!!position} aria-label={t("连接服务器")}
      onClick={() => open('', button.current)}>
      <服务器描边图标 />{servers.busy ? t("连接中") : "SSH"}<下拉图标 className="ssh-chevron" />
    </Button>
    {position && <SessionMenu label={t("连接服务器")} position={position} onClose={close}
      focusFirst={!query || matches.length > 0}
      restoreFocus={() => (returnFocus.current?.isConnected ? returnFocus.current : button.current)?.focus()}>
      <div className="terminal-servers" onPointerMove={event => {
        // Keep the keyboard target on the row the pointer highlights.
        const row = (event.target as Element).closest<HTMLButtonElement>('[role="menuitem"]')
        if (row && !row.disabled && row !== document.activeElement) row.focus({preventScroll: true})
      }}>
        {query && !matches.length && <p>{t("未找到同名服务器，请选择或添加。")}</p>}
        {visible.map(c => {
          const address = c.username + '@' + c.host + ':' + c.port
          const state = c.state.kind
          const status = state === 'ready' ? t("已连接") : state === 'connecting' ? t("连接中")
            : state === 'disconnected' ? t("连接中断") : t("未连接")
          return <Button key={c.id} variant="ghost" size="list-item" role="menuitem"
            disabled={state === 'connecting'} onClick={() => { close(); servers.open(c.id) }}>
            <span className="ssh-item-icon"><服务器描边图标 /></span>
            <span className="ssh-host-details">
              <span className="ssh-host-name" title={c.label}>{c.label}</span>
              <span className="ssh-state" data-state={state}>{status}</span>
              <small title={address}>{address}</small>
            </span>
          </Button>
        })}
        <Button variant="ghost" size="menu-row" role="menuitem" onClick={() => { close(); servers.add() }}>
          <span className="ssh-item-icon"><加号描边图标 /></span>{t("添加服务器")}
        </Button>
        <Button variant="ghost" size="menu-row" role="menuitem" onClick={() => { close(); servers.local() }}>
          <span className="ssh-item-icon"><终端描边图标 /></span>{t("新建本地终端")}
        </Button>
      </div>
    </SessionMenu>}
  </>
}

function RemoteLocation({ label, cwd }: { label: string; cwd: string }) {
  const full = useRef<HTMLSpanElement>(null)
  const [compact, setCompact] = useState(false)
  const location = `${label}:${cwd}`
  useLayoutEffect(() => {
    const node = full.current!
    const measure = () => setCompact(node.scrollWidth > node.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [location])
  // Keep the full text in layout so shortening it cannot trigger a resize loop.
  return <span className="dock-cwd dock-remote" title={location}>
    <span ref={full} style={{ visibility: compact ? 'hidden' : 'visible' }}>{location}</span>
    {compact && <span><span className="dock-host">{label}</span>:{cwd.replace(/\/+$/, '').replace(/^\/.+\//, '…/') || '/'}</span>}
  </span>
}

export function TerminalDock({
  servers,
  client,
  onSelectionSideAsk,
  onSelectionConversation,
  terminals,
  currentId,
  workspace,
  canOpen,
  onPick,
  onNew,
  onClose,
  onCloseDock,
  onInput,
  onResize,
  fullPage = false,
  returning = false,
}: {
  servers?: SSHMenu | undefined
  client?: Pick<WorkbenchClient, 'get'> | undefined
  onSelectionSideAsk?: ((quote: SelectionQuote) => void | Promise<void>) | undefined
  onSelectionConversation?: ((quote: SelectionQuote, sessionId: string) => void | Promise<void>) | undefined
  /** 这个项目里活着的终端会话 */
  terminals: readonly SessionSummary[]
  currentId: string | undefined
  /** 新终端会开在哪。**摆出来**——不摆的话「它到底在哪个目录」只能靠 pwd 猜 */
  workspace?: string | undefined
  /** 能不能开新的。没有项目时不能——**给一个点了必然失败的按钮更坏** */
  canOpen: boolean
  onPick: (sessionId: string) => void
  onNew: () => void
  onClose: (sessionId: string) => void
  onCloseDock: () => void
  onInput: (data: string) => void
  onResize?: ((cols: number, rows: number) => void) | undefined
  returning?: boolean | undefined
  fullPage?: boolean | undefined
}) {
  const chunks = useStore($dockChunks)
  const returnTip = useId()
  const [search, setSearch] = useState<{ terminalId: string; request: TerminalSearchRequest }>()
  const requestSearch = (kind: TerminalSearchRequest['kind']) => { if (currentId) setSearch(old => ({ terminalId: currentId, request: { sequence: (old?.request.sequence ?? 0) + 1, kind } })) }
  useEffect(() => { setSearch(undefined) }, [currentId])
  const searchRequest = search && search.terminalId === currentId ? search.request : undefined
  const [agentState, setAgentState] = useState<{ terminalId: string; state: TerminalAgentState }>()
  const reportState = useCallback((state: TerminalAgentState) => { if (currentId) setAgentState({ terminalId: currentId, state }) }, [currentId])
  const currentTerminal = terminals.find(x => x.sessionId === currentId)
  const tabStrip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    tabStrip.current?.querySelector('.current')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [currentId])
  const exited = currentTerminal?.state === 'exited'
  const remote = (agentState && agentState.terminalId === currentId ? agentState.state.remote : undefined) ?? currentTerminal?.remote
  const location = remote ? `${remote.label}:${remote.cwd}` : workspace

  return (
    <section className={`dock${fullPage ? " terminal-workspace" : ""}`} aria-label={t("终端")}>
      <div className="dock-tabs">
        <span className="dock-title"><终端图标 />{t("终端")}</span>
        <div className="dock-terminal-tabs" ref={tabStrip}>
        {terminals.map((台, i) => (
          <span key={台.sessionId} className={`dock-tab${台.sessionId === currentId ? " current" : ""}`}>
            <Button
              variant="ghost"
              size="inline"
              aria-current={台.sessionId === currentId}
              onClick={() => onPick(台.sessionId)}
            >
              {/* 终端没有标题可言，**给它一个稳定的序号**比显示一串 id 强 */}
              {fullPage && 台.remote && <服务器描边图标 className="terminal-server-icon" />}
              {台.remote ? <span className="terminal-server-label" title={台.remote.label}>{台.remote.label}</span> : tf("终端 {0}", i + 1)}
              {台.state === "exited" ? <span className="hint"> {t("已结束")}</span> : null}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={tf("关闭终端 {0}", i + 1)}
              onClick={() => onClose(台.sessionId)}
            >
              ×
            </Button>
          </span>
        ))}
        </div>
        <Button variant="ghost" size="icon" disabled={!canOpen} onClick={onNew} aria-label={t("＋ 新开一个")}><加号图标 /></Button>
        {servers && canOpen && <TerminalServers servers={servers} />}
        <span className="spacer" />
        {/* **路径要摆出来**：终端开在哪个目录，是它唯一会让人猜错的事 */}
        {fullPage && remote ? <RemoteLocation label={remote.label} cwd={remote.cwd} />
          : location && <span className="dock-cwd" title={location}>
            {fullPage ? location.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || location : location}
          </span>}
        {currentId ? <TerminalConversationActions key={`terminal-actions:${currentId}`} client={client} terminalId={currentId}
          sessionId={agentState?.terminalId === currentId ? agentState.state.sessionId : undefined} onFind={() => requestSearch('content')} /> : null}
        {client && !exited && currentId && agentState?.terminalId === currentId && agentState.state.mode === 'dawn' && agentState.state.sessionId
          ? <TerminalPermissionControl key={`terminal-permission:${currentId}:${agentState.state.sessionId}`} client={client} sessionId={agentState.state.sessionId} /> : null}
        {client && currentId ? <TerminalModeSwitch key={currentId} client={client} terminalId={currentId} exited={exited} onState={reportState} /> : null}
        {fullPage ? <span className="conv-action-tip-wrap terminal-return">
          <Button variant="outline" size="icon" className="terminal-return-button" disabled={returning} aria-busy={returning} onClick={onCloseDock}
            aria-label={t("返回会话")} aria-describedby={returnTip}>
            <返回图标 />
          </Button>
          <span id={returnTip} role="tooltip" className="conv-action-tip">{t("返回会话")}</span>
        </span> : <Button variant="ghost" size="sm" onClick={onCloseDock}>{t("收起面板")}</Button>}
      </div>

      <div className="dock-content">
        {!canOpen ? (
          /**
           * **只有「配置里没有终端 agent」这一种情况开不了**（2026-08-11）。
           *
           * 「没有打开项目」不再是拦路的理由——那时终端开在家目录
           * （作者：*「如果没有选择的话，那么终端就在家目录下」*）。
           */
          /**
            * **旁边那颗按钮摘掉了**（T4，2026-08-13）。
            *
            * 它接的是「选个目录建项目」——**而这条消息说的是配置里没有
            * pty agent，选目录解决不了它**。上面那段注释自己都写着
            * 「『没有打开项目』不再是拦路的理由」，按钮却留到了今天。
            *
            * 一个解决不了所述问题的入口，比没有更坏：人会按下去，
            * 然后发现终端还是开不了，而且不知道为什么。
            * **这里只说事实，不给假出路。**
            */
          <p className="empty">{t("配置里没有 kind: pty 的 agent，开不了终端。")}</p>
        ) : currentId ? (
          <>
            <div className="dock-shell">
              {client ? <TerminalImageShell searchRequest={searchRequest} key={currentId} client={client} terminalId={currentId} onSelectionSideAsk={onSelectionSideAsk} onSelectionConversation={onSelectionConversation}
                state={!exited && agentState?.terminalId === currentId ? agentState.state : { mode: 'normal' }} chunks={chunks} onInput={data => { if (!exited) onInput(data) }} onResize={onResize} />
                : <TerminalPane searchRequest={searchRequest} key={currentId} chunks={chunks} onInput={exited ? undefined : onInput} onResize={onResize} />}
            </div>
          </>
        ) : (
          <p className="empty">{t("还没有终端。点「＋ 新开一个」，它会开在上面那个目录里。")}</p>
        )}
      </div>
    </section>
  )
}

function TerminalModeSwitch({ client, terminalId, exited, onState }: { client: Pick<WorkbenchClient, 'get'>; terminalId: string; exited: boolean; onState: (state: TerminalAgentState) => void }) {
  const [mode, setMode] = useState<'normal' | 'dawn' | 'starting' | 'stopping'>()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [readError, setReadError] = useState('')
  const observed = useRef<TerminalAgentState['mode'] | undefined>(undefined)
  const report = useRef(onState); report.current = onState
  const active = useRef(true), mutation = useRef(0)
  useEffect(() => {
    active.current = true
    let reading = false
    const read = async () => {
      if (reading) return
      reading = true
      const revision = mutation.current
      try {
        const state = await client.get<TerminalAgentState>('getTerminalAgentMode', { terminalId })
        if (active.current && revision === mutation.current) {
          setReadError('')
          if (observed.current !== state.mode) setError('')
          observed.current = state.mode; setMode(state.mode); report.current(state)
        }
      } catch (e) { if (active.current && revision === mutation.current) setReadError(e instanceof Error ? e.message : String(e)) }
      finally { reading = false }
    }
    void read()
    const timer = setInterval(() => { void read() }, 500)
    return () => { active.current = false; clearInterval(timer) }
  }, [client, terminalId])
  const switchMode = async (next: 'dawn' | 'normal') => {
    mutation.current++; setBusy(true); setError(''); setReadError(''); report.current({ mode: next === 'dawn' ? 'starting' : 'stopping' })
    try {
      const state = await client.get<TerminalAgentState>('setTerminalAgentMode', { terminalId, mode: next })
      if (active.current) { observed.current = state.mode; setMode(state.mode); report.current(state); document.querySelector<HTMLTextAreaElement>('.dock .xterm-helper-textarea')?.focus() }
    } catch (e) { if (active.current) setError(e instanceof Error ? e.message : String(e)) }
    finally { mutation.current++; if (active.current) setBusy(false) }
  }
  const disabled = exited || busy || mode === undefined || mode === 'starting' || mode === 'stopping'
  return <div className="terminal-mode-switch">
    <div className="terminal-mode-options" role="group" aria-label={t("终端模式")}>
      <Button variant="ghost" size="sm" aria-pressed={mode === 'dawn'} disabled={disabled} onClick={() => void switchMode('dawn')}>{t("DAWN 模式")}</Button>
      <Button variant="ghost" size="sm" aria-pressed={mode === 'normal'} disabled={disabled} onClick={() => void switchMode('normal')}>{t("Normal 模式")}</Button>
    </div>
    {error || readError ? <span className="terminal-switch-error" role="alert">{error || readError}</span> : null}
  </div>
}
