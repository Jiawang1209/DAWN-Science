import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../primitives.js'
import { goLabel, x } from './common.js'
import { searchStudyStructure, structureTable, type StudyChapter, type StudyUnit, type StudyHit } from './structure.js'
import { safeCsv } from './synthesis-export.js'
import { downloadText } from './storage.js'
import type { StudyClip, StudyReaderProps } from './types.js'

type Props = Pick<StudyReaderProps, 'paper' | 'page' | 'marks' | 'onClip'> & {
  locate: (hit: StudyHit) => void
  edit: () => void
}
const sections: Record<StudyChapter, [string, string]> = {
  abstract: ['摘要', 'Abstract'],
  intro: ['引言', 'Introduction'],
  methods: ['方法', 'Methods'],
  results: ['结果', 'Results'],
  discussion: ['讨论与结论', 'Discussion'],
  references: ['参考文献', 'References'],
  other: ['其他', 'Other'],
}
const units: Record<StudyUnit, [string, string]> = {
  heading: ['章节', 'Sections'],
  paragraph: ['段落', 'Paragraphs'],
  sentence: ['句子', 'Sentences'],
  table: ['表格', 'Tables'],
  formula: ['公式', 'Equations'],
}
const artifact = (unit: StudyUnit) => unit === 'table' || unit === 'formula'
const label = (hit: StudyHit) => (hit.unit === 'table' ? x('表格', 'Table') : x('公式', 'Equation'))
const prefix = (hit: StudyHit) => label(hit) + x(' · 已核对', ' · Reviewed') + '\n'
const asClip = (hit: StudyHit): StudyClip => ({
  page: hit.page,
  text: hit.text,
  kind:
    hit.chapter === 'methods'
      ? 'method'
      : hit.chapter === 'intro'
        ? 'intro'
        : hit.chapter === 'results'
          ? 'result'
          : 'note',
  ...(hit.rect ? { rects: [hit.rect] } : {}),
})

type Continuation = { hit: StudyHit; start: number }
type Review = { draft: string; continuations: Continuation[]; rows: number }
type JoinedClip = StudyClip & { tableReview?: Review }
const textHeader = (cells: string[]) =>
  cells.some((v) => /\p{L}/u.test(v)) && !cells.some((v) => /^[−+±\d.–<≥>≤-]/.test(v.trim()))
const exactRow = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v.trim() === b[i]!.trim())

/** Header rows are allowed to span multiple levels. Never skip a numeric
 * repeat, or silently swap identically named columns. Reorder only a
 * uniquely labelled, single tier when the reader explicitly joins. */
export function studyContinuation(rows: string[][], next: string[][]) {
  const header = rows[0],
    incoming = next[0]
  if (!header || !incoming || next.some((r) => r.length !== header.length)) return
  const names = header.map((s) => s.trim()),
    other = incoming.map((s) => s.trim())
  const unique = (r: string[]) => textHeader(r) && r.every(Boolean) && new Set(r).size === r.length
  let aligned = next
  let reordered = false
  if (unique(names) && unique(other) && !exactRow(names, other)) {
    const map = names.map((v) => other.indexOf(v))
    if (!map.includes(-1)) {
      if ((rows[1] && textHeader(rows[1])) || (next[1] && textHeader(next[1]))) return
      aligned = next.map((row) => map.map((j) => row[j]!))
      reordered = true
    } else return
  }
  let skip = 0
  while (
    skip < 4 &&
    skip < rows.length - 1 &&
    skip < aligned.length - 1 &&
    textHeader(rows[skip]!) &&
    exactRow(rows[skip]!, aligned[skip]!)
  )
    skip++
  // A shared top label does not make two differently labelled sub-tables compatible.
  if (
    skip &&
    rows[skip] &&
    aligned[skip] &&
    textHeader(rows[skip]!) &&
    textHeader(aligned[skip]!) &&
    !exactRow(rows[skip]!, aligned[skip]!)
  )
    return
  return { data: [...rows, ...aligned.slice(skip)], skip, reordered }
}
export function combineStudyTables(rows: string[][], next: string[][]) {
  return studyContinuation(rows, next)?.data
}

