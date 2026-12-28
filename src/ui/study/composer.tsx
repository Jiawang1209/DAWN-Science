import { useState, type Ref } from 'react'
import { 草稿输入框 } from '../composer-field.js'
import { 在组词 } from '../ime.js'
import { PDF文件图标, 上箭头图标, 下拉图标, 停止图标, 关闭图标, 加号图标, 研究文稿图标 } from '../icons.js'
import { Button } from '../primitives.js'
import { textCount } from './catalog.js'
import { goLabel, x } from './common.js'
import type { StudyPaper } from './types.js'
import type { QuestionSeed } from './selection-question.js'

export interface ComposerTools {
  modelSlot: (el: HTMLSpanElement | null) => void
  upload: () => void
  importing: boolean
  busy: boolean
}

interface Props extends ComposerTools {
  papers?: StudyPaper[]
  read?: (id: string) => void
  choices?: number
  switchScope?: (multi: boolean) => void
  seed?: QuestionSeed | undefined
  clear?: () => void
  input?: Ref<HTMLTextAreaElement>
  draft?: string
  change?: (value: string) => void
  send?: ((value: string) => void) | undefined
  stop?: (() => void) | undefined
  rounds?: number
}
export function StudyComposer({
  modelSlot,
  upload,
  importing,
  busy,
  papers = [],
  read,
  choices = 0,
  switchScope,
  seed,
  clear,
  input,
  draft = '',
  change,
  send,
  stop,
  rounds = 0,
}: Props) {
  const [expanded, toggle] = useState(false)
  const multi = papers.length > 1
  const title = multi ? x('跨篇问答', 'Multiple papers') : papers[0]?.title
  const label = x('材料范围', 'Materials')
  const add = x('添加本机文献', 'Add local papers')
  return (
    <form
      className="composer study-composer"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && !stop) send?.(draft)
      }}
    >
      <div className="composer-card">
        <div className="composer-environment">
          <span className="ws-chip-group">
            <label className="ws-chip study-material-select">
              <PDF文件图标 />
              <select
                className="control"
                aria-label={label}
                disabled={!!stop || !!seed || !papers.length}
                value={multi ? 'multi' : 'one'}
                onChange={(e) => switchScope?.(e.target.value === 'multi')}
              >
                <option value="one">{x('当前论文', 'Current paper')}</option>
                {choices > 1 && (
                  <option value="multi">
                    {x('所选文献', 'Selected')} · {choices}
                  </option>
                )}
              </select>
              <下拉图标 />
            </label>
          </span>
          {papers.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="composer-location"
              aria-label={x('查看材料范围', 'Review materials')}
              data-tooltip={title}
              aria-expanded={expanded}
              onClick={() => toggle(!expanded)}
            >
              <研究文稿图标 />
              <span className="study-chat-title">{title}</span>
            </Button>
          )}
        </div>
        {expanded && (
          <div className="study-selected-papers">
            {papers.map((p) => (
              <Button key={p.id} size="menu-row" variant="ghost" disabled={!read}
                aria-label={x('查看原文 · ', 'Open paper · ') + p.title}
                onClick={() => { toggle(false); read?.(p.id) }}>
                <span>{p.title}</span>
                <small>{p.hasPdf
                  ? textCount(p) + x(' 正文页', ' text pages')
                  : p.abstract ? x('仅摘要', 'Abstract') : x('仅题录', 'Metadata')}</small>
              </Button>
            ))}
          </div>
        )}
        {seed && (
          <div className="study-inline-quote">
            {seed.imageQuestion && seed.image && (
              <img src={seed.image} alt={x('待确认截图', 'Crop for review')} width={40} height={32} />
            )}
            <span title={seed.text}>
              {goLabel(seed.page)} · {seed.text}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={x('移除引用', 'Remove quote')}
              data-tooltip={x('移除引用', 'Remove quote')}
              disabled={!!stop}
              onClick={clear}
            >
              <关闭图标 />
            </Button>
          </div>
        )}
        <div className="composer-box">
          <div className="composer-input-wrap">
            <草稿输入框
              ref={input}
              className="composer-field"
              disabled={!papers.length || (!!seed?.imageQuestion && !!stop)}
              值={draft}
              on值变={(value) => change?.(value)}
              aria-label={x('文献提问', 'Ask literature')}
              placeholder={
                !papers.length
                  ? x('请先选择或添加文献…', 'Select or add a paper first…')
                  : seed
                    ? x('针对所选原文提问…', 'Ask about this excerpt…')
                    : multi
                      ? x('对照所选文献提问…', 'Ask about the selected papers…')
                      : x('输入问题，询问这篇论文…', 'Ask about this paper…')
              }
              onKeyDown={(e) => {
                if (在组词(e) || e.key !== 'Enter' || e.shiftKey) return
                e.preventDefault()
                if (!busy && !stop) send?.(e.currentTarget.value)
              }}
            />
          </div>
        </div>
        <div className="composer-footer">
          <div className="composer-tools">
            <div className="attach" data-ready="">
              <Button
                variant="ghost"
                size="icon"
                className="attach-trigger"
                aria-label={add}
                data-tooltip={add}
                disabled={importing || busy || !!stop}
                onClick={upload}
              >
                <加号图标 />
              </Button>
            </div>
          </div>
          <div className="composer-controls">
            <span className="study-model-slot" ref={modelSlot} />
            {stop ? (
              <Button variant="primary" className="send-btn stopping" aria-label={x('停止', 'Stop')} onClick={stop}>
                <停止图标 />
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                className="send-btn"
                aria-label={x('发送问题', 'Send question')}
                disabled={!draft.trim() || !send || busy}
              >
                <上箭头图标 />
              </Button>
            )}
          </div>
        </div>
      </div>
      <div className="study-chat-foot">
        {!!rounds && (
          <>
            {rounds} {x('轮', 'rounds')} ·{' '}
          </>
        )}
        {seed?.imageQuestion
          ? x('文献问答 · 发送前确认截图与模型', 'Literature · Review the image and model before sending')
          : seed ? x('仅使用选中原文', 'Selected excerpt only') : x('仅使用所选材料', 'Selected sources only')}
      </div>
    </form>
  )
}
