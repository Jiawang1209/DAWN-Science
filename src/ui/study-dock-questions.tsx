import { useEffect, useRef, useState } from 'react'
import { Button } from './primitives.js'
import { x, message } from './study/common.js'
import { visualDiscussion, visualName, previewCrops, type PaperCrop } from './study/visual-sources.js'
import { citationPassages } from './study/citation-sources.js'
import type { Material } from './study/model.js'
import type { StudyClip, StudyPaper } from './study/types.js'
import { keepSources, rememberSource, type Owner, type QuotedPaper, type Tab } from './study-dock-state.js'
import { stageSelectionQuestion } from './state/selection-quotes.js'
import { $activeSessionId } from './state/view.js'
import { focusQuotedComposer } from './focus-quoted-composer.js'

export type Evidence = Material & { region?: NonNullable<StudyClip['rects']>[number] }
// Keep only the text needed to verify a future source jump, at the original
// page index. OCR geometry, corrections and every other page can be released
// as soon as this paper's search is done.
export function citationPages(paper: StudyPaper, rows: Evidence[]): QuotedPaper {
  const pages: Array<QuotedPaper['pages'][number]> = []
  for (const { page } of rows) {
    const hit = paper.pages[page - 1]
    if (hit) pages[page - 1] = { text: hit.text, origin: hit.origin }
  }
  return { id: paper.id, title: paper.title, pages, ...(paper.fingerprint && { fingerprint: paper.fingerprint }) }
}
type Batch = { papers: QuotedPaper[]; sources: Evidence[]; crops: PaperCrop[] }
export function excerpt(paper: QuotedPaper, clip: StudyClip): Evidence {
  const raw = paper.pages[clip.page - 1]?.text ?? ''
  const at = clip.text.indexOf('\n')
  const text =
    at > 0 &&
    /^(表格|公式|Table|Equation) · (已核对|Reviewed)$/.test(clip.text.slice(0, at)) &&
    raw.includes(clip.text.slice(at + 1))
      ? clip.text.slice(at + 1)
      : clip.text
  return {
    id: paper.id,
    page: clip.page,
    title: paper.title,
    text: text || x('图表截图', 'Figure crop'),
    label: 'S1',
    cut: false,
    ...(clip.rects?.length === 1 && (!raw.includes(text) || clip.image) ? { region: clip.rects[0]! } : {}),
  }
}

export function stageEvidence(
  owner: Owner,
  papers: QuotedPaper[],
  sources: Evidence[],
  question?: string,
  crop?: { label: string; data: string },
) {
  const session = owner.sessionId
  if (!session || session !== $activeSessionId.get())
    throw Error(x('目标会话已变化，请重新确认', 'Session changed. Please check the destination.'))
  const byId = new Map(papers.map((p) => [p.id, p]))
  const locations = sources.map((s) => rememberSource(owner, byId.get(s.id)!, s.page, s.text, s.region, s.visual))
  const first = locations[0]
  if (!first)
    throw Error(x('没有检索到正文，请先校正文本或识别扫描页。', 'No readable text. Correct the text or run OCR.'))
  const text = sources
    .map((s, i) => {
      const paper = byId.get(s.id)!
      const name = paper.title.replace(/\s+/g, ' ').slice(0, 126)
      const label =
        (i === 0 || sources[i - 1]?.id !== paper.id ? name + '\n' : '') +
        '[' +
        s.label +
        ' · p.' +
        s.page +
        '](#dawn-ref-' +
        locations[i]!.key +
        ')' +
        (paper.pages[s.page - 1]?.origin === 'ocr' ? ' (OCR)' : '') +
        (s.visual
          ? ' ' + visualName(s.visual) + (s.visual.panel && !s.visual.detail ? ' (panel unverified)' : '')
          : '') +
        (crop?.label === s.label ? ' (attached image)' : '')
      return label + '\n' + s.text
    })
    .join('\n\n')
  const label =
    papers.length > 1
      ? papers.length + x(' 篇文献', ' papers') + ' · ' + sources.length + x(' 条原文', ' passages')
      : papers[0]!.title.slice(0, 155) +
        ' · ' +
        (sources.length === 1 ? 'p.' + first.anchor.page : sources.length + x(' 条原文', ' passages'))
  if (text.length > 20000)
    throw Error(x('引用较长，请缩小问题范围或减少材料。', 'Narrow the selection before quoting.'))
  keepSources(locations)
  stageSelectionQuestion(
    session,
    {
      id: crypto.randomUUID(),
      text,
      source: {
        kind: 'literature',
        label,
        sessionId: session,
        literature: {
          paperId: first.anchor.id,
          page: first.anchor.page,
          dockKey: first.key,
        },
      },
    },
    question,
    crop ? { data: crop.data, mimeType: 'image/png' } : undefined,
  )
  focusQuotedComposer('main.main textarea.composer-field', session, () => session === $activeSessionId.get())
}

