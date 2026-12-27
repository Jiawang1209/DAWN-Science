import { WordReviewPane } from './word-review.js'
import { useCitationStyle } from './style-loader.js'
import { applyStyle } from './style-data.js'
import { wordSources } from './word-sources.js'
import { useMemo, useState } from 'react'
import { Button } from '../primitives.js'
import { downloadResult } from '../result-check.js'
import { Modal } from './common.js'
import { label as l, type SynthesisPageProps } from './synthesis-store.js'
import type { CitationStyle } from './synthesis-model.js'
import { manuscript, paragraphText } from './synthesis-writing.js'
import { figureFor, meetingSlides, wordDocument } from './synthesis-office.js'

export function Publish(props: SynthesisPageProps) {
  const [active, open] = useState(false)
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => open(true)}>
        {l('论文与组会', 'Manuscript & slides')}
      </Button>
      {active && <PublishModal {...props} close={() => open(false)} />}
    </>
  )
}
function PublishModal({ ledger, edit, sources, marks, english, close }: SynthesisPageProps & { close: () => void }) {
  const [supportedOnly, limit] = useState(false)
  const [excerpts, toggle] = useState(false)
  const [selected, set] = useState<string[]>([])
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const [fields, dynamic] = useState(false)
  const plain = useMemo(
    () => manuscript(ledger, sources, english, { supportedOnly, excerpts }),
    [ledger, sources, english, supportedOnly, excerpts],
  )
  const style = useCitationStyle(plain)
  const draft = style.current ? applyStyle(plain, style.current) : plain
  const incomplete = draft.entries.filter((r) => r.incomplete)
  const options = marks.flatMap((m) => {
    const figure = figureFor(m, draft)
    return figure ? [{ id: m.id, figure }] : []
  })
  const figures = options.filter((o) => selected.includes(o.id)).map((o) => o.figure)
  async function save(type: 'docx' | 'pptx') {
    working(true)
    warn('')
    try {
      const blob = type === 'docx' ? await wordDocument(draft, figures, fields) : await meetingSlides(draft, figures)
      downloadResult(blob, 'DAWN-review-' + new Date().toISOString().slice(0, 10) + '.' + type)
    } catch (err) {
      warn(String(err))
    } finally {
      working(false)
    }
  }
  return (
    <Modal title={l('论文与组会', 'Manuscript & slides')} close={close}>
      <div className="syn-publish syn-column">
        <div className="syn-row">
          <label>
            {l('引文样式', 'Citation style')}
            <select
              className="control"
              aria-label={l('引文样式', 'Citation style')}
              disabled={busy || style.active}
              value={ledger.citationStyle ?? 'numeric'}
              onChange={(e) => {
                const citationStyle = e.target.value as CitationStyle
                edit((s) => ({ ...s, citationStyle }))
              }}
            >
              <option value="numeric">{l('顺序编码', 'Numeric')}</option>
              <option value="author-year">{l('作者与年份', 'Author–year')}</option>
            </select>
          </label>
          <label className="study-check">
            <input type="checkbox" disabled={busy} checked={supportedOnly} onChange={(e) => limit(e.target.checked)} />
            {l('仅含全部依据支持的论断', 'Only fully supported claims')}
          </label>
          <label className="study-check">
            <input type="checkbox" disabled={busy} checked={excerpts} onChange={(e) => toggle(e.target.checked)} />
            {l('附原句到文末及讲稿', 'Add excerpts to appendix and speaker notes')}
          </label>
        </div>
        {style.control}
        {style.pending && <small>{l('正在本地排版…', 'Formatting locally…')}</small>}
        {style.invalid && (
          <small role="alert" className="syn-danger">
            {l(
              '无法排版，请换用带参考文献的独立 CSL 文中样式，或恢复内置样式。',
              'Cannot format. Use an independent in-text CSL with bibliography or reset the style.',
            )}
          </small>
        )}
        <label className="study-check">
          <input
            type="checkbox"
            checked={fields}
            disabled={busy || !draft.entries.length}
            onChange={(e) => dynamic(e.target.checked)}
          />
          {l('Word 动态引文与参考文献域', 'Word citation and bibliography fields')}
        </label>
        {fields && (
          <small>
            {l(
              '嵌入已引题录。在 Word 中通过「引用」管理，更新域会改用 Word 自己的样式。需保留 CSL 排版时请关闭此项。另存的题录 XML 可在 Word 管理源中选择。',
              'Embeds cited sources. Refresh in Word using References. Word applies its own style on refresh. Leave unchecked to preserve CSL formatting. Choose exported XML in Word’s Source Manager.',
            )}
          </small>
        )}
        <WordReviewPane key={String(supportedOnly)} draft={plain} ledger={ledger} edit={edit} />
        <p>
          {draft.scope} · {l('略去论断', 'Omitted claims')} {draft.omitted}
        </p>
        {incomplete.length > 0 && (
          <small className="syn-danger">
            {l(
              '以下题录缺作者、年份或标题，请回文献库补充。',
              'Complete missing authors, years or titles in the library.',
            )}{' '}
            {incomplete.map((e) => e.paper.title).join(' / ')}
          </small>
        )}
        {!!options.length && (
          <details>
            <summary>
              {l('选择已引用论文的框选图表', 'Choose figures captured from cited papers')} · {figures.length}/
              {options.length}
            </summary>
            <div className="syn-row">
              {options.map((o) => (
                <label key={o.id} className="study-check">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={selected.includes(o.id)}
                    onChange={(e) => set(e.target.checked ? [...selected, o.id] : selected.filter((id) => id !== o.id))}
                  />
                  <img src={o.figure.data} width="110" alt={o.figure.caption} />
                  {o.figure.caption}
                </label>
              ))}
            </div>
          </details>
        )}
        <div className="syn-manuscript">
          <h2>{draft.title}</h2>
          {!draft.sections.length && (
            <p>
              {l(
                '当前没有符合条件的论断。请补充正文或调整核验筛选。',
                'No matching claims. Add content or adjust the review filter.',
              )}
            </p>
          )}
          {draft.sections.map((s, i) => (
            <section key={i}>
              <h3>{s.name}</h3>
              {s.paragraphs.map((p, n) => (
                <div key={n}>
                  <p>{paragraphText(p)}</p>
                  {p.evidence.length > 0 && (
                    <details>
                      <summary>
                        {l('讲稿依据', 'Evidence in notes')} · {p.evidence.length}
                      </summary>
                      {p.evidence.map((text, j) => (
                        <p key={j}>{text}</p>
                      ))}
                    </details>
                  )}
                </div>
              ))}
            </section>
          ))}
          {draft.entries.length > 0 && <h3>{l('参考文献', 'References')}</h3>}
          {draft.entries.map((r) => (
            <p key={r.id}>{r.reference}</p>
          ))}
        </div>
        <small>
          {l(
            '只引用当前范围内已核实的来源，待核与分歧随文标出。PPT 每条论断单独成页，讲稿附取值、页码及判定。仅导出勾选图表，不含私人笔记和原 PDF。',
            'Only confirmed sources in scope are cited. Pending and mixed claims stay labeled. Each claim has its own slide with source notes. Includes selected figures, no private notes or PDF.',
          )}
        </small>
        {error && (
          <div role="alert" className="syn-danger">
            {error}
          </div>
        )}
        <div className="syn-row">
          <Button size="sm" variant="outline" disabled={busy} onClick={close}>
            {l('返回修改', 'Edit draft')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !draft.entries.length}
            onClick={() =>
              downloadResult(new Blob([wordSources(draft.entries)], { type: 'application/xml' }), 'DAWN-Sources.xml')
            }
          >
            {l('Word 题录 XML', 'Word sources XML')}
          </Button>
          <span className="syn-expand">{busy ? l('正在导出…', 'Exporting…') : ''}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || style.pending || style.invalid || !draft.sections.length}
            onClick={() => void save('pptx')}
          >
            {l('组会 PPTX', 'Meeting PPTX')}
          </Button>
          <Button
            size="sm"
            disabled={busy || style.pending || style.invalid || !draft.sections.length}
            onClick={() => void save('docx')}
          >
            {l('论文 Word', 'Manuscript Word')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
