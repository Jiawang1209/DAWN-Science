import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { StickToBottom } from 'use-stick-to-bottom'
import rpIcon from '../../../packaging/icon.svg'
import { 回到底部 } from '../back-to-bottom.js'
import { ConversationActions } from '../conversation-actions.js'
import { ConversationSearch } from '../conversation-search.js'
import { 年月日时分 } from '../format.js'
import {
  加号图标,
  勾图标,
  图片文件图标,
  复制图标,
  文件夹图标,
  数据集图标,
  研究文稿图标,
  表格文件图标,
  铅笔图标,
} from '../icons.js'
import { Button, Loader } from '../primitives.js'
import { 清高亮, 滚到并高亮 } from '../search-jump.js'
import { ResponseIdentity } from '../response-process-view.js'
import { TurnNavigator } from '../turn-navigator.js'
import type { StudyCitation } from './answer.js'
import { visualName } from './visual-sources.js'
import { citationPassages, citationQuote } from './citation-sources.js'
import type { View } from './navigation.js'
import { AnswerActions } from './discussion-results.js'
import { goLabel, x } from './common.js'
import { pickSources, type Material } from './model.js'
import { downloadText, type Discussion } from './storage.js'

const StudyAnswer = lazy(() => import('./answer.js'))

type Exchange = Discussion['turns'][number]
export type PendingQuestion = Pick<Exchange, 'question' | 'askedAt'> & { scanned?: number }