function keywords(question: string) {
  const extra = [
    /公式|换算|单位|储量/.test(question) ? 'equation calculated density stocks content' : '',
    /实验|样地|设计|方法/.test(question) ? 'plots design experiment sampling methods' : '',
    /科学问题|假设|凝练/.test(question) ? 'hypothesi aim objective investigate' : '',
    /统计|分析|显著/.test(question) ? 'statistics significant regression anova' : '',
  ].join(' ')
  return [
    ...new Set((question + ' ' + extra).toLowerCase().match(/[a-z][a-z0-9-]{1,}|[\u4e00-\u9fff]{2,}/g) ?? []),
  ].slice(0, 28)
}

// Give each chosen paper a budget before ranking, so a long first paper
// cannot crowd out a second study. Keep exact substrings for highlighting.
export function selectEvidence(paper: StudyPaper, question: string, count: number, page?: number): Evidence[] {
  const terms = keywords(question)
  const row = page ? paper.pages[page - 1] : undefined
  const candidates: Evidence[] = row
    ? citationPassages(row.text).map((text) => ({
        text,
        page: row.page,
        id: paper.id,
        title: paper.title,
        label: '',
        cut: false,
      }))
    : visualDiscussion([paper], question + ' ' + terms.join(' '), 12).used.filter((s) => s.page > 0)
  const score = (s: Evidence) => {
    const text = s.text.toLowerCase()
    const number = /\((\d{1,2})\)\s*$/.exec(s.text)?.[1]
    return (
      (s.visual ? 100 : 0) +
      (number && question.includes(number) ? 15 : 0) +
      (s.text.length > 70 ? 1 : 0) +
      terms.filter((k) => text.includes(k)).length * 2
    )
  }
  const sorted = candidates.map((s) => ({ s, n: score(s) })).sort((a, b) => b.n - a.n)
  let available = Math.floor(16400 / count)
  const chosen: Evidence[] = []
  for (const { s } of sorted) {
    if (chosen.length >= Math.ceil(26 / count)) break
    if (!s.text.trim() || s.text.length + 100 > available || chosen.some((t) => t.page === s.page && t.text === s.text))
      continue
    available -= s.text.length + 100
    chosen.push(s)
  }
  return chosen
}
type Props = {
  paper: StudyPaper
  tab: Tab
  tabs: Tab[]
  pdf: Blob
  owner: Owner
  done: () => void
  pin: (clip: StudyClip, paper: QuotedPaper) => void
}
export function DockQuestions({ paper, tab, tabs, pdf, owner, done, pin }: Props) {
  const [selected, select] = useState([paper.id])
  const [onePage, limit] = useState(false)
  const [question, set] = useState('')
  const [busy, run] = useState(false)
  const [error, report] = useState('')
  const [batch, preview] = useState<Batch>()
  const [attached, attach] = useState('')
  const job = useRef<AbortController | undefined>(undefined)
  const openIds = tabs.map((t) => t.id)
  const scope = JSON.stringify(openIds)
  const ids = onePage || tabs.length === 1 ? [paper.id] : selected.filter((id) => openIds.includes(id))
  const cancel = () => {
    job.current?.abort()
    job.current = undefined
  }
  useEffect(() => () => cancel(), [])
  function reset() {
    cancel()
    run(false)
    preview(undefined)
    attach('')
    report('')
  }
  useEffect(() => {
    reset()
    select((previous) => {
      const remaining = previous.filter((id) => openIds.includes(id))
      return remaining.length || (previous.length === 0 && tabs.length > 1) ? remaining : [paper.id]
    })
  }, [tab.page, scope, paper.modified])
  async function prepare() {
    if (!ids.length || busy) return
    reset()
    run(true)
    const controller = (job.current = new AbortController())
    const signal = controller.signal
    try {
      const papers: QuotedPaper[] = [],
        sources: Evidence[] = [],
        visualPapers: StudyPaper[] = []
      for (const id of ids) {
        const p = id === paper.id ? paper : (await window.literatureHost!.dockRead(id, true, 'omit')).paper
        signal.throwIfAborted()
        const rows = selectEvidence(p, question, ids.length, onePage ? tab.page : undefined)
        if (!rows.length) throw Error(p.title + x(' · 没有可引用的文字，请先进行 OCR。', ' · No text. Run OCR first.'))
        papers.push(citationPages(p, rows))
        if (rows.some((row) => row.visual) && sources.filter((row) => row.visual).length < 2) visualPapers.push(p)
        sources.push(...rows.map((s, i) => ({ ...s, label: 'S' + (sources.length + i + 1) })))
        await new Promise((resolve) => setTimeout(resolve, 0))
        signal.throwIfAborted()
      }
      const crops = await previewCrops(sources, signal, visualPapers, async (id) =>
        id === paper.id
          ? pdf
          : new Blob([(await window.literatureHost!.dockRead(id, false, 'omit')).pdf], { type: 'application/pdf' }),
      )
      signal.throwIfAborted()
      preview({ papers, sources, crops })
    } catch (e) {
      if (!signal.aborted) report(message(e))
    } finally {
      if (!signal.aborted) run(false)
    }
  }
  return (
    <section className="dock-reading-drawer" aria-label={x('文献提问范围', 'Paper sources')}>
      <div className="dock-reading-actions">
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={onePage}
          onClick={() => {
            reset()
            limit(true)
          }}
        >
          {x('本页', 'Page')} · {tab.page}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={!onePage && ids.length === 1 && ids[0] === paper.id}
          onClick={() => {
            reset()
            limit(false)
            select([paper.id])
          }}
        >
          {x('本篇', 'Paper')}
        </Button>
        {tabs.length > 1 && (
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={!onePage && ids.length > 1}
            onClick={() => {
              reset()
              limit(false)
              select(openIds.length <= 5 ? openIds : [paper.id, ...openIds.filter((id) => id !== paper.id).slice(0, 4)])
            }}
          >
            {x('跨篇比较', 'Compare')}
          </Button>
        )}
      </div>
      {!onePage && tabs.length > 1 && (
        <div className="dock-reading-choices">
          {tabs.map((t) => (
            <label key={t.id} title={t.title}>
              <input
                type="checkbox"
                checked={ids.includes(t.id)}
                disabled={!ids.includes(t.id) && ids.length >= 5}
                onChange={(e) => {
                  reset()
                  select(e.target.checked ? [...ids, t.id] : ids.filter((id) => id !== t.id))
                }}
              />
              {t.title}
            </label>
          ))}
        </div>
      )}
      <textarea
        className="control"
        rows={2}
        value={question}
        maxLength={2500}
        aria-label={x('文献问题', 'Paper question')}
        placeholder={x(
          '例如，图 2b 如何绘制？或比较几篇论文的科学问题与分析方法。',
          'Ask about Fig. 2b, research questions or methods.',
        )}
        onChange={(e) => {
          reset()
          set(e.target.value)
        }}
      />
      {batch && (
        <>
          <details>
            <summary>
              {batch.papers.length +
                x(' 篇 · ', ' papers · ') +
                batch.sources.length +
                x(' 条原文，展开核对', ' passages · Review')}
            </summary>
            {batch.sources.map((s) => (
              <p key={s.label}>
                <b>{s.label + ' · ' + s.title + ' · p.' + s.page}</b>
                <br />
                {s.text}
              </p>
            ))}
          </details>
          {batch.crops.map((c) => (
            <div key={c.label}>
              <img src={'data:image/png;base64,' + c.data} alt={c.name} />
              <div className="dock-reading-actions">
                <label>
                  <input
                    type="checkbox"
                    checked={attached === c.label}
                    onChange={(e) => attach(e.target.checked ? c.label : '')}
                  />
                  {x('附图', 'Attach')} · {c.label} {c.name} · p.{c.page}
                </label>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const source = batch.sources.find((s) => s.label === c.label)!
                    pin(
                      {
                        text: source.text,
                        kind: 'figure',
                        image: 'data:image/png;base64,' + c.data,
                        page: c.page,
                        ...(source.visual?.rect ? { rects: [source.visual.rect] } : {}),
                      },
                      batch.papers.find((p) => p.id === source.id)!,
                    )
                  }}
                >
                  {x('在 IDE 旁看', 'Pin to IDE')}
                </Button>
              </div>
            </div>
          ))}
          <span className="hint">
            {x(
              '只带入选中的材料，图片最多选一张。发送前可在会话中修改。',
              'Review the selected text and up to one image in chat before sending.',
            )}
          </span>
        </>
      )}
      {error && (
        <span className="caveat" role="alert">
          {error}
        </span>
      )}
      <div className="dock-reading-actions">
        {batch ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              try {
                stageEvidence(
                  owner,
                  batch.papers,
                  batch.sources,
                  question,
                  batch.crops.find((c) => c.label === attached),
                )
                done()
              } catch (e) {
                report(message(e))
              }
            }}
          >
            {x('加入会话草稿', 'Add to chat draft')}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            disabled={!ids.length || !question.trim() || busy}
            onClick={() => void prepare()}
          >
            {busy ? x('正在定位…', 'Locating…') : x('查找原文', 'Find passages')}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={done}>
          {x('取消', 'Cancel')}
        </Button>
      </div>
    </section>
  )
}
