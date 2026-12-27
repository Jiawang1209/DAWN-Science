import { useEffect, useState, useRef } from 'react'
import { Button } from '../primitives.js'
import {
  connectCorpus,
  corpusSearch,
  getRecords,
  ingestCorpus,
  fromRecord,
  removeRecord,
  type Match,
  type ImportStats,
} from './corpus-store.js'
import { Modal, x, message, goLabel } from './common.js'
import './corpus.css'

export default function Corpus({
  close,
  bring,
  active,
}: {
  active: () => boolean
  close: () => void
  bring: (files: File[], page?: number) => void
}) {
  const [all, setAll] = useState<Match[]>([]),
    [found, results] = useState<Match[]>([])
  const [query, input] = useState(''),
    [error, warn] = useState(''),
    [busy, lock] = useState(false)
  const [position, move] = useState(0),
    [checking, scan] = useState(-1),
    [total, count] = useState(0)
  const [stats, progress] = useState<ImportStats>(),
    [paused, toggle] = useState(false)
  const [selected, choose] = useState<string[]>([]),
    [removing, remove] = useState('')
  const [stopped, stop] = useState(false)
  const db = useRef<IDBDatabase | undefined>(undefined),
    job = useRef<AbortController | undefined>(undefined),
    hold = useRef(false)
  const files = useRef<HTMLInputElement>(null)
  const pageSize = 40
  const refresh = async () => {
    if (db.current) setAll(await getRecords(db.current))
  }
  useEffect(() => {
    let live = true
    void connectCorpus()
      .then((store) => {
        if (!live) {
          store.close()
          return
        }
        db.current = store
        return refresh()
      })
      .catch((e) => warn(message(e)))
    return () => {
      live = false
      job.current?.abort()
      db.current?.close()
      db.current = undefined
    }
  }, [])
  useEffect(() => {
    move(0)
    remove('')
    if (!query.trim()) {
      results(all)
      scan(-1)
      return
    }
    const ctl = new AbortController()
    scan(0)
    results([])
    const timer = setTimeout(() => {
      if (!db.current) return
      void corpusSearch(
        db.current,
        all,
        query,
        ctl.signal,
        (n) => {
          if (!ctl.signal.aborted) scan(n)
        },
        active,
      )
        .then((rows) => {
          if (!ctl.signal.aborted) results(rows)
        })
        .catch((err) => {
          if (!ctl.signal.aborted) warn(message(err))
        })
        .finally(() => {
          if (!ctl.signal.aborted) scan(-1)
        })
    }, 220)
    return () => {
      clearTimeout(timer)
      ctl.abort()
    }
  }, [all, query, active])
  async function perform(fn: () => Promise<void>) {
    if (busy || !db.current) return
    lock(true)
    warn('')
    try {
      await fn()
    } catch (err) {
      warn(message(err))
    } finally {
      lock(false)
    }
  }
  const load = (rows: Match[], page?: number) =>
    perform(async () => {
      const selectedFiles: File[] = []
      for (const row of rows) selectedFiles.push(await fromRecord(db.current!, row))
      close()
      bring(selectedFiles, page)
    })
  function add(list: File[]) {
    const pdfs = list.filter((f) => /\.pdf$/i.test(f.name))
    if (!pdfs.length) {
      warn(x('未选择 PDF', 'No PDF selected'))
      return
    }
    void perform(async () => {
      const controller = new AbortController()
      job.current = controller
      count(pdfs.length)
      searchReset()
      toggle(false)
      hold.current = false
      stop(false)
      progress({ added: 0, skipped: 0, failed: 0, done: 0, errors: [] })
      try {
        await ingestCorpus(db.current!, pdfs, controller.signal, progress, () => hold.current, active)
      } finally {
        job.current = undefined
        stop(controller.signal.aborted)
        await refresh()
      }
    })
  }
  function searchReset() {
    input('')
    choose([])
    move(0)
  }
  function pick(directory: boolean) {
    const el = files.current!
    el.toggleAttribute('webkitdirectory', directory)
    el.click()
  }
  return (
    <Modal
      close={() => {
        if (!busy) close()
      }}
      title={x('批量全文库', 'Full-text archive')}
    >
      <div
        className="study-corpus"
        onDragOver={(e) => {
          e.preventDefault()
          e.stopPropagation()
        }}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          if (!busy) add([...e.dataTransfer.files])
        }}
      >
        <p>
          {x(
            '适合成批 PDF。按文件内容去重，单独保存本机副本和原生文本。只把选中的论文加入文献库精读、OCR 或对照提取。',
            'Index local PDF copies and native text separately. Select papers for reading, OCR and extraction.',
          )}
        </p>
        <div className="study-row">
          <input
            hidden
            type="file"
            multiple
            accept=".pdf"
            ref={files}
            data-testid="corpus-import"
            onChange={(e) => {
              add(Array.from(e.currentTarget.files ?? []))
              e.currentTarget.value = ''
            }}
          />
          <Button variant="outline" size="sm" disabled={busy} onClick={() => pick(false)}>
            {x('添加 PDF', 'Add PDFs')}
          </Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => pick(true)}>
            {x('索引文件夹', 'Index folder')}
          </Button>
          <strong data-testid="corpus-total">
            {all.length} {x('篇', 'papers')}
          </strong>
          <small>
            {all.reduce((s, r) => s + r.readable, 0)} / {all.reduce((s, r) => s + r.count, 0)}{' '}
            {x('页有文本', 'pages with text')}
          </small>
        </div>
        {stats && (
          <div role="status">
            {stopped ? x('已停止 · ', 'Stopped · ') : ''}
            {stats.done} / {total}　{x('新增', 'Added')} {stats.added}　{x('重复', 'Reused')} {stats.skipped}　
            {x('失败', 'Failed')} {stats.failed}
            {busy && job.current && (
              <>
                <Button
                  size="sm"
                  onClick={() => {
                    hold.current = !paused
                    toggle(!paused)
                  }}
                >
                  {paused ? x('继续', 'Resume') : x('暂停', 'Pause')}
                </Button>
                <Button size="sm" onClick={() => job.current?.abort()}>
                  {x('停止', 'Stop')}
                </Button>
              </>
            )}
            {stats.errors.length > 0 && (
              <details>
                <summary>{x('查看前 30 条异常', 'First 30 failures')}</summary>
                {stats.errors.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </details>
            )}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="study-row">
          <input
            type="search"
            className="control"
            placeholder={x('检索题名、DOI 或全文短语', 'Search metadata or exact phrase')}
            aria-label={x('检索批量全文库', 'Search archive')}
            value={query}
            maxLength={512}
            disabled={busy}
            onChange={(e) => input(e.target.value)}
          />
          <Button
            size="sm"
            variant="primary"
            disabled={busy || !selected.length}
            onClick={() => load(all.filter((r) => selected.includes(r.id)))}
          >
            {x('加入文献库', 'Add to library')} · {selected.length}/20
          </Button>
          {!!selected.length && (
            <Button size="sm" onClick={() => choose([])}>
              {x('取消选择', 'Deselect')}
            </Button>
          )}
        </div>
        <div className="study-row">
          <span data-testid="corpus-count">
            {checking >= 0
              ? x('检索中', 'Searching') + ' ' + checking + ' / ' + all.length
              : x('找到', 'Found') + ' ' + found.length}
          </span>
          <Button size="sm" disabled={position === 0} onClick={() => move(position - 1)}>
            {x('上页', 'Previous')}
          </Button>
          {position + 1} / {Math.max(1, Math.ceil(found.length / pageSize))}
          <Button size="sm" disabled={(position + 1) * pageSize >= found.length} onClick={() => move(position + 1)}>
            {x('下页', 'Next')}
          </Button>
        </div>
        <div className="corpus-list" key={position + '-' + query}>
          {found.slice(position * pageSize, (position + 1) * pageSize).map((row) => (
            <article key={row.id}>
              <input
                type="checkbox"
                aria-label={row.title}
                checked={selected.includes(row.id)}
                disabled={busy || (!selected.includes(row.id) && selected.length >= 20)}
                onChange={(e) =>
                  choose(e.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id))
                }
              />
              <div>
                <strong>{row.title}</strong>
                <small>
                  {[row.year, row.doi, row.name, row.readable + ' / ' + row.count + x(' 页', ' pages')]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                {row.page && (
                  <p>
                    {goLabel(row.page)}　{row.context}
                  </p>
                )}
                {removing === row.id && (
                  <p>
                    {x(
                      '只删除批量库内的副本和索引。保留源文件和精读库。',
                      'Delete only the indexed copy. Keep originals and reading copies.',
                    )}
                    <Button
                      size="xs"
                      disabled={busy}
                      onClick={() =>
                        perform(async () => {
                          await removeRecord(db.current!, row.id)
                          choose(selected.filter((id) => id !== row.id))
                          await refresh()
                        })
                      }
                    >
                      {x('确认移除', 'Confirm removal')}
                    </Button>
                    <Button size="xs" onClick={() => remove('')}>
                      {x('取消', 'Cancel')}
                    </Button>
                  </p>
                )}
              </div>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => load([row], row.page)}>
                {x('加入并精读', 'Add and read')}
              </Button>
              <Button size="xs" variant="ghost" disabled={busy} onClick={() => remove(row.id)}>
                {x('移除', 'Remove')}
              </Button>
            </article>
          ))}
        </div>
      </div>
    </Modal>
  )
}
