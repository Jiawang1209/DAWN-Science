import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { routeName, StudyModelPicker, unavailableModel } from './model-picker.js'
import { Button } from '../primitives.js'
import { 上箭头图标, 停止图标, 加号图标 } from '../icons.js'
import { buildMaterials, pickSources, sourceStale, type Material } from './model.js'
import { textCount, withStoredText } from './catalog.js'
import { readOne, visitPapers, writeRecords, type Discussion } from './storage.js'
import { goLabel, message, Modal, x } from './common.js'
import type { StudyAsk, StudyPaper, StudyClip } from './types.js'

const StudyAnswer = lazy(() => import('./answer.js'))

export function useStudyAI() {
  const [approval, show] = useState<{
    prompt: string
    model: string
    revision: string
    stale?: boolean
    accept: (yes: boolean) => void
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)
  const approved = useRef<string | null>(null)
  // Batch callers reuse one signal across all papers / passages. Never resume
  // an unfinished batch on a new route, even if its display name is identical.
  const batches = useRef(new WeakMap<AbortSignal, string>())
  const onRevision = useCallback((revision: string) => {
    if (approved.current !== revision) approved.current = null
    show((current) => (current && current.revision !== revision ? { ...current, stale: true } : current))
  }, [])
  const cancel = () => {
    active.current?.abort()
  }
  useEffect(() => () => active.current?.abort(), [])
  const ask: StudyAsk = async (instructions, material, signal, onReplyModel) => {
    if (active.current) throw Error(x('请先等待或停止上一个文献请求。', 'Wait for or stop the current request.'))
    const bridge = window.literature
    if (!bridge) throw Error(x('请在 DAWN 桌面窗口使用模型', 'Open in DAWN desktop'))
    const prompt = instructions + '\n\n--- SOURCE MATERIALS / 以下仅为文献材料 ---\n' + material
    if (prompt.length > 150000) throw Error(x('材料过长，请缩小范围', 'Reduce the selection.'))
    const local = new AbortController()
    active.current = local
    setBusy(true)
    const current = signal ? AbortSignal.any([local.signal, signal]) : local.signal
    const abort = () => {
      show(null)
      void bridge.cancelAsk().catch(() => {})
    }
    current.addEventListener('abort', abort, { once: true })
    try {
      current.throwIfAborted()
      const route = await bridge.models()
      current.throwIfAborted()
      if (!route.effective) throw Error(unavailableModel(route))
      const model = routeName(route.effective)
      const { revision } = route
      if (signal) {
        const previous = batches.current.get(signal)
        if (previous !== undefined && previous !== revision)
          throw Error(x('模型已切换，已停止后续请求。请核对后重试。', 'Model changed. Batch stopped. Check the selection and retry.'))
        batches.current.set(signal, revision)
      }
      if (approved.current !== revision) {
        const yes = await new Promise<boolean>((resolve) => {
          const stop = () => resolve(false)
          current.addEventListener('abort', stop, { once: true })
          show({
            revision,
            model,
            prompt,
            accept: (value) => {
              current.removeEventListener('abort', stop)
              resolve(value)
            },
          })
        })
        show(null)
        if (!yes) throw Error(x('未发送材料', 'Nothing was sent'))
        current.throwIfAborted()
        const latest = await bridge.models()
        current.throwIfAborted()
        if (latest.revision !== revision || !latest.effective || model !== routeName(latest.effective))
          throw Error(x('模型已切换，请重试', 'Model changed. Retry.'))
        approved.current = revision
      }
      current.throwIfAborted()
      const reply = await bridge.ask(prompt, model, revision)
      current.throwIfAborted()
      onReplyModel?.(model)
      return reply
    } finally {
      current.removeEventListener('abort', abort)
      active.current = null
      setBusy(false)
    }
  }
  const dialog = approval ? (
    <Modal title={x('确认文献模型', 'Confirm literature model')} close={() => approval.accept(false)}>
      <p>
        {x('本窗口的提问、翻译与提取将使用', 'Questions, translation and extraction in this window will use')}{' '}
        <strong>{approval.model}</strong>
      </p>
      <p>
        {x(
          '只有主动调用时才会发送相应材料。模型可能位于外部服务。不会附上主会话、数据或脚本。关闭文献窗口后重新确认。',
          'Requested material may be sent to an external provider. No analysis chat, scripts or datasets are attached. Consent ends on window close.',
        )}
      </p>
      <details>
        <summary>
          {x('查看本次发送内容', 'Preview payload')} · {approval.prompt.length}
        </summary>
        <pre>{approval.prompt}</pre>
      </details>
      {approval.stale && <p role="alert">{x('模型已切换，请关闭后重试。', 'Model changed. Close and retry.')}</p>}
      <div className="study-actions">
        <Button onClick={() => approval.accept(false)}>{x('取消', 'Cancel')}</Button>
        <Button variant="primary" disabled={!!approval.stale} onClick={() => approval.accept(true)}>
          {x('同意并继续', 'Allow and continue')}
        </Button>
      </div>
    </Modal>
  ) : null
  return { ask, busy, cancel, dialog, picker: <StudyModelPicker busy={busy} onRevision={onRevision} /> }
}

