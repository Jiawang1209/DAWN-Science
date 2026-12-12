import { useEffect, useRef, useState, type RefObject } from 'react'
import type { EditorView } from '@codemirror/view'
import type { CodeDocument, CodeEditorStore } from './state/code-editor.js'
import type { DebugResult, DebugInput } from '../protocol/code-assist.js'
import { Button } from './primitives.js'
import { t } from './i18n/index.js'

export function DebugPanel({
  doc,
  store,
  editor,
}: {
  doc: CodeDocument
  store: CodeEditorStore
  editor: RefObject<EditorView | null>
}) {
  const [breaks, setBreaks] = useState<number[]>([])
  const [info, setInfo] = useState<DebugResult>()
  const [active, setActive] = useState(false)
  const job = useRef<string>(''),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const sessionId = doc.scope.sessionId,
    debug = store.debug
  const ready = !!doc.version && !!doc.path && doc.savedText === doc.text
  useEffect(() => {
    setActive(false)
    setInfo(undefined)
    setBreaks([])
    return () => {
      clearTimeout(timer.current)
      const ticket = job.current
      job.current = ''
      if (ticket && sessionId) void debug?.({ action: 'stop', sessionId, ticket }).catch(() => {})
    }
  }, [doc.text, doc.version, doc.path, sessionId, debug])
  async function act(action: DebugInput['action']) {
    if (!sessionId || !debug) return
    clearTimeout(timer.current)
    if (action === 'start') {
      job.current = crypto.randomUUID()
      setActive(true)
    }
    const ticket = job.current
    if (!ticket) return
    if (action === 'stop') {
      job.current = ''
      setActive(false)
      setInfo(undefined)
    } else if (action !== 'state') setInfo(undefined)
    try {
      const r = await debug(
        action === 'start'
          ? { sessionId, ticket, action, version: doc.version!, path: doc.path!, breaks }
          : { sessionId, ticket, action },
      )
      if (job.current !== ticket) {
        if (action === 'start') void debug({ action: 'stop', sessionId, ticket }).catch(() => {})
        return
      }
      setInfo(r)
      if (r.state === 'running' || r.state === 'starting') timer.current = setTimeout(() => void act('state'), 300)
      else if (r.state === 'paused') {
        const f = r.frames[0],
          v = editor.current
        if (f && v && f.path.replaceAll('\\', '/') === doc.path && f.line > 0 && f.line <= v.state.doc.lines)
          v.dispatch({ selection: { anchor: v.state.doc.line(f.line).from }, scrollIntoView: true })
        timer.current = setTimeout(() => void act('state'), 10000)
      } else {
        job.current = ''
        setActive(false)
      }
    } catch (e) {
      if (job.current !== ticket) return
      job.current = ''
      setActive(false)
      setInfo({ state: 'failed', frames: [], locals: [], output: String(e) })
    }
  }
  return (
    <div className="studio-list">
      <span>{ready ? t("将运行磁盘脚本，可能写入文件。关闭面板将停止调试。") : t("请先保存项目内的 Python 文件")}</span>
      <div className="studio-row">
        {!active ? (
          <>
            <Button
              size="sm"
              onClick={() => {
                const s = editor.current?.state
                if (s) {
                  const n = s.doc.lineAt(s.selection.main.head).number
                  setBreaks((b) => (b.includes(n) ? b.filter((l) => l !== n) : [...b, n]))
                }
              }}
            >
              {t("切换当前行断点")}
            </Button>
            <Button
              size="sm"
              disabled={!ready || !debug || !sessionId || doc.running}
              onClick={() => void act('start')}
            >
              {t("启动独立进程")}
            </Button>
          </>
        ) : (
          <>
            {info?.state === 'paused' ? (
              <>
                <Button size="sm" onClick={() => void act('next')}>
                  {t("逐过程")}
                </Button>
                <Button size="sm" onClick={() => void act('stepIn')}>
                  {t("单步进入")}
                </Button>
                <Button size="sm" onClick={() => void act('stepOut')}>
                  {t("跳出函数")}
                </Button>
                <Button size="sm" onClick={() => void act('continue')}>
                  {t("继续调试")}
                </Button>
              </>
            ) : null}
            <Button size="sm" onClick={() => void act('stop')}>
              {t("终止调试")}
            </Button>
          </>
        )}
        <span>
          {breaks.map((n) => '● L' + n).join(' ')} {info?.state}
        </span>
      </div>
      {info ? (
        <pre className="code-object-preview">
          {[
            ...info.frames.map((f) => f.name + ' · ' + f.path + ' L' + f.line),
            ...info.locals.map((v) => v.name + ' = ' + v.value),
            info.output,
          ].join('\n')}
        </pre>
      ) : null}
    </div>
  )
}