export function StudyWelcome({
  view,
  multiple,
  ask,
  upload,
  prepare,
}: {
  view?: View
  prepare?: (text: string) => void
  multiple?: boolean
  ask?: ((text: string) => void) | undefined
  upload?: (() => void) | undefined
}) {
  const activity = view === 'review'
    ? x('想写哪部分综述？', 'What are you writing?')
    : view === 'extract'
      ? x('要对照哪些指标？', 'What should we compare?')
      : view === 'explore'
        ? x('想研究什么问题？', 'What would you like to investigate?')
        : ''
  const prompts = [
    {
      kind: 'report',
      Icon: 研究文稿图标,
      title: x('提炼要点', 'Summarize'),
      sub: x('问题、方法与发现', 'Methods and findings'),
      question: x('提炼研究问题、方法、发现与局限', 'Summarize the question, methods, results and limitations'),
    },
    {
      kind: 'data',
      Icon: 数据集图标,
      title: x('核对样本', 'Check samples'),
      sub: x('样本量与独立重复', 'Size and replication'),
      question: x('样本量和独立重复如何定义？', 'How are independent replicates defined?'),
    },
    {
      kind: 'analysis',
      Icon: 表格文件图标,
      title: x('解读方法', 'Review methods'),
      sub: x('适用数据与条件', 'Data requirements'),
      question: x('这些方法适合哪些数据？', 'What data do these methods require?'),
    },
    {
      kind: 'figure',
      Icon: 图片文件图标,
      title: x('核查图表', 'Check figures'),
      sub: x('对照结论与证据', 'Results and evidence'),
      question: x('哪些结论需要回看图表？', 'Which findings need figure checks?'),
    },
  ]
  if (view === 'read') {
    prompts[0] = {
      kind: 'report', Icon: 研究文稿图标, title: x('精读论文', 'Read closely'), sub: x('方法、结果与局限', 'Methods and findings'),
      question: x('请解读研究问题、实验设计、分析方法、主要结果与局限，标明各项的原文依据。', 'Explain the question, design, analysis, results and limitations. Cite each passage.'),
    }
    prompts[1] = {
      kind: 'data', Icon: 数据集图标, title: x('Meta 分析', 'Meta-analysis'), sub: x('提取效应量与样本', 'Effects and samples'),
      question: x('请按独立研究和处理组列出样本量、均值、SD 或 SE、效应量和单位，标注原文及共享对照。区分未报告和零值，不推算缺失项。', 'List independent studies, arms, sample sizes, means, SD or SE, effects and units with sources and shared controls. Distinguish missing data from zeros. Do not infer missing values.'),
    }
    prompts[2] = {
      kind: 'analysis', Icon: 表格文件图标, title: x('撰写综述', 'Write a review'), sub: x('整合观点与证据', 'Synthesize evidence'),
      question: x('请围绕研究主题整合所选材料，区分共同发现、分歧和适用条件，写一段综述草稿并逐句标明依据。', 'Synthesize the selected material into a cited review paragraph. Distinguish findings, disagreements and scope.'),
    }
    prompts[3] = {
      kind: 'figure', Icon: 图片文件图标, title: x('参考绘图', 'Adapt a figure'), sub: x('用我的数据绘图', 'Plot my data'),
      question: x('请解读图 3 的数据处理、坐标轴、分组和统计图层，列出用我的数据画同类图需要的字段。请标注原图，分开说明论文做法和你的建议。', 'Explain Figure 3, its data processing, axes, groups and statistical layers. List the fields needed for my data. Cite the figure and distinguish recommendations from reported methods.'),
    }
  } else if (view === 'review') {
    prompts[0] = {
      kind: 'report', Icon: 研究文稿图标, title: x('梳理背景', 'Background'), sub: x('已有认识与争议', 'Findings and debates'),
      question: x('基于所选材料，用一段话概括研究背景和争议，逐句标出依据。', 'Draft a background paragraph with citations and any disagreements.'),
    }
    prompts[3] = {
      kind: 'figure', Icon: 图片文件图标, title: x('核对论据', 'Check evidence'), sub: x('结论与适用范围', 'Limits of the claims'),
      question: x('哪些结论有直接证据？哪些只适用于特定地点、样本或尺度？请标明原文。', 'Which conclusions have direct support and which are site- or scale-specific? Cite passages.'),
    }
  } else if (view === 'extract') {
    prompts[0] = {
      kind: 'report', Icon: 研究文稿图标, title: x('提取指标', 'Outcomes'), sub: x('定义、数值与单位', 'Values and units'),
      question: x('逐篇列出指标定义、取值、单位和原文。缺失的数据请单独注明。', 'List definitions, values, units and missing data for each paper with sources.'),
    }
  } else if (view === 'explore') {
    prompts[0] = {
      kind: 'report', Icon: 研究文稿图标, title: x('凝练问题', 'Open questions'), sub: x('局限与验证方法', 'Limits and tests'),
      question: x('从作者明确提到的局限中提炼一个可检验的研究问题。请区分原文与推测。', 'Derive a testable question from stated limitations. Separate evidence from inference.'),
    }
  }
  return (
    <div className="study-intro">
      <div className="welcome">
        <div className="welcome-intro">
          <img className="welcome-mark" src={rpIcon} alt="" />
          <h2 className="welcome-title">
            {upload
              ? x('想读哪篇文献？', 'What would you like to read?')
              : view === 'read' && prepare
                ? multiple ? x('想怎样使用这些文献？', 'How can these papers help?') : x('想怎样使用这篇论文？', 'How can this paper help?')
              : activity || (multiple
                  ? x('想对照哪些内容？', 'What would you like to compare?')
                  : x('想从哪里读起？', 'What would you like to ask?'))}
          </h2>
          <p className="welcome-sub">
            {upload
              ? x('从右侧选择文献，也可以一次勾选多篇。', 'Select one or more papers on the right.')
              : view === 'read' && prepare
                ? x('回答可整理到综述，也能带着原文回项目。', 'Save answers to a review or bring cited passages into your project.')
              : activity
                ? x('讨论后，点「整理回答」把内容放到右侧。', 'Use “Use answer” to add results on the right.')
                : x('提问后，用「整理回答」保存观点与证据。', 'Use “Use answer” after a reply to save findings and evidence.')}
          </p>
          {upload ? (
            <Button variant="outline" onClick={upload}>
              <文件夹图标 />
              {x('从本机添加文献', 'Add papers from this computer')}
            </Button>
          ) : (
            <ul className="openers">
              {prompts.map(({ kind, Icon, title, sub, question }) => (
                <li key={kind} data-opener={kind}>
                  <Button
                    variant="outline"
                    size="card-compact"
                    aria-label={view === 'read' && prepare ? title : question}
                    data-tooltip={question}
                    disabled={!ask}
                    onClick={() => view === 'read' && prepare ? prepare(question) : ask?.(question)}
                  >
                    <span className="opener-content">
                      <span className="opener-symbol">
                        <Icon />
                      </span>
                      <span className="opener-title">{title}</span>
                      <span className="opener-sub">{sub}</span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

function Copy({ text, label, notify }: { text: string; label: string; notify: (text: string) => void }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <Button
      variant="ghost"
      size="icon"
      className="copy-btn"
      aria-label={label}
      data-tooltip={copied ? x('已复制', 'Copied') : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
        } catch {
          notify(x('无法复制，请选中文字手动复制。', 'Select the text and copy it manually.'))
        }
      }}
    >
      {copied ? <勾图标 /> : <复制图标 />}
    </Button>
  )
}

const Message = memo(function Message({
  text,
  user = false,
  citation,
}: {
  text: string
  user?: boolean
  citation?: StudyCitation
}) {
  return (
    <div className="bubble">
      <Suspense fallback={<div className="study-text-fallback">{text}</div>}>
        <StudyAnswer text={text} user={user} citation={citation} />
      </Suspense>
    </div>
  )
})

function Question({
  turn,
  id,
  edit,
  notify,
}: {
  turn: PendingQuestion
  id: string
  edit: (text: string) => void
  notify: (text: string) => void
}) {
  const time = turn.askedAt ? new Date(turn.askedAt).toISOString() : undefined
  return (
    <div className="turn user" data-turn-id={id}>
      <span className="who sr-only">{x('你', 'You')}</span>
      <div className="turn-body">
        <Message text={turn.question} user />
        <div className="turn-actions">
          {time && (
            <time className="turn-time" dateTime={time}>
              {年月日时分(time)}
            </time>
          )}
          <Copy text={turn.question} label={x('复制我说的这段', 'Copy question')} notify={notify} />
          <Button
            variant="ghost"
            size="icon"
            aria-label={x('重新编辑问题', 'Edit question')}
            data-tooltip={x('放回输入框编辑', 'Edit in composer')}
            onClick={() => edit(turn.question)}
          >
            <铅笔图标 />
          </Button>
        </div>
      </div>
    </div>
  )
}

function exportDiscussion(title: string, turns: Exchange[]) {
  const parts = turns.map((turn) =>
    [
      '## ' + turn.question,
      turn.model,
      turn.answer,
      ...turn.sources.map(
        (s) => '[' + s.label + '] ' + s.title + ' · ' + goLabel(s.page) + '\n\n> ' + s.text.replaceAll('\n', '\n> '),
      ),
    ].join('\n\n'),
  )
  downloadText('literature-discussion.md', 'text/markdown', ['# ' + title, ...parts].join('\n\n'))
}

interface EvidenceProps {
  chip: (source: Material, key: string) => ReactNode
  follow: (source: Material, key: string, quote?: string) => void
  sourceKey: string | undefined
}

function referenceKey(turn: Exchange, label: string, occurrence = 0) {
  return [turn.at, label, occurrence].join(':')
}

// A reply may have hundreds of supplied sentences. Render the full inventory
// only on request. Older page-sized sources can be explored one sentence at a time.
function Evidence({ turn, chip, follow }: Pick<EvidenceProps, 'chip' | 'follow'> & { turn: Exchange }) {
  const [limit, setLimit] = useState(0)
  const cited = useMemo(() => pickSources(turn.answer, turn.sources), [turn])
  const ordered = useMemo(() => {
    if (!limit) return []
    const used = new Set(cited)
    return [...cited, ...turn.sources.filter((s) => !used.has(s))]
  }, [cited, turn.sources, limit > 0])
  const batch = 20
  const button = (s: Material) => chip(s, referenceKey(turn, s.label))
  return (
    <>
      {cited.length > 0 && cited.length <= 3 && <div className="study-actions">{cited.map(button)}</div>}
      <details className="study-turn-sources" onToggle={(event) => setLimit(event.currentTarget.open ? batch : 0)}>
        <summary>
          {x('查看本轮材料', 'Review excerpts')} · {x('引用 ', 'Cited ')}
          {cited.length} / {turn.sources.length}
        </summary>
        {turn.coverage && (
          <p>
            {x('本机检索 ', 'Searched locally ')}{turn.coverage.searched}{x(' 篇', ' papers')}
            {' · '}{x('可读 ', 'Readable ')}{turn.coverage.readable}
            {' · '}{x('关键词或图表命中 ', 'Keyword or visual matches ')}{turn.coverage.matched}
            {' · '}{x('本轮提供 ', 'Supplied ')}{new Set(turn.sources.map(s => s.id)).size}{x(' 篇', ' papers')}
            <br />{x('只提供节选。未命中时按原顺序补充，不代表已通读全文。', 'Excerpts only. Ties use library order. This is not a full-text review.')}
          </p>
        )}
        {ordered.slice(0, limit).map((s) => (
          <section key={s.label}>
            {button(s)}{' '}
            <small>
              {turn.imageLabels?.includes(s.label) ? x('已附原图 · ', 'Image sent · ') : ''}
              {s.title} {s.cut ? x('节选', 'excerpt') : ''}
            </small>
            {citationQuote(s) ? (
              <p>{s.text}</p>
            ) : (
              <>
                <p>
                  {x(
                    '旧记录只标注了页码。点选原句可在右侧核对。',
                    'Page-level citation. Select a sentence to locate it.',
                  )}
                </p>
                {citationPassages(s.text).map((quote, i) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="study-locate-sentence"
                    key={i}
                    onClick={() => follow(s, referenceKey(turn, s.label), quote)}
                  >
                    {quote}
                  </Button>
                ))}
              </>
            )}
          </section>
        ))}
        {ordered.length > limit && (
          <Button variant="text" size="sm" onClick={() => setLimit((n) => n + batch)}>
            {x('查看更多材料', 'More excerpts')}
          </Button>
        )}
      </details>
    </>
  )
}

function AnswerMessage({ turn, sourceKey, follow }: Pick<EvidenceProps, 'sourceKey' | 'follow'> & { turn: Exchange }) {
  // Resolve labels within this reply only. Never accept a document ID, URL
  // or page number from the generated Markdown.
  const byLabel = useMemo(() => {
    const map = new Map<string, Material | null>()
    for (const source of turn.sources) {
      map.set(source.label, source)
      // A bare "Fig. 3" can only be linked when unique across this turn.
      if (source.visual) {
        const key = source.visual.kind + ':' + source.visual.number + (source.visual.panel ?? '')
        map.set(key, map.has(key) ? null : source)
      }
    }
    return map
  }, [turn.sources])
  const citation = useCallback<StudyCitation>(
    (label, occurrence) => {
      let source = byLabel.get(label)
      // A model may name a panel in an answer about the whole figure. Only
      // derive it from a unique parent in this turn, never a sibling's crop.
      if (source === undefined && /^figure:s?\d+[a-z]$/.test(label)) {
        const parent = byLabel.get(label.slice(0, -1))
        if (parent?.visual) {
          const { rect, detail, bodyPage, ...figure } = parent.visual
          source = { ...parent, visual: { ...figure, panel: label.slice(-1) } }
        }
      }
      if (!source) return
      const key = referenceKey(turn, label, occurrence)
      const detail =
        citationQuote(source) ||
        x('页级引用，展开本轮材料可选择原句', 'Page only. Review excerpts to choose a sentence.')
      return {
        active: sourceKey === key,
        title:
          source.title +
          ' · ' +
          (source.visual ? visualName(source.visual) + ' · ' : '') +
          goLabel(source.visual?.bodyPage ?? source.page) +
          '\n' +
          detail,
        onClick: () => follow(source, key),
      }
    },
    [turn, byLabel, sourceKey, follow],
  )
  return <Message text={turn.answer} citation={citation} />
}

// Never bind the conversation UI to the main workbench's store or tool dispatcher.
// The transcript contains just the current paper (or the explicitly selected set).
export const StudyTranscript = memo(function StudyTranscript({
  title,
  turns,
  count,
  pending,
  chip,
  follow,
  sourceKey,
  edit,
  save,
  notify,
}: EvidenceProps & {
  title: string
  turns: Exchange[]
  count: number
  pending: PendingQuestion | null
  edit: (text: string) => void
  save: (turn: Exchange) => void
  notify: (text: string) => void
}) {
  const find = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const [search, setSearch] = useState(0)
  const jump = useCallback((id: string, words: string[]) => {
    清高亮()
    if (id) 滚到并高亮(root.current, id, words)
  }, [])
  useEffect(() => () => 清高亮(), [])
  const items = useMemo(
    () =>
      turns.flatMap((turn, i) => [
        { type: 'turn' as const, who: 'user' as const, id: 'q' + i, text: turn.question, final: true },
        { type: 'turn' as const, who: 'agent' as const, id: 'a' + i, text: turn.answer, final: true },
      ]),
    [turns],
  )
  return (
    <>
      {!!turns.length && (
        <div className="conversation-toolbar" role="toolbar" aria-label={x('会话工具栏', 'Conversation toolbar')}>
          <span className="export-anchor">
            <ConversationActions
              title={title}
              triggerRef={find}
              onFind={() => setSearch((n) => n + 1)}
              onExport={() => exportDiscussion(title, turns)}
            />
          </span>
        </div>
      )}
      {!!search && (
        <ConversationSearch
          items={items}
          focusSignal={search}
          onJump={jump}
          onClose={() => {
            setSearch(0)
            清高亮()
            find.current?.focus()
          }}
        />
      )}
      <TurnNavigator items={items} />
      <StickToBottom className="turns study-messages" resize="smooth" initial="instant">
        <StickToBottom.Content className="turns-inner">
          <div ref={root}>
            {turns.map((turn, i) => {
              const provider = turn.provider ?? turn.model.split('/')[0]
              const name = turn.providerName || provider || 'AI'
              const model =
                provider && turn.model.startsWith(provider + '/') ? turn.model.slice(provider.length + 1) : ''
              return (
                <article key={i}>
                  <Question id={'q' + i} turn={turn} edit={edit} notify={notify} />
                  <div className="turn agent" data-turn-id={'a' + i}>
                    <div className="who" title={turn.model}>
                      <ResponseIdentity provider={provider} label={name} model={model} />
                      <span className="study-caption sr-only">{turn.model}</span>
                    </div>
                    <div className="turn-body">
                      <AnswerMessage turn={turn} follow={follow} sourceKey={sourceKey} />
                      <div className="turn-actions">
                        <Copy text={turn.answer} label={x('复制这段回答', 'Copy answer')} notify={notify} />
                        {count === 1 && (
                          <Button variant="ghost" size="sm" onClick={() => save(turn)}>
                            <加号图标 />
                            {x('存为 AI 笔记', 'Save AI note')}
                          </Button>
                        )}
                        <AnswerActions turn={turn} multiple={count > 1} />
                        <span className="turn-usage">
                          {new Set(turn.sources.map((s) => s.id)).size}/{count} {x('篇提供材料', 'papers used')}
                        </span>
                      </div>
                      <Evidence turn={turn} chip={chip} follow={follow} />
                    </div>
                  </div>
                </article>
              )
            })}
            {pending && (
              <article>
                <Question id="pending" turn={pending} edit={edit} notify={notify} />
                <div className="turn agent" role="status">
                  <Loader inline label={pending.scanned != null && pending.scanned < count
                    ? x('本机检索 ', 'Searching locally ') + pending.scanned + ' / ' + count
                    : x('正在阅读所选材料…', 'Reading selected sources…')} />
                </div>
              </article>
            )}
          </div>
        </StickToBottom.Content>
        <回到底部 />
      </StickToBottom>
    </>
  )
})
