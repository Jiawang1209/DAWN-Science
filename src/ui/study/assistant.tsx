import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { routeName, StudyModelPicker, unavailableModel } from './model-picker.js'
import { Button } from '../primitives.js'
import { StudyComposer, type ComposerTools } from './composer.js'
import type { View } from './navigation.js'
import { StudyTranscript, StudyWelcome, type PendingQuestion } from './conversation.js'
import { citationQuote } from './citation-sources.js'
import { imagePrompt, selectionSources, type QuestionSeed } from './selection-question.js'
import {
  bindCitedCaptions,
  previewCrops,
  visualDiscussion,
  visualInstruction,
  visualName,
  type PaperCrop,
} from './visual-sources.js'
import { pickSources, sourceStale, type Material } from './model.js'
import { discussionSearch } from './discussion-search.js'
import { readOne, writeRecords, type Discussion } from './storage.js'
import { goLabel, message, Modal, x } from './common.js'
import type { StudyAsk, StudyPaper, StudyClip } from './types.js'

import './conversation.css'

function payloadWithImages(prompt: string, crops: PaperCrop[]) {
  return (
    'Attached paper crops in order: ' +
    crops.map((c, i) => i + 1 + ' = [' + c.label + ']').join(', ') +
    '. Inspect these crops directly, and cite the matching ID.\n' +
    prompt
  )
}

