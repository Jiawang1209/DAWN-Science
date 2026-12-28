import { useEffect, useRef, useState } from 'react'
import { Button, Loader } from '../primitives.js'
import { 搜索图标 } from '../icons.js'
import type { LiteratureCatalogEntry } from '../../protocol/literature-window.js'
import type { LiteratureReport } from '../../literature/model.js'
import { Modal, x, message } from './common.js'
import { cleanDoi } from '../../literature/bibliography-text.js'
import { ZoteroSync, type SyncProps } from './zotero-sync.js'
import type { StudyPaper } from './types.js'

export type DiscoverySource = 'library' | 'zotero' | 'OpenAlex' | 'Crossref'
export function entries(report: LiteratureReport): LiteratureCatalogEntry[] {
  return report.records.map((r) => ({
    id: r.id,
    title: r.title,
    authors: r.authors,
    ...(r.year ? { year: r.year } : {}),
    ...(r.doi ? { doi: r.doi } : {}),
    ...(r.abstract ? { abstract: r.abstract } : {}),
    ...(r.journal ? { journal: r.journal } : {}),
    library: report.source,
    tags: [],
    pdf: false,
  }))
}
export function Discover({
  initial,
  onSource,
  doi,
  papers,
  accept,
  commit,
  close,
}: {
  initial: DiscoverySource
  onSource?: (source: DiscoverySource) => void
  doi: string
  papers: StudyPaper[]
  accept: (rows: LiteratureCatalogEntry[]) => void
  commit: SyncProps['commit']
  close: () => void
}) {
  const [sync, setSync] = useState(false)
  const [source, setSource] = useState<DiscoverySource>(initial)
  const [rows, results] = useState<LiteratureCatalogEntry[]>([])
  const [checked, select] = useState<string[]>([])
  const [filter, narrow] = useState(''),
    [query, edit] = useState(doi)
  const [busy, loading] = useState(false),
    [status, notice] = useState('')
  const [limit, max] = useState(50)
  const [group, choose] = useState('')
  const [withPDF, include] = useState(true)
  const init = useRef(false)
  const online = source === 'Crossref' || source === 'OpenAlex'
  const list = rows.filter(
    (row) =>
      (!group || row.library === group) &&
      (!filter || [row.title, row.authors.join(' '), row.doi].join(' ').toLowerCase().includes(filter.toLowerCase())),
  )
  const selected = rows.filter((row) => checked.includes(row.id))
  const selectedPDFs = selected.filter((row) => row.pdf).length
  const libraries = [...new Set(rows.map((r) => r.library))]
  async function load() {
    const bridge = window.literature
    if (!bridge || busy) return
    loading(true)
    select([])
    narrow('')
    choose('')
    notice('')
    results([])
    try {
      if (source === 'library' || source === 'zotero') {
        const data = await bridge.catalog(source)
        if (!data.length) notice(x('没有从该来源读到文献。', 'No papers found in this source.'))
        results(data)
      } else {
        const report = await bridge.search(
          source,
          query.trim(),
          /^(?:doi:|10\.\d{4,9}\/|https?:\/\/(?:dx\.)?doi\.org\/)/i.test(query.trim()),
        )
        results(entries(report))
        notice([report.source + ' · ' + report.returned + ' / ' + report.total, ...report.warnings].join(' '))
      }
    } catch (e) {
      notice(message(e))
    } finally {
      loading(false)
    }
  }
  useEffect(() => {
    if (source !== 'library') init.current = false
    else if (!init.current) {
      init.current = true
      void load()
    }
  }, [source])
  return (
    <Modal title={x('查找与导入文献', 'Find and import')} close={close}>
      <div className="study-actions">
        {(['library', 'zotero', 'OpenAlex', 'Crossref'] as const).map((key) => (
          <Button
            key={key}
            variant={key === source ? 'primary' : 'outline'}
            size="sm"
            disabled={busy}
            onClick={() => {
              if (key === source) return
              setSync(false)
              setSource(key)
              onSource?.(key)
              choose('')
              notice('')
              results([])
              select([])
              narrow('')
            }}
          >
            {key === 'library' ? x('DAWN 馆藏', 'DAWN library') : key === 'zotero' ? 'Zotero' : key}
          </Button>
        ))}
      </div>
      {source === 'zotero' && (
        <div className="study-actions">
          <Button size="sm" variant={!sync ? 'primary' : 'outline'} disabled={busy} onClick={() => setSync(false)}>
            {x('本机只读导入', 'Read local copy')}
          </Button>
          <Button
            size="sm"
            variant={sync ? 'primary' : 'outline'}
            disabled={busy}
            onClick={() => {
              setSync(true)
              results([])
              notice('')
              select([])
            }}
          >
            {x('双向同步', 'Two-way sync')}
          </Button>
        </div>
      )}
      {source === 'zotero' && sync ? (
        <ZoteroSync papers={papers} commit={commit} />
      ) : online ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void load()
          }}
        >
          <p>
            {x('检索词或 DOI 将发送至 ', 'Your query or DOI will be sent to ')}
            {source}
            {x('，仅返回题录和可用摘要。', '. Retrieves metadata and available abstracts.')}
          </p>
          <div className="study-row">
            <input
              className="control"
              required
              maxLength={300}
              value={query}
              onChange={(e) => edit(e.target.value)}
              placeholder={x('关键词或 DOI', 'Keywords or DOI')}
            />
            <Button variant="primary" type="submit" disabled={busy || !query.trim()}>
              <搜索图标 />
              {x('检索', 'Search')}
            </Button>
          </div>
        </form>
      ) : (
        <div>
          <p>
            {source === 'library'
              ? x(
                  '从原高级文献库选择。导入副本会单独保存，原馆藏保持不变。',
                  'Select copies from existing DAWN libraries. The originals stay intact.',
                )
              : x(
                  '只读导入 Zotero SQLite 题录。PDF 请从本机另行选择。',
                  'Read Zotero SQLite references only. Select PDFs separately.',
                )}
          </p>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void load()}>
            {source === 'library' ? x('重新读取', 'Reload') : x('选择 zotero.sqlite', 'Select zotero.sqlite')}
          </Button>
        </div>
      )}
      {busy && <Loader label={x('正在读取…', 'Loading…')} />}
      {status && <p role="status">{status}</p>}
      {!!rows.length && (
        <>
          <div className="study-row">
            <input
              className="control"
              type="search"
              placeholder={x('筛选结果', 'Filter results')}
              value={filter}
              onChange={(e) => narrow(e.target.value)}
            />
            {libraries.length > 1 && (
              <select className="control" value={group} onChange={(e) => choose(e.target.value)}>
                <option value="">{x('全部来源', 'All sources')}</option>
                {libraries.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            )}
            <Button size="sm" onClick={() => select(checked.length ? [] : list.map((row) => row.id))}>
              {checked.length ? x('清空', 'Clear') : x('全选', 'Select all')}
            </Button>
          </div>
          <div className="study-catalog">
            {list.slice(0, limit).map((row) => {
              const possible = papers.some(
                (p) => (row.doi && cleanDoi(row.doi) === cleanDoi(p.doi)) || p.title === row.title,
              )
              return (
                <section key={row.id}>
                  <label className="study-check">
                    <input
                      type="checkbox"
                      checked={checked.includes(row.id)}
                      onChange={(e) =>
                        select(e.target.checked ? [...checked, row.id] : checked.filter((id) => id !== row.id))
                      }
                    />
                    <strong>{row.title}</strong>
                  </label>
                  <small>
                    {[
                      row.library,
                      row.year,
                      row.authors.join(', '),
                      row.doi,
                      row.pdf ? 'PDF' : '',
                      possible ? x('疑似重复', 'Possible duplicate') : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                  {row.abstract && (
                    <details>
                      <summary>{x('摘要', 'Abstract')}</summary>
                      <p>{row.abstract}</p>
                    </details>
                  )}
                </section>
              )
            })}
            {limit < list.length && (
              <Button size="sm" onClick={() => max(limit + 50)}>
                {x('更多', 'More')}
              </Button>
            )}
          </div>
          {!!selectedPDFs && (
            <label className="study-check">
              <input type="checkbox" checked={withPDF} onChange={(e) => include(e.target.checked)} />
              {x('同时导入已核对版本的 PDF 附件', 'Include verified PDF copies')} · {selectedPDFs}
            </label>
          )}
          <div className="study-actions">
            <Button onClick={close}>{x('取消', 'Cancel')}</Button>
            <Button
              variant="primary"
              disabled={!checked.length}
              onClick={() => accept(selected.map((row) => ({ ...row, pdf: withPDF && row.pdf })))}
            >
              {x('导入所选', 'Import selected')} · {selected.length}
            </Button>
          </div>
        </>
      )}
    </Modal>
  )
}