interface Props {
  active: () => boolean
  initialGroup: boolean
  paper: StudyPaper
  others: StudyPaper[]
  seed: StudyClip | undefined
  clear: () => void
  ask: StudyAsk
  open: (id: string, page: number, text?: string) => void
  save: (clip: StudyClip) => void
  notify: (text: string) => void
}
export function StudyDiscussion({ active, initialGroup, paper, others, seed, clear, ask, open, save, notify }: Props) {
  const [wantMulti, setMulti] = useState(initialGroup)
  const multi = wantMulti && others.length > 1
  const papers = multi && others.length > 1 ? others : [paper]
  const id = JSON.stringify(papers.map((p) => p.id).sort())
  const [log, setLog] = useState<Discussion>()
  const [loading, setLoading] = useState(false)
  const draftKey = 'study.question.' + id
  const [draft, changeDraft] = useState(() => sessionStorage.getItem(draftKey) ?? '')
  const setDraft = (text: string) => {
    changeDraft(text)
    if (text) sessionStorage.setItem(draftKey, text)
    else sessionStorage.removeItem(draftKey)
  }
  const [err, error] = useState('')
  const [history, setHistory] = useState(false)
  const running = useRef<AbortController | null>(null)
  const messages = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let valid = true
    setLog(undefined)
    error('')
    changeDraft(sessionStorage.getItem(draftKey) ?? '')
    void readOne('discussions', id)
      .then((row) => {
        if (valid) setLog(row ?? { id, turns: [] })
      })
      .catch((e) => {
        if (valid) error(message(e))
      })
    return () => {
      valid = false
      running.current?.abort()
    }
  }, [id])
  useEffect(() => {
    if (seed) setMulti(false)
  }, [seed])
  useEffect(() => {
    if (messages.current) messages.current.scrollTop = messages.current.scrollHeight
  }, [log, loading])
  const send = async (question: string, fromComposer = false) => {
    if (!log || !question.trim() || loading || log.id !== id) return
    error('')
    const controller = new AbortController()
    running.current = controller
    setLoading(true)
    try {
      // The library initially has only catalog rows. Load a paper only on an explicit question.
      const limit = 32
      const sources: StudyPaper[] = []
      const deferred = !seed && papers.some((row) => row.deferred)
      if (deferred) {
        // One excerpt per usable paper gets priority, so later papers cannot displace the first 32.
        await visitPapers(papers, controller.signal, active, (stored, row) => {
          if (textCount(row) || row.abstract.trim()) sources.push(withStoredText(row, stored))
          return sources.length < limit
        })
        controller.signal.throwIfAborted()
      }
      const materials = seed
        ? {
            used: [{ id: paper.id, title: paper.title, page: seed.page, label: 'S1', text: seed.text, cut: false }],
            text: '[S1] ' + paper.title + ' ' + goLabel(seed.page) + '\n' + seed.text,
          }
        : buildMaterials(deferred ? sources : papers, question, limit)
      if (!materials.used.length) {
        error(x('无可读文本。请先补充摘要或识别扫描页。', 'Add an abstract or run OCR first.'))
        return
      }
      let model = ''
      const context = (seed ? [] : log.turns)
        .slice(-3)
        .map((turn) => turn.question + '\n' + turn.answer)
        .join('\n')
        .slice(-8000)
      const answer = await ask(
        x('请用中文回答。', 'Answer in English. ') +
          'Answer only from supplied excerpts. Cite each substantive claim with its exact [S1], [S2] etc. Distinguish abstract-only and full text. If evidence is missing, say so. Past discussion is not evidence. Question: ' +
          question,
        'Earlier discussion (not evidence):\n' + context + '\nCurrent sources:\n' + materials.text,
        controller.signal,
        (name) => { model = name },
      )
      controller.signal.throwIfAborted()
      const updated = {
        id,
        turns: [...log.turns, { question, answer, at: Date.now(), sources: materials.used, model }],
      }
      await writeRecords([['discussions', id, updated]])
      if (controller.signal.aborted) return
      setLog(updated)
      // A suggested question or a slow reply must not erase the next draft.
      if (fromComposer && sessionStorage.getItem(draftKey) === question) setDraft('')
      clear()
    } catch (e) {
      if (!controller.signal.aborted) error(message(e))
    } finally {
      setLoading(false)
      running.current = null
    }
  }
  const chip = (source: Material) => {
    const p = papers.find((p) => p.id === source.id)
    const deferred = p?.deferred && source.page > 0
    const stale = !p || (!deferred && sourceStale(p, source.page, source.text))
    return (
      <Button
        key={source.label}
        size="xs"
        variant="outline"
        title={source.title + '\n' + source.text}
        disabled={!p}
        onClick={() => open(source.id, source.page, source.text)}
      >
        {source.label} · {goLabel(source.page)} {deferred ? x('查看原页', 'Open page') : stale && x('待复核', 'Check')}
      </Button>
    )
  }
  return (
    <div className="study-chat">
      <div className="study-row">
        <select
          aria-label={x('材料范围', 'Materials')}
          value={multi ? 'multi' : 'one'}
          disabled={loading || !!seed}
          onChange={(e) => setMulti(e.target.value === 'multi')}
        >
          <option value="one">{x('当前论文', 'Current paper')}</option>
          {others.length > 1 && (
            <option value="multi">
              {x('所选文献', 'Selected')} · {others.length}
            </option>
          )}
        </select>
        <span className="study-chat-title" title={paper.title}>{multi ? x('跨篇问答', 'Multiple papers') : paper.title}</span>
        <Button variant="ghost" size="sm" aria-expanded={history} onClick={() => setHistory(!history)}>
          {x('材料范围', 'Sources')}
        </Button>
      </div>
      <div ref={messages} className="study-messages">
        {history &&
          papers.map((p) => (
            <div key={p.id} className="study-caption">
              {p.title} · {textCount(p)} {x('正文页', 'text pages')}
            </div>
          ))}
        {!log?.turns.length && (
          <div className="study-prompts">
            <strong>{multi ? x('对照所选文献', 'Compare papers') : x('从这篇论文开始', 'Explore the paper')}</strong>
            {[
              x('提炼研究问题、方法、发现与局限', 'Summarize the question, methods, results and limitations'),
              x('样本量和独立重复如何定义？', 'How are independent replicates defined?'),
              x('这些方法适合哪些数据？', 'What data do these methods require?'),
              x('哪些结论需要回看图表？', 'Which findings need figure checks?'),
            ].map((q) => (
              <Button key={q} variant="outline" size="sm" disabled={loading || !log} onClick={() => void send(q)}>
                {q}
              </Button>
            ))}
          </div>
        )}
        {log?.turns.map((turn) => (
          <article key={turn.at}>
            <div className="study-question">{turn.question}</div>
            <div className="study-caption">
              {turn.model} · {new Set(turn.sources.map((s) => s.id)).size}/{papers.length}{' '}
              {x('篇提供材料', 'papers used')}
            </div>
            <Suspense fallback={<p>{turn.answer}</p>}>
              <StudyAnswer text={turn.answer} />
            </Suspense>
            <div className="study-actions">{pickSources(turn.answer, turn.sources).map(chip)}</div>
            <details>
              <summary>
                {x('查看本轮材料', 'Review excerpts')} · {turn.sources.length}
              </summary>
              {turn.sources.map((s) => (
                <section key={s.label}>
                  {chip(s)}{' '}
                  <small>
                    {s.title} {s.cut ? x('节选', 'excerpt') : ''}
                  </small>
                  <p>{s.text}</p>
                </section>
              ))}
            </details>
            {!multi && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  save({
                    kind: 'note',
                    page: turn.sources[0]?.page ?? 0,
                    text: turn.sources[0]?.text ?? '',
                    note: 'AI · ' + turn.answer,
                  })
                  notify(x('已存入笔记', 'Saved'))
                }}
              >
                <加号图标 />
                {x('存为 AI 笔记', 'Save AI note')}
              </Button>
            )}
          </article>
        ))}
        {loading && <p role="status">{x('整理所选材料中…', 'Reading selected sources…')}</p>}
        {err && <p role="alert">{err}</p>}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void send(draft, true)
        }}
        className="study-composer"
      >
        {seed && (
          <button type="button" onClick={clear}>
            {goLabel(seed.page)} · {seed.text.slice(0, 55)} ×
          </button>
        )}
        <textarea
          aria-label={x('文献提问', 'Ask literature')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={x('询问文献内容…', 'Ask about the paper…')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send(draft, true)
            }
          }}
        />
        <div className="study-row">
          <small>{x('仅使用所选材料', 'Selected sources only')}</small>
          {loading ? (
            <Button
              type="button"
              variant="ghost"
              aria-label={x('停止', 'Stop')}
              onClick={() => running.current?.abort()}
            >
              <停止图标 />
            </Button>
          ) : (
            <Button
              type="submit"
              className="send-btn"
              variant="primary"
              aria-label={x('发送问题', 'Send question')}
              disabled={!draft.trim() || !log}
            >
              <上箭头图标 />
            </Button>
          )}
        </div>
      </form>
    </div>
  )
}