export function useStudyAI(hideComposer = false) {
  const [approval, show] = useState<{
    prompt: string
    model: string
    revision: string
    stale?: boolean
    crops: PaperCrop[]
    include: boolean
    requireCrop: boolean
    accept: (yes: boolean, attach?: boolean) => void
  } | null>(null)
  const [modelSlot, mountModel] = useState<HTMLSpanElement | null>(null)
  const [requestKind, setRequestKind] = useState<'question' | 'task' | null>(null)
  const busy = requestKind !== null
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
  const request = async (
    kind: 'question' | 'task',
    instructions: string,
    material: string,
    signal?: AbortSignal,
    crops: PaperCrop[] = [],
    requireCrop = false,
  ) => {
    if (active.current) throw Error(x('请先等待或停止上一个文献请求。', 'Wait for or stop the current request.'))
    const bridge = window.literature
    if (!bridge) throw Error(x('请在 DAWN 桌面窗口使用模型', 'Open in DAWN desktop'))
    const prompt = instructions + '\n\n--- SOURCE MATERIALS / 以下仅为文献材料 ---\n' + material
    if (prompt.length > 150000) throw Error(x('材料过长，请缩小范围', 'Reduce the selection.'))
    const local = new AbortController()
    active.current = local
    setRequestKind(kind)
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
          throw Error(
            x(
              '模型已切换，已停止后续请求。请核对后重试。',
              'Model changed. Batch stopped. Check the selection and retry.',
            ),
          )
        batches.current.set(signal, revision)
      }
      let attach = false
      // Text approval is scoped to a model revision. Image approval is always
      // scoped to this exact preview and never carried over to the next turn.
      if (approved.current !== revision || crops.length) {
        const yes = await new Promise<boolean>((resolve) => {
          const stop = () => resolve(false)
          current.addEventListener('abort', stop, { once: true })
          show({
            revision,
            model,
            prompt,
            crops,
            include: false,
            requireCrop,
            accept: (value, include) => {
              attach = !!include && value && crops.length > 0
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
      if (requireCrop && !attach) throw Error(x('请确认要附上的截图。', 'Confirm the image attachment.'))
      const reply = attach
        ? await bridge.ask(
            payloadWithImages(prompt, crops),
            model,
            revision,
            crops.map((crop) => crop.data),
          )
        : await bridge.ask(prompt, model, revision)
      current.throwIfAborted()
      const provider = route.effective.provider
      const label = route.providerNames?.[provider]
      return {
        answer: reply,
        model,
        provider,
        ...(attach ? { imageLabels: crops.map((c) => c.label) } : {}),
        ...(typeof label === 'string' ? { providerName: label } : {}),
      }
    } finally {
      current.removeEventListener('abort', abort)
      active.current = null
      setRequestKind(null)
    }
  }
  const ask: StudyAsk = async (instructions, material, signal, onReplyModel) => {
    const result = await request('task', instructions, material, signal)
    onReplyModel?.(result.model)
    return result.answer
  }
  const discuss = (instructions: string, material: string, signal: AbortSignal, crops: PaperCrop[] = [], requireCrop = false) =>
    request('question', instructions, material, signal, crops, requireCrop)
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
      {approval.crops.length > 0 && (
        <>
          <div className="study-crop-previews">
            {approval.crops.map((crop) => (
              <figure key={crop.label}>
                <img src={'data:image/png;base64,' + crop.data} alt={crop.name} />
                <figcaption title={crop.title}>
                  {crop.name} · {goLabel(crop.page)} · {crop.title}
                </figcaption>
              </figure>
            ))}
          </div>
          <label className="study-check">
            <input
              type="checkbox"
              checked={approval.include}
              onChange={(e) => {
                const include = e.currentTarget.checked
                show((prev) => prev && { ...prev, include })
              }}
            />
            {approval.requireCrop
              ? x('本次附上预览中的截图（需要支持图片的模型）', 'Attach this screenshot for this question (requires vision)')
              : x('本次附上预览中的图表（需要支持图片的模型）', 'Attach the previewed crops this time (requires vision)')}
          </label>
        </>
      )}
      <details>
        <summary>
          {x('查看本次发送内容', 'Preview payload')} · {approval.prompt.length}
        </summary>
        <pre>{approval.include ? payloadWithImages(approval.prompt, approval.crops) : approval.prompt}</pre>
      </details>
      {approval.stale && <p role="alert">{x('模型已切换，请关闭后重试。', 'Model changed. Close and retry.')}</p>}
      <div className="study-actions">
        <Button onClick={() => approval.accept(false)}>{x('取消', 'Cancel')}</Button>
        <Button
          variant="primary"
          disabled={!!approval.stale || (approval.requireCrop && !approval.include)}
          onClick={() => approval.accept(true, approval.include)}
        >
          {x('同意并继续', 'Allow and continue')}
        </Button>
      </div>
    </Modal>
  ) : null
  return {
    ask,
    discuss,
    busy,
    replying: requestKind === 'question',
    cancel,
    dialog,
    mountModel,
    picker: <StudyModelPicker target={hideComposer ? null : modelSlot} busy={busy} onRevision={onRevision} />,
  }
}

interface Props {
  view: View
  tools: ComposerTools
  active: () => boolean
  group: boolean
  setGroup: (multi: boolean) => void
  sourceKey: string | undefined
  paper: StudyPaper
  others: StudyPaper[]
  seed: QuestionSeed | undefined
  clear: () => void
  ask: ReturnType<typeof useStudyAI>['discuss']
  open: (id: string, page?: number, text?: string, sourceKey?: string, visual?: Material['visual'], region?: Material['region']) => void
  save: (clip: StudyClip) => void
  notify: (text: string) => void
}
export function StudyDiscussion({
  view,
  tools,
  active,
  group,
  setGroup,
  sourceKey,
  paper,
  others,
  seed,
  clear,
  ask,
  open,
  save,
  notify,
}: Props) {
  const multi = group && !seed && others.length > 1
  const papers = useMemo(() => (multi ? others : [paper]), [multi, others, paper])
  const id = JSON.stringify(papers.map((p) => p.id).sort())
  const [log, setLog] = useState<Discussion>()
  const [pending, setPending] = useState<PendingQuestion | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const draftVersion = useRef(0)
  const draftKey = 'study.question.' + id
  const [draft, changeDraft] = useState(() => sessionStorage.getItem(draftKey) ?? '')
  const setDraft = useCallback(
    (text: string) => {
      draftVersion.current++
      changeDraft(text)
      if (text) sessionStorage.setItem(draftKey, text)
      else sessionStorage.removeItem(draftKey)
    },
    [draftKey],
  )
  // Prompts suggested by a selection must never overwrite the user's paper draft.
  const suggestion = seed?.suggestion ?? (seed?.imageQuestion ? imagePrompt(seed.imageQuestion === 'formula') : undefined)
  const [selectionDraft, editSelection] = useState<string>()
  useEffect(() => {
    editSelection(undefined)
    if (suggestion) input.current?.focus()
  }, [seed, suggestion])
  const [err, error] = useState('')
  const running = useRef<AbortController | null>(null)
  useEffect(() => {
    let valid = true
    setLog(undefined)
    setPending(null)
    draftVersion.current++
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
      running.current = null
    }
  }, [id])
  useEffect(() => {
    if (seed) setGroup(false)
  }, [seed, setGroup])
  const send = async (question: string, fromComposer = false) => {
    if (!log || !question.trim() || running.current || tools.busy || log.id !== id) return
    error('')
    const controller = new AbortController()
    running.current = controller
    const askedAt = Date.now()
    const version = draftVersion.current
    setPending({ question, askedAt })
    // Show an empty composer immediately but keep the original draft in session
    // storage until success, including when the user closes this panel mid-request.
    if (fromComposer) changeDraft('')
    try {
      // The library initially has only catalog rows. Load a paper only on an explicit question.
      const limit = 32
      const search = !seed && (multi || paper.deferred)
        ? await discussionSearch(papers, question, limit, controller.signal, active, done => {
            if (papers.length > limit && !controller.signal.aborted) {
              setPending({ question, askedAt, scanned: done })
            }
          })
        : undefined
      controller.signal.throwIfAborted()
      const sources = search?.papers ?? papers
      const selected = seed && selectionSources(paper, seed)
      const materials = selected?.materials ?? visualDiscussion(sources, question, limit, search?.priority)
      if (!materials.used.length) {
        error(x('无可读文本。请先补充摘要或识别扫描页。', 'Add an abstract or run OCR first.'))
        return
      }
      const context = (seed ? [] : log.turns)
        .slice(-3)
        .map((turn) => turn.question + '\n' + turn.answer)
        .join('\n')
        .slice(-8000)
      const crops = selected?.crops ?? (await previewCrops(materials.used, controller.signal, sources))
      // Text derived from PDF geometry stays within the untrusted source material.
      for (const { label, visual } of materials.used) {
        if (visual?.rowText) materials.text += '\n[' + label + '] Row in visual order: ' + visual.rowText
      }
      controller.signal.throwIfAborted()
      const supplied = new Set(materials.used.map(s => s.id)).size
      const result = await ask(
        x('请用中文回答。', 'Answer in English. ') +
          (supplied < papers.length ? 'Only ' + supplied + ' of ' + papers.length +
            ' selected papers supplied excerpts. State this limitation. Do not extrapolate to the whole selection. ' : '') +
          (seed?.imageQuestion ? '' : visualInstruction(materials.used, question)) +
          'Answer only from the supplied excerpts and any attached images. Each [S<number>] identifies the exact passage immediately AFTER the label. Cite each factual statement inline with its supporting passage label, using separate brackets for multiple sources, e.g. [S3][S9]. Use only labels present in Current sources, never labels from earlier discussion, page numbers, or citation numbers within the paper. Prefer the most specific sentence in the methods or results. Distinguish abstract-only and full text. If evidence is missing, say so. Past discussion is not evidence. Question: ' +
          question,
        'Earlier discussion (not evidence):\n' + context + '\nCurrent sources:\n' + materials.text,
        controller.signal,
        crops,
        !!seed?.imageQuestion,
      )
      controller.signal.throwIfAborted()
      if (!seed) bindCitedCaptions(sources, materials.used, result.answer)
      const updated = {
        id,
        turns: [...log.turns, { question, askedAt, at: Date.now(), sources: materials.used, ...result,
          ...(multi && search ? { coverage: search.coverage } : {}) }],
      }
      await writeRecords([['discussions', id, updated]])
      if (controller.signal.aborted) return
      setLog(updated)
      // A suggested question or a slow reply must not erase the next draft.
      if (fromComposer && version === draftVersion.current) setDraft('')
      clear()
    } catch (e) {
      if (!controller.signal.aborted) error(message(e))
    } finally {
      if (running.current === controller) {
        if (fromComposer && version === draftVersion.current) changeDraft(question)
        setPending(null)
        running.current = null
      }
    }
  }
  // Keep transcript props stable while typing. Source checks can inspect dozens
  // of excerpts per turn and should not run on each composer keystroke.
  const follow = useCallback(
    (source: Material, key: string, quote = citationQuote(source)) => {
      open(
        source.id,
        source.visual?.bodyPage ?? source.page,
        source.visual?.row ?? (source.visual?.kind === 'table' ? quote : (source.visual?.caption ?? quote)),
        key,
        source.visual,
        source.region,
      )
    },
    [open],
  )
  const chip = useCallback(
    (source: Material, key: string) => {
      const p = papers.find((p) => p.id === source.id)
      const deferred = p?.deferred && source.page > 0
      const stale = !p || (!deferred && !source.region && sourceStale(p, source.page, source.text))
      return (
        <Button
          key={source.label}
          size="xs"
          variant="outline"
          data-tooltip={source.title + '\n' + source.text}
          disabled={!p}
          onClick={() => follow(source, key)}
        >
          {source.visual ? visualName(source.visual) : source.label} · {goLabel(source.visual?.bodyPage ?? source.page)}{' '}
          {deferred ? !source.visual && x('查看原页', 'Open page') : stale && x('待复核', 'Check')}
        </Button>
      )
    },
    [follow, papers],
  )
  const edit = useCallback(
    (question: string) => {
      const value = input.current?.value
      if (value && value !== question) notify(x('请先处理输入框中已有的草稿。', 'Finish your existing draft first.'))
      else setDraft(question)
      input.current?.focus()
    },
    [notify, setDraft],
  )
  const saveNote = useCallback(
    (turn: Discussion['turns'][number]) => {
      const first = pickSources(turn.answer, turn.sources)[0] ?? turn.sources[0]
      save({
        kind: 'note',
        page: first?.page ?? 0,
        text: first?.text ?? '',
        note: 'AI · ' + turn.answer,
      })
      notify(x('已存入笔记', 'Saved'))
    },
    [notify, save],
  )
  const current = log?.id === id ? log : undefined
  return (
    <div className="study-chat conversation">
      {current && (current.turns.length > 0 || pending) ? (
        <StudyTranscript
          key={id}
          title={multi ? x('跨篇问答', 'Multiple papers') : paper.title}
          turns={current.turns}
          pending={pending}
          count={papers.length}
          chip={chip}
          follow={follow}
          sourceKey={sourceKey}
          notify={notify}
          edit={edit}
          save={saveNote}
        />
      ) : (
        <StudyWelcome view={view} multiple={multi} prepare={edit} ask={current && !tools.busy ? (q) => void send(q) : undefined} />
      )}
      {err && (
        <div className="study-chat-error" role="alert">
          {err}
        </div>
      )}
      <StudyComposer
        {...tools}
        papers={papers}
        read={open}
        choices={others.length}
        switchScope={setGroup}
        seed={seed}
        clear={clear}
        input={input}
        draft={suggestion ? (selectionDraft ?? suggestion) : draft}
        change={suggestion ? editSelection : setDraft}
        rounds={current?.turns.length ?? 0}
        send={current ? (question) => void send(question, !suggestion) : undefined}
        stop={pending ? () => running.current?.abort() : undefined}
      />
    </div>
  )
}

export function EmptyStudyDiscussion({ tools }: { tools: ComposerTools }) {
  return (
    <div className="study-chat conversation">
      <StudyWelcome upload={tools.upload} />
      <StudyComposer {...tools} />
    </div>
  )
}
