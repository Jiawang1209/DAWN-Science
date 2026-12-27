import { useEffect, useMemo, useState } from 'react'
import { Button } from '../primitives.js'
import { zoteroDOI, type ZoteroFields, type ZoteroPreview, type ZoteroRow } from '../../protocol/study-zotero.js'
import { message, x } from './common.js'
import { emptyPaper } from './model.js'
import type { StudyPaper } from './types.js'
import { downloadText } from './storage.js'
import { journalRIS } from './zotero-ris.js'
import './zotero-sync.css'

export interface SyncProps {
  papers: StudyPaper[]
  commit: (expected: StudyPaper | undefined, next: StudyPaper) => Promise<void>
}
type Pair = { local?: StudyPaper; remote?: ZoteroRow; conflict: boolean; doi: string }
export function matchedReferences(local: StudyPaper[], remote: ZoteroRow[]) {
  const matches = new Map<string, Pair>()
  for (const p of local) {
    const doi = zoteroDOI(p.doi)
    if (!doi) continue
    const next = matches.get(doi) ?? { doi, conflict: false }
    if (next.local || p.archived) next.conflict = true
    next.local = p
    matches.set(doi, next)
  }
  for (const p of remote) {
    const doi = zoteroDOI(p.doi)
    if (!doi) continue
    const next = matches.get(doi) ?? { doi, conflict: false }
    if (next.remote) next.conflict = true
    next.remote = p
    matches.set(doi, next)
  }
  return [...matches.values()].sort((a, b) => Number(b.remote != null) - Number(a.remote != null))
}
const labels = {
  title: ['题名', 'Title'],
  authors: ['作者', 'Authors'],
  year: ['年份', 'Year'],
  journal: ['期刊', 'Journal'],
  abstract: ['摘要', 'Abstract'],
} as const
const fields = Object.keys(labels) as (keyof ZoteroFields)[]
export function ZoteroSync({ papers, commit }: SyncProps) {
  const [user, editUser] = useState('')
  const [busy, working] = useState(false)
  const [preview, set] = useState<ZoteroPreview>()
  const [query, search] = useState('')
  const [status, report] = useState('')
  const [doi, pick] = useState('')
  const [push, direction] = useState(false)
  const [chosen, select] = useState<(keyof ZoteroFields)[]>([])
  const api = window.literature
  useEffect(
    () => () => {
      void api?.zotero({ op: 'disconnect' }).catch(() => {})
    },
    [api],
  )
  const comparisons = useMemo(() => (preview ? matchedReferences(papers, preview.rows) : []), [papers, preview])
  const filtered = comparisons.filter((p) =>
    [p.doi, p.local?.title, p.remote?.title].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const selected = filtered.find((p) => p.doi === doi)
  const local = selected?.local,
    remote = selected?.remote
  const source = push ? local : remote,
    target = push ? remote : local
  const incoming = (key: keyof ZoteroFields) => source?.[key]?.trim() ?? ''
  const allowed = (key: keyof ZoteroFields) =>
    !!incoming(key) &&
    incoming(key) !== target?.[key]?.trim() &&
    !(push && remote && (key === 'authors' || key === 'year') && target?.[key])
  const valid =
    selected &&
    !(push && preview?.desktop) &&
    !selected.conflict &&
    !!source &&
    chosen.length &&
    chosen.every(allowed) &&
    (!!target || chosen.includes('title')) &&
    !(push && !remote && preview?.partial)
  function reset() {
    set(undefined)
    pick('')
    select([])
    search('')
    report('')
  }
  async function read(desktop = false) {
    if (!api || busy) return
    reset()
    working(true)
    try {
      const data = await api.zotero(desktop ? { op: 'desktop' } : { op: 'read', user })
      set(data.preview)
    } catch (error) {
      report(message(error))
    } finally {
      working(false)
    }
  }
  async function sync() {
    if (!api || !preview || busy || !valid) return
    const changes = Object.fromEntries(chosen.map((key) => [key, incoming(key)]))
    working(true)
    report('')
    try {
      if (push) {
        const result = await api.zotero({ op: 'write', id: preview.id, key: remote?.key ?? '', doi, changes })
        if (result.ok) {
          reset()
          report(x('Zotero 已写入。再次同步前请重新读取。', 'Saved in Zotero. Reload before another transfer.'))
        }
      } else {
        const record = local ?? { ...emptyPaper(crypto.randomUUID(), incoming('title')), doi, tags: ['Zotero'] }
        await commit(local, { ...record, ...changes, modified: Date.now() })
        select([])
        report(x('所选字段已存入 DAWN。', 'Saved selected fields to DAWN.'))
      }
    } catch (error) {
      report(message(error))
    } finally {
      working(false)
    }
  }
  return (
    <section className="study-zsync">
      <div className="study-row">
        <Button size="sm" variant="outline" disabled={busy || !!preview} onClick={() => void read(true)}>
          {x('读取本机 Zotero', 'Read Zotero desktop')}
        </Button>
        <small>
          {x(
            '本机只读，需在 Zotero 高级设置中允许通信。可导出单篇 RIS，不发送密钥。',
            'Read-only, no API key. Enable local communication in Zotero advanced settings. Export individual RIS records.',
          )}
        </small>
      </div>
      {!preview?.desktop && (
        <p>
          {x(
            '按 DOI 逐篇同步个人库的期刊题录。选取仅含 API 密钥的 .txt 后，主进程直接连接 api.zotero.org，最多保留密钥 10 分钟。关闭或断开会清除。',
            'Sync personal journal articles by DOI. Select a .txt containing only the API key. The main process contacts api.zotero.org. It forgets the key on disconnect, close or after 10 minutes.',
          )}
        </p>
      )}
      <div className="study-row">
        {!preview?.desktop && (
          <>
            <input
              className="control"
              inputMode="numeric"
              autoComplete="off"
              placeholder={x('Zotero 用户编号', 'Zotero user ID')}
              aria-label={x('Zotero 用户编号', 'Zotero user ID')}
              disabled={busy || !!preview}
              value={user}
              onChange={(e) => editUser(e.target.value.trim())}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !/^[1-9]\d{0,14}$/.test(user)}
              onClick={() => void read()}
            >
              {busy ? x('处理中…', 'Working…') : x('选择密钥文件并读取', 'Choose key file and read')}
            </Button>
          </>
        )}
        {(preview || busy) && (
          <Button
            size="sm"
            onClick={() => {
              reset()
              void api?.zotero({ op: 'disconnect' }).catch(() => {})
            }}
          >
            {x('断开', 'Disconnect')}
          </Button>
        )}
      </div>
      <small>
        {x(
          '插件设置需开启文献读取，写入还需保存权限。仅同步勾选的非空字段。无删除、附件或笔记同步，不直接改 SQLite。',
          'Enable literature reads and, for pushes, saves. Only checked non-empty fields transfer. No deletions, attachments, notes or direct SQLite writes.',
        )}
      </small>
      {status && <p role="status">{status}</p>}
      {preview && (
        <>
          <strong>
            Zotero · {preview.rows.length} / {preview.total}　
            {preview.desktop
              ? x('本机含 DOI 的记录', 'Desktop records with DOI')
              : x('可识别 DOI 的云端记录', 'Online records with DOI')}{' '}
            · {preview.rows.filter((r) => !!r.doi).length}
          </strong>
          {preview.partial && (
            <small>{x('仅载入部分记录，禁止向 Zotero 新增。', 'Partial library. New uploads disabled.')}</small>
          )}
          <input
            className="control"
            type="search"
            aria-label={x('按题名或 DOI 筛选', 'Filter by title or DOI')}
            placeholder={x('按题名或 DOI 筛选', 'Filter by title or DOI')}
            value={query}
            disabled={busy}
            onChange={(e) => {
              search(e.target.value)
              pick('')
              select([])
            }}
          />
          <div className="study-zsync-list">
            {filtered.slice(0, 80).map((pair) => (
              <button
                type="button"
                key={pair.doi}
                disabled={busy}
                aria-pressed={pair === selected}
                onClick={() => {
                  pick(pair.doi)
                  select([])
                  direction(!pair.remote && !preview.desktop)
                  report('')
                }}
              >
                <small>
                  {pair.conflict
                    ? x('重复或已归档', 'Duplicate or archived')
                    : pair.local && pair.remote
                      ? x('两边均有', 'Both')
                      : pair.local
                        ? 'DAWN'
                        : 'Zotero'}
                </small>
                <span>
                  {pair.local?.title || pair.remote?.title} · {pair.doi}
                </span>
              </button>
            ))}
          </div>
          <small>
            {x(
              '仅列出有效 DOI，最多显示前 80 项，可用检索缩小范围。',
              'Valid DOIs only. First 80 matches shown. Refine using the filter.',
            )}
          </small>
          {selected?.conflict ? (
            <p>{x('存在重复或归档记录，请先在原库核查。', 'Resolve duplicates or archived records before syncing.')}</p>
          ) : (
            selected && (
              <>
                <div className="study-actions">
                  <Button
                    size="sm"
                    variant={!push ? 'primary' : 'outline'}
                    disabled={busy || !remote}
                    onClick={() => {
                      direction(false)
                      select([])
                    }}
                  >
                    Zotero → DAWN
                  </Button>
                  {preview.desktop ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || !local}
                      onClick={() => {
                        if (local)
                          downloadText(
                            'DAWN-journal.ris',
                            'application/x-research-info-systems;charset=utf-8',
                            journalRIS(local),
                          )
                      }}
                    >
                      {x('导出 DAWN 题录 RIS', 'Export DAWN record as RIS')}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant={push ? 'primary' : 'outline'}
                      disabled={busy || !local}
                      onClick={() => {
                        direction(true)
                        select([])
                      }}
                    >
                      DAWN → Zotero
                    </Button>
                  )}
                </div>
                {preview.desktop && !!local && (
                  <small>
                    {x(
                      'RIS 导出题名、作者、期刊、年份、DOI 和摘要。请在 Zotero 中手工导入，已有题录请勿重复导入。',
                      'RIS includes title, authors, journal, year, DOI and abstract. Import in Zotero manually and avoid duplicates.',
                    )}
                  </small>
                )}
                <small>
                  {push
                    ? x(
                        '写入前将再次确认。已有的作者和日期请在 Zotero 中修改，新增作者以分号分隔，按完整姓名保存。',
                        'A native confirmation is required. Edit existing creators and dates in Zotero. New names are semicolon-separated literals.',
                      )
                    : x('勾选的字段将替换本机题录的对应值。', 'Checked values replace the corresponding local fields.')}
                </small>
                <div className="study-zsync-grid">
                  <strong>{x('字段', 'Field')}</strong>
                  <strong>DAWN</strong>
                  <strong>Zotero</strong>
                  {fields.map((key) => (
                    <div key={key} className="study-zsync-row">
                      <label className="study-check">
                        <input
                          type="checkbox"
                          checked={chosen.includes(key)}
                          disabled={busy || !allowed(key)}
                          onChange={(e) =>
                            select(e.target.checked ? [...chosen, key] : chosen.filter((k) => k !== key))
                          }
                        />
                        {x(labels[key][0], labels[key][1])}
                      </label>
                      <span>{local?.[key] || '—'}</span>
                      <span>{remote?.[key] || '—'}</span>
                    </div>
                  ))}
                </div>
                <Button variant="primary" size="sm" disabled={busy || !valid} onClick={() => void sync()}>
                  {push ? x('预览写入 Zotero', 'Review Zotero write') : x('确认保存到 DAWN', 'Confirm save to DAWN')} ·{' '}
                  {chosen.length}
                </Button>
              </>
            )
          )}
        </>
      )}
    </section>
  )
}