function Candidate({
  hit,
  source,
  paper,
  onClip,
  locate,
  back,
}: Pick<Props, 'paper' | 'onClip' | 'locate'> & {
  hit: StudyHit
  source?: Review | undefined
  back: () => void
}) {
  const isTable = hit.unit === 'table'
  const original = useMemo(
    () =>
      isTable
        ? (structureTable(hit.text)
            ?.map((row) => row.join('\t'))
            .join('\n') ?? hit.text)
        : hit.text,
    [hit, isTable],
  )
  const [draft, set] = useState(source?.draft ?? original)
  const [verified, verify] = useState(!!source)
  const [saved, save] = useState(!!source)
  const [raw, rawMode] = useState(false)
  const [continuations, join] = useState<Continuation[]>(source?.continuations ?? [])
  const [mappedRows, setMappedRows] = useState(source?.rows ?? 0)
  const joined = continuations.map((row) => row.hit)
  const [lookAhead, look] = useState(false)
  const last = joined.at(-1) ?? hit
  const candidates = useMemo(
    () => (lookAhead ? searchStudyStructure([paper], '', { unit: 'table', page: last.page + 1, limit: 25 }) : []),
    [paper.pages, lookAhead, last],
  )
  const editor = useRef<HTMLTextAreaElement>(null)
  const rows = useMemo(() => (isTable ? structureTable(draft) : undefined), [draft, isTable])
  const changed = joined.some(
    (item) => item.paperId !== paper.id || !paper.pages[item.page - 1]?.text.includes(item.text),
  )
  const valid = !changed && (!isTable || !!rows) && !!draft.trim() && draft.length <= 9800 && hit.text.length <= 20000
  const change = (text: string, append = false) => {
    if (joined.length && !append && (raw || !small || structureTable(text)?.length !== mappedRows)) setMappedRows(0)
    set(text)
    verify(false)
    save(false)
  }
  const small = rows && rows.length <= 75 && rows[0]!.length <= 24 && rows.length * rows[0]!.length <= 360
  const joinedLabel = joined.length
    ? x('跨页表格', 'Joined table') + ' · ' + goLabel(hit.page) + ' – ' + goLabel(last.page)
    : ''
  const copy = (joinedLabel ? joinedLabel + ' · ' + x('已核对', 'Reviewed') + '\n' : prefix(hit)) + draft
  const mapped = !!joined.length && mappedRows === rows?.length
  const download = (withPages: boolean) => {
    if (!rows || !verified || !valid || (withPages && !mapped)) return
    const file =
      paper.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 90) +
      '-p' +
      hit.page +
      (joined.length ? '-p' + last.page : '') +
      (withPages ? '-rows.csv' : '-table.csv')
    const tagged = withPages
      ? [
          ['PDF page', ...rows[0]!.map((_v, i) => 'C' + (i + 1))],
          ...rows.map((row, i) => [
            String(continuations.findLast((part) => part.start <= i)?.hit.page ?? hit.page),
            ...row,
          ]),
        ]
      : rows
    downloadText(file, 'text/csv;charset=utf-8', safeCsv(tagged))
  }
  return (
    <>
      <div className="study-reader-action-row">
        <Button size="xs" variant="ghost" onClick={back}>
          {x('‹ 返回列表', '‹ Results')}
        </Button>
        <strong>
          {label(hit)} · {goLabel(hit.page)}
        </strong>
        <Button size="xs" variant="text" onClick={() => locate(hit)}>
          {x('定位原文', 'Locate')}
        </Button>
      </div>
      <p className="hint">
        {isTable
          ? x(
              '按文字对齐推测行列。请逐项核对表头、单位、空值和正负号。',
              'Inferred from aligned text. Check headers, units, missing cells and signs.',
            )
          : x(
              '请核对上下标、分数线和运算符。保留文字形式，可手动补写 LaTeX。',
              'Check indices, fractions and operators. Correct the text or enter LaTeX.',
            )}
      </p>
      {!isTable && original.includes(') / (') && (
        <p className="caveat">
          {x(
            '分式按原页横线和字形位置重建。括号表示推断的范围，请核对分子、分母、根号和上划线。',
            'Rebuilt from line and glyph positions. Parentheses indicate inferred scope. Check operands, radicals and overbars.',
          )}
        </p>
      )}
      <details>
        <summary>{x('原始候选', 'Original candidate')}</summary>
        <pre>{hit.text}</pre>
      </details>
      {isTable && (
        <div className="study-reader-action-row">
          {rows && (
            <span>
              {rows.length} × {rows[0]!.length}
            </span>
          )}
          {small && (
            <Button size="xs" variant="ghost" onClick={() => rawMode(!raw)}>
              {raw ? x('逐格核对', 'Edit cells') : x('编辑制表符文本', 'Edit TSV')}
            </Button>
          )}
        </div>
      )}
      {isTable && rows && (
        <>
          {!!joined.length && (
            <div className="study-reader-action-row">
              <strong>{joinedLabel}</strong>
              {joined.map((piece) => (
                <Button key={piece.page} size="xs" variant="text" onClick={() => locate(piece)}>
                  {goLabel(piece.page)}
                </Button>
              ))}
            </div>
          )}
          {!!joined.length && !mapped && (
            <p className="hint">
              {x(
                '整表文本或行数已变更，不能附加原页码。可重置后重新拼接。',
                'The table text or row count changed. Reset and rejoin to export page numbers.',
              )}
            </p>
          )}
          {changed && (
            <p role="alert" className="caveat">
              {x('续页文字有变化，请重置为候选后重新拼接。', 'A continuation changed. Reset and join again.')}
            </p>
          )}
          {last.page < paper.pages.length && (
            <Button size="xs" variant="ghost" aria-expanded={lookAhead} onClick={() => look(!lookAhead)}>
              {x('查看下一页续表', 'Check next page for continuation')}
            </Button>
          )}
          {lookAhead && (
            <>
              <p className="hint">
                {x(
                  '先核对表号、单位和列顺序。重复表头将略去，唯一列名可按首页顺序对齐。',
                  'Verify the table number, units and columns. Repeated headers are skipped. Unique labels may be reordered.',
                )}
              </p>
              {!candidates.length && (
                <p className="hint">
                  {x('下一页未识别到表格，可手动编辑制表符文本。', 'No candidate. You can edit TSV manually.')}
                </p>
              )}
              {candidates.map((candidate, i) => {
                const next = structureTable(candidate.text)
                const plan = next && studyContinuation(rows, next)
                const merged = plan?.data
                const combined = merged?.map((row) => row.join('\t')).join('\n')
                return (
                  <div key={i}>
                    <pre>{candidate.text.slice(0, 200)}</pre>
                    {plan && (
                      <p className="hint">
                        {plan.skip
                          ? x('相同表头 · 略过 ' + plan.skip + ' 行', 'Matching header · skip ' + plan.skip + ' rows')
                          : x('仅列数相同，请逐列检查', 'Width match only. Check each column.')}
                        {plan.reordered && x(' · 将按列名调序', ' · Reorder by name')}
                      </p>
                    )}
                    <div className="study-reader-action-row">
                      <Button size="xs" variant="text" onClick={() => locate(candidate)}>
                        {x('查看原页', 'View source')} · {goLabel(candidate.page)}
                      </Button>
                      <Button
                        size="xs"
                        variant="secondary"
                        disabled={!combined || combined.length > 9800}
                        onClick={() => {
                          if (!combined) return
                          change(combined, true)
                          setMappedRows(!joined.length || mapped ? merged!.length : 0)
                          join([...continuations, { hit: candidate, start: rows.length }])
                          look(false)
                          locate(candidate)
                        }}
                      >
                        {combined ? x('追加此表', 'Append rows') : x('列数或表头不一致', 'Column or header mismatch')}
                      </Button>
                    </div>
                  </div>
                )
              })}
            </>
          )}
        </>
      )}
      {isTable && small && !raw ? (
        <div className="study-reader-grid">
          <table aria-label={x('候选表格', 'Candidate table')}>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c}>
                      <input
                        className="control control-integrated"
                        aria-label={x('行 ' + (r + 1) + ' 列 ' + (c + 1), 'Row ' + (r + 1) + ' column ' + (c + 1))}
                        value={cell}
                        data-hint-anchor=""
                        data-tooltip={cell}
                        onChange={(event) => {
                          const next = rows.map((row) => row.slice())
                          next[r]![c] = event.target.value
                          change(next.map((line) => line.join('\t')).join('\n'))
                        }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {isTable && (
            <p className="hint">
              {x('列之间用制表符分开，行之间用换行分开。', 'Separate columns with tabs and rows with newlines.')}
            </p>
          )}
          <textarea
            ref={editor}
            className="control"
            spellCheck={false}
            rows={isTable ? 9 : 4}
            value={draft}
            maxLength={9800}
            aria-label={isTable ? x('表格文本', 'Table text') : x('公式文本', 'Equation text')}
            onChange={(event) => change(event.target.value)}
          />
          {isTable && (
            <div className="study-reader-action-row">
              <Button
                size="xs"
                variant="ghost"
                disabled={draft.length >= 9800}
                onClick={() => {
                  const el = editor.current
                  if (!el) return
                  const at = el.selectionStart
                  change(draft.slice(0, at) + '\t' + draft.slice(el.selectionEnd))
                  requestAnimationFrame(() => {
                    el.focus()
                    el.setSelectionRange(at + 1, at + 1)
                  })
                }}
              >
                {x('插入制表符', 'Insert tab')}
              </Button>
            </div>
          )}
        </>
      )}
      {!valid && (
        <span role="alert" className="caveat">
          {x(
            '请检查行列是否齐全，校订内容最多 9,800 字符。',
            'Check row widths. Edited text is limited to 9,800 characters.',
          )}
        </span>
      )}
      <label className="study-reader-action-row">
        <input
          type="checkbox"
          disabled={!valid}
          checked={verified}
          onChange={(event) => verify(event.target.checked)}
        />
        {x('我已对照原页核查', 'I checked the original page')}
      </label>
      <div className="study-reader-action-row">
        <Button
          size="sm"
          variant="primary"
          disabled={!valid || !verified || saved}
          onClick={() => {
            const clip: JoinedClip = { ...asClip(hit), note: copy }
            if (rows && joined.length) clip.tableReview = { draft, continuations, rows: mappedRows }
            onClip(clip, 'save')
            save(true)
          }}
        >
          {saved ? x('已存为摘录', 'Saved') : x('存为摘录', 'Save excerpt')}
        </Button>
        {isTable && (
          <Button size="sm" variant="outline" disabled={!valid || !verified} onClick={() => download(false)}>
            {x('导出 CSV', 'Export CSV')}
          </Button>
        )}
        {mapped && (
          <Button size="sm" variant="outline" disabled={!valid || !verified} onClick={() => download(true)}>
            {x('附页码导出 CSV', 'CSV with pages')}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={!valid || !verified}
          onClick={() => onClip({ ...asClip(hit), text: copy }, 'quote')}
        >
          {x('引用到会话', 'Quote in chat')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!valid || !verified}
          onClick={() => onClip({ ...asClip(hit), text: copy }, 'pin')}
        >
          {x('在 IDE 旁看', 'Pin to IDE')}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            join([])
            setMappedRows(0)
            look(false)
            change(original)
          }}
        >
          {x('重置为候选', 'Reset')}
        </Button>
      </div>
      <span className="hint">
        {x(
          '保存后保留首页候选和校订稿。跨页表格会注明页码范围，原 PDF 保持不变。',
          'The note keeps the first candidate, edited text and page range. The PDF stays intact.',
        )}
      </span>
    </>
  )
}

