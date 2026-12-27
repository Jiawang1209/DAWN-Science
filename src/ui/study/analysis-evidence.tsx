import { useEffect, useState } from 'react'
import type { LinkedEvidence } from '../../protocol/literature-window.js'
import { Button } from '../primitives.js'
import { goLabel, message, Modal, x } from './common.js'
import type { StudyPaper } from './types.js'

// Separate storage prevents analysis snapshots from becoming quoted source
// text, AI reading material, or paper annotations in a bibliography export.
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('dawn-study-local-analysis', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('evidence', { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function records(change?: { put: LinkedEvidence } | { remove: string }): Promise<LinkedEvidence[]> {
  const db = await database()
  try {
    return await new Promise<LinkedEvidence[]>((resolve, reject) => {
      const tx = db.transaction('evidence', change ? 'readwrite' : 'readonly')
      const table = tx.objectStore('evidence')
      if (change && 'put' in change) table.put(change.put)
      if (change && 'remove' in change) table.delete(change.remove)
      const all = table.getAll()
      tx.oncomplete = () => resolve(all.result.sort((a, b) => b.at - a.at))
      tx.onabort = () => reject(tx.error || Error('Storage aborted'))
    })
  } finally {
    db.close()
  }
}

function Evidence({ item, paper }: { item: LinkedEvidence; paper: StudyPaper | undefined }) {
  return (
    <section className="study-linked-result">
      <strong>
        {paper?.title || x('原文献已不可用', 'Paper unavailable')} · {goLabel(item.page)}
      </strong>
      <small>
        {item.project} · {item.session} · {new Date(item.at).toLocaleString()}
      </small>
      <span>{item.label}</span>
      <pre>{item.text}</pre>
      <details>
        <summary>{x('摘录指纹', 'Excerpt fingerprint')}</summary>
        <small>SHA-256 · {item.fingerprint}</small>
      </details>
    </section>
  )
}

export function AnalysisEvidence({
  papers,
  visible,
  close,
  open,
}: {
  papers: StudyPaper[]
  open: (id: string, page?: number, text?: string) => void
  visible: boolean
  close: () => void
}) {
  const [queue, enqueued] = useState<LinkedEvidence[]>([])
  const [list, update] = useState<LinkedEvidence[]>([])
  const [error, setError] = useState('')
  const [busy, lock] = useState(false)
  const [query, filter] = useState('')
  const [removing, remove] = useState('')
  const next = queue[0]
  const paper = papers.find((p) => p.id === next?.paperId)
  const [last, saved] = useState('')
  useEffect(() => window.literature?.onEvidence((item) => enqueued((prev) => [...prev, item])), [])
  useEffect(() => {
    if (!visible || next) return
    let current = true
    setError('')
    remove('')
    void records().then(
      (rows) => {
        if (current) update(rows)
      },
      (e) => {
        if (current) setError(message(e))
      },
    )
    return () => {
      current = false
    }
  }, [visible, next])
  const dismiss = () => {
    if (busy) return
    if (next) enqueued((items) => items.slice(1))
    else {
      filter('')
      close()
    }
    setError('')
  }
  async function commit(change: { put: LinkedEvidence } | { remove: string }) {
    if (busy) return
    lock(true)
    setError('')
    try {
      update(await records(change))
      remove('')
      if ('put' in change) {
        saved(change.put.id)
        enqueued((items) => items.slice(1))
      }
    } catch (e) {
      setError(message(e))
    } finally {
      lock(false)
    }
  }
  if (!next && !visible) return null
  const rows = list.filter((row) =>
    [papers.find((p) => p.id === row.paperId)?.title, row.project, row.session, row.label, row.text]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase()),
  )
  return (
    <Modal
      title={next ? x('确认关联分析证据', 'Confirm analysis link') : x('关联分析证据', 'Linked analysis evidence')}
      close={dismiss}
    >
      <p>
        {x(
          '这些摘录独立保存在本机，不视为论文原文，不参与文献问答或自动提取。',
          'Stored separately on this device. Excluded from article text, literature Q&A and automatic extraction.',
        )}
      </p>
      {error && <p role="alert">{error}</p>}
      {next ? (
        <>
          <Evidence item={next} paper={paper} />
          {!paper && <p role="alert">{x('找不到对应文献，无法关联。', 'Cannot link to a missing paper.')}</p>}
          <div className="study-actions">
            <Button disabled={busy} onClick={dismiss}>
              {x('放弃', 'Discard')}
            </Button>
            <Button variant="primary" disabled={busy || !paper} onClick={() => void commit({ put: next })}>
              {x('保存关联证据', 'Save link')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="study-row">
            <input
              className="control"
              type="search"
              placeholder={x('筛选论文、项目、会话或输出', 'Filter by paper, project, session or output')}
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
            <span>{rows.length}</span>
          </div>
          {!rows.length && (
            <p>
              {x(
                '在主窗口的文献参考或 IDE 旁读中选择「关联分析证据」，确认后可在此回看。',
                'Choose Link analysis evidence in the main window’s reference panel, then review and save here.',
              )}
            </p>
          )}
          {rows.map((row) => {
            const original = papers.find((p) => p.id === row.paperId)
            return (
              <article key={row.id}>
                <Evidence item={row} paper={original} />
                <div className="study-actions">
                  <Button
                    disabled={!original}
                    onClick={() => {
                      dismiss()
                      open(row.paperId, row.page)
                    }}
                  >
                    {x('回文献原页', 'Open source')}
                  </Button>
                  {removing === row.id ? (
                    <>
                      <Button onClick={() => remove('')}>{x('取消', 'Cancel')}</Button>
                      <Button disabled={busy} onClick={() => void commit({ remove: row.id })}>
                        {x('确认移除此摘录', 'Confirm removal')}
                      </Button>
                    </>
                  ) : (
                    <Button onClick={() => remove(row.id)}>{x('移除关联', 'Remove link')}</Button>
                  )}
                  {last === row.id && <small>{x('已保存在本机', 'Saved locally')}</small>}
                </div>
              </article>
            )
          })}
        </>
      )}
    </Modal>
  )
}