/** One shared search path for the comparison pane and library-wide reuse. */
export function StudyStructure({ paper, page, marks, locate, onClip, edit }: Props) {
  const [unit, choose] = useState<StudyUnit>('heading')
  const [chapter, filter] = useState<StudyChapter | ''>('')
  const [local, scope] = useState(false)
  const [term, set] = useState('')
  const [limit, more] = useState(30)
  const [active, open] = useState<StudyHit>()
  const [saved, success] = useState<number>()
  const query = useDeferredValue(term)
  const at = local ? page : undefined
  useEffect(() => {
    more(30)
    success(undefined)
  }, [query, unit, chapter, at, paper.pages])
  const hits = useMemo(
    () =>
      searchStudyStructure([paper], query, {
        unit,
        limit: limit + 1,
        ...(at !== undefined ? { page: at } : {}),
        ...(chapter ? { chapter } : {}),
      }),
    [paper.pages, paper.abstract, unit, limit, query, chapter, at],
  )
  const row = paper.pages[page - 1]
  const layout = row?.origin === 'native' ? row.layout : undefined
  useEffect(() => {
    if (active && !paper.pages[active.page - 1]?.text.includes(active.text)) open(undefined)
  }, [paper.pages])
  const reviewed = (hit: StudyHit) => {
    const heading =
      hit.unit === 'table' ? /^(?:表格 · 已核对|Table · Reviewed)\n/ : /^(?:公式 · 已核对|Equation · Reviewed)\n/
    const mark = marks.find(
      (m) =>
        m.paperId === paper.id &&
        m.page === hit.page &&
        m.text === hit.text &&
        m.note &&
        (heading.test(m.note) || (hit.unit === 'table' && !!(m as JoinedClip).tableReview)) &&
        (!hit.rect || !m.rects || hit.rect.every((v, i) => v === m.rects?.[0]?.[i])),
    )
    if (!mark?.note) return
    const record = (mark as JoinedClip).tableReview
    if (
      record &&
      Array.isArray(record.continuations) &&
      typeof record.draft === 'string' &&
      record.continuations.every((part) => typeof part?.hit?.text === 'string') &&
      mark.note.endsWith('\n' + record.draft)
    )
      return record
    if (heading.test(mark.note)) return { draft: mark.note.replace(heading, ''), continuations: [], rows: 0 }
  }
  return (
    <section className="study-reader-structure" aria-label={x('文献结构', 'Paper structure')}>
      <div className="study-reader-action-row">
        <strong>{x('结构解析', 'Structure')}</strong>
        <span className="hint">
          {goLabel(page)}
          {layout
            ? ' · ' + layout.columns + x(' 栏', ' col.')
            : row?.origin === 'ocr'
              ? ' · OCR'
              : row?.origin === 'edited'
                ? x(' · 已校正', ' · Edited')
                : ''}
        </span>
        <Button size="xs" variant="text" onClick={edit}>
          {x('校正本页', 'Edit page')}
        </Button>
      </div>
      {active ? (
        <Candidate
          hit={active}
          source={reviewed(active)}
          paper={paper}
          locate={locate}
          onClip={onClip}
          back={() => open(undefined)}
        />
      ) : (
        <>
          {!!layout?.lineNumbers?.length && (
            <details>
              <summary>
                {x('已分离的稿件行号', 'Separated manuscript line numbers')} · {layout.lineNumbers.length}
              </summary>
              <pre>{layout.lineNumbers.join(' ')}</pre>
            </details>
          )}
          {!!layout?.running.length && (
            <details>
              <summary>
                {x('已分离的页眉页脚', 'Separated headers and footers')} · {layout.running.length}
              </summary>
              <pre>{layout.running.join('\n')}</pre>
            </details>
          )}
          <div className="study-reader-action-row">
            {(Object.keys(units) as StudyUnit[]).map((key) => (
              <Button
                key={key}
                variant={key === unit ? 'secondary' : 'ghost'}
                aria-pressed={key === unit}
                size="sm"
                onClick={() => choose(key)}
              >
                {x(...units[key])}
              </Button>
            ))}
          </div>
          <div className="study-reader-action-row">
            <select
              className="control"
              aria-label={x('检索范围', 'Search scope')}
              value={local ? 'page' : 'all'}
              onChange={(e) => scope(e.target.value === 'page')}
            >
              <option value="all">{x('全文', 'Paper')}</option>
              <option value="page">{x('本页', 'Page')}</option>
            </select>
            <select
              className="control"
              aria-label={x('筛选章节', 'Filter section')}
              value={chapter}
              onChange={(e) => filter(e.target.value as StudyChapter | '')}
            >
              <option value="">{x('全部章节', 'All sections')}</option>
              {(Object.keys(sections) as StudyChapter[]).map((key) => (
                <option key={key} value={key}>
                  {x(...sections[key])}
                </option>
              ))}
            </select>
          </div>
          <input
            type="search"
            className="control"
            aria-label={x('在结构中查找', 'Search structure')}
            placeholder={x('按原文查找…', 'Find source text…')}
            value={term}
            maxLength={500}
            onChange={(e) => set(e.target.value)}
          />
          <p className="hint">
            {artifact(unit)
              ? x('候选结果可能有缺失，核查后再使用。', 'Candidates may be incomplete. Review before use.')
              : x('自动推断章节归属，按原文顺序排列。', 'Sections are inferred. Results follow reading order.')}
          </p>
          <div className="study-reader-pairs" key={unit + chapter + query + String(at)}>
            {!hits.length && (
              <p className="hint">
                {x(
                  '未找到匹配项。可切换章节或校正本页文字。',
                  'No matches. Try another section or edit the page text.',
                )}
              </p>
            )}
            {hits.slice(0, limit).map((hit, i) => (
              <article key={i}>
                <div className="study-reader-action-row">
                  <Button size="xs" variant="text" onClick={() => locate(hit)}>
                    {goLabel(hit.page)}
                  </Button>
                  <span className="hint">
                    {x(...sections[hit.chapter])}
                    {hit.origin === 'ocr' ? ' · OCR' : hit.origin === 'edited' ? x(' · 校正', ' · Edited') : ''}
                  </span>
                </div>
                {unit === 'heading' ? (
                  <Button variant="ghost" size="sm" className="study-reader-heading" onClick={() => locate(hit)}>
                    {hit.text}
                  </Button>
                ) : (
                  <>
                    {hit.text.length <= 900 ? (
                      <p>{hit.text}</p>
                    ) : (
                      <details>
                        <summary>
                          {hit.text.slice(0, 180)}… {x('展开全文', 'Show passage')} ({hit.text.length})
                        </summary>
                        <p>{hit.text}</p>
                      </details>
                    )}
                    <div className="study-reader-action-row">
                      {artifact(unit) ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            open(hit)
                            locate(hit)
                          }}
                        >
                          {reviewed(hit) ? x('查看校订版', 'Open review') : x('对照核查', 'Review')}
                        </Button>
                      ) : (
                        <>
                          <Button
                            size="xs"
                            variant="ghost"
                            disabled={hit.text.length > 20000 || saved === i}
                            onClick={() => {
                              onClip(asClip(hit), 'save')
                              success(i)
                            }}
                          >
                            {saved === i ? x('已摘录', 'Saved') : x('摘录', 'Save')}
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            disabled={hit.text.length > 20000}
                            onClick={() => onClip(asClip(hit), 'ask')}
                          >
                            {x('提问', 'Ask')}
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            disabled={hit.text.length > 20000}
                            onClick={() => onClip(asClip(hit), 'quote')}
                          >
                            {x('引用到会话', 'Quote in chat')}
                          </Button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </article>
            ))}
            {hits.length > limit && (
              <Button size="sm" variant="ghost" onClick={() => more(limit + 30)}>
                {x('继续显示', 'Show more')}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
