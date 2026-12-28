import { useMemo, useState, type ReactNode } from 'react'
import { Button, Row } from '../primitives.js'
import {
  三角图标,
  文件夹描边图标,
  文件夹图标,
  圆加号图标,
  时钟图标,
  时钟描边图标,
  文本文件图标,
  研究文稿图标,
  搜索图标,
  星图标,
  归档描边图标,
  新增文件夹图标,
  网页图标,
  上传图标,
  铅笔图标,
  表格文件图标,
  概览图标,
  PDF文件图标,
  下载图标,
} from '../icons.js'
import { $lang } from '../i18n/index.js'
import { x } from './common.js'
import { duplicateIndex } from './duplicates.js'
import { incomplete } from './catalog.js'
import type { StudyPaper } from './types.js'
import type { MarkOwner } from './storage.js'

export type View = 'library' | 'read' | 'extract' | 'review' | 'explore'

// Count using catalog records only. Never hydrate papers when a section expands.
export function useLibraryIndex(
  papers: StudyPaper[],
  owners: MarkOwner[],
  pages: Record<string, number>,
  filter: string,
) {
  const active = useMemo(() => papers.filter((p) => !p.archived), [papers])
  const counts = useMemo(() => {
    const topics = new Map<string, number>()
    const ids = new Set<string>()
    let missing = 0
    for (const p of active) {
      ids.add(p.id)
      if (incomplete(p)) missing++
      for (const t of p.topics ?? []) topics.set(t, (topics.get(t) ?? 0) + 1)
    }
    return { topics, ids, incomplete: missing }
  }, [active])
  const markCount = useMemo(() => owners.filter((m) => counts.ids.has(m.paperId)).length, [owners, counts])
  const duplicates = useMemo(() => duplicateIndex(papers), [papers])
  const items = [
    { id: 'all', icon: <文件夹描边图标 />, title: x('全部文献', 'All papers'), count: active.length },
    {
      id: 'recent',
      icon: <时钟图标 />,
      title: x('最近阅读', 'Recently read'),
      count: active.filter((p) => pages[p.id]).length,
    },
    { id: 'star', icon: <星图标 />, title: x('收藏', 'Favorites'), count: active.filter((p) => p.starred).length },
    {
      id: 'incomplete',
      icon: <文本文件图标 />,
      title: x('待补全文', 'Incomplete'),
      count: counts.incomplete,
    },
    {
      id: 'notes',
      icon: <研究文稿图标 />,
      title: x('摘录与笔记', 'Notebook'),
      count: markCount,
    },
    ...(duplicates.ids.size || filter === 'duplicates'
      ? [
          {
            id: 'duplicates',
            icon: <搜索图标 />,
            title: x('疑似重复', 'Possible duplicates'),
            count: duplicates.ids.size,
          },
        ]
      : []),
    { id: 'archive', icon: <归档描边图标 />, title: x('已归档', 'Archived'), count: papers.length - active.length },
  ]
  return { items, duplicates, topicCounts: counts.topics }
}

function Section({
  title,
  count,
  children,
  recent = false,
}: {
  title: string
  count?: number
  children: ReactNode
  recent?: boolean
}) {
  const [expanded, expand] = useState(true)
  const Mark = recent ? (expanded ? 时钟描边图标 : 时钟图标) : expanded ? 文件夹描边图标 : 文件夹图标
  return (
    <>
      <p className="side-section side-section-primary" data-section={recent ? 'recent' : 'projects'}>
        <Button
          variant="text"
          size="inline"
          className="side-section-toggle"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          <三角图标 className={expanded ? 'twisty open' : 'twisty'} />
          <Mark className="side-section-icon" />
          <span className="side-section-title">{title}</span>
          {count !== undefined && <span className="side-count side-section-count">{count}</span>}
        </Button>
      </p>
      {expanded && <ul className="session-list loose-list study-navlist">{children}</ul>}
    </>
  )
}

interface NavigationProps {
  view: View
  go: (view: View) => void
  index: ReturnType<typeof useLibraryIndex>
  topic: string
  topics: string[]
  filter: string
  scope: (filter: string, topic?: string) => void
  current: string
  tabs: StudyPaper[]
  open: (id: string) => void
  upload: (directory?: boolean) => void
  create: () => void
  discover: (source: 'library' | 'OpenAlex') => void
  add: () => void
  archive: () => void
  busy: boolean
  search: () => void
}

const pages = [
  { id: 'library', icon: <文件夹描边图标 /> },
  { id: 'read', icon: <研究文稿图标 /> },
  { id: 'extract', icon: <表格文件图标 /> },
  { id: 'review', icon: <概览图标 /> },
  { id: 'explore', icon: <搜索图标 /> },
] as const

export function studyViewLabel(view: View) {
  switch (view) {
    case 'library': return x('文献库', 'Library')
    case 'read': return x('精读', 'Read')
    case 'extract': return x('对照提取', 'Extract')
    case 'review': return x('综述', 'Review')
    case 'explore': return x('研究探索', 'Explore')
  }
}

export function StudySidebar(props: NavigationProps) {
  const { view, index, topic, filter, scope } = props
  return (
    <aside className="sidebar study-sidebar" lang={$lang.get()}>
      <div className="side-actions">
        <Row className="side-action" onClick={() => props.upload()}>
          <圆加号图标 className="row-icon" />
          <span className="name">{x('导入文献', 'Import papers')}</span>
        </Row>
      </div>
      <hr className="side-divider" />
      <div className="workspace-header">
        <span className="workspace-title">{x('工作区', 'Workspace')}</span>
        <div className="workspace-actions">
          <Button
            variant="ghost"
            size="icon"
            className="side-search-toggle"
            aria-label={x('搜索文献', 'Search papers')}
            data-tooltip={x('搜索文献', 'Search papers')}
            onClick={props.search}
          >
            <搜索图标 />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={x('新建专题', 'New collection')}
            data-tooltip={x('新建专题', 'New collection')}
            onClick={props.create}
          >
            <新增文件夹图标 />
          </Button>
        </div>
      </div>
      <div className="side-scroll">
        <nav aria-label={x('文献导航', 'Literature navigation')} className="study-modes">
          <ul className="session-list loose-list">
            {pages.map((item) => (
              <li key={item.id}>
                <Row
                  active={view === item.id}
                  aria-current={view === item.id ? 'page' : undefined}
                  onClick={() => props.go(item.id)}
                >
                  {item.icon}
                  <span className="name">{studyViewLabel(item.id)}</span>
                </Row>
              </li>
            ))}
          </ul>
        </nav>
        {!!props.tabs.length && (
          <Section title={x('正在阅读', 'Open papers')} count={props.tabs.length} recent>
            {props.tabs.map((p) => (
              <li key={p.id}>
                <Row
                  active={view === 'read' && props.current === p.id}
                  data-tooltip={p.title}
                  aria-label={x('继续阅读 ', 'Resume reading ') + p.title}
                  onClick={() => props.open(p.id)}
                >
                  <PDF文件图标 />
                  <span className="name">{p.title}</span>
                </Row>
              </li>
            ))}
          </Section>
        )}
        {!!props.topics.length && (
          <Section title={x('我的专题', 'Collections')} count={props.topics.length}>
            {props.topics.map((t) => (
              <li key={t}>
                <Row active={topic === t} aria-pressed={topic === t} data-tooltip={t} onClick={() => scope('all', t)}>
                  <文件夹描边图标 />
                  <span className="name">{t}</span>
                  <span className="side-count">{index.topicCounts.get(t) ?? 0}</span>
                </Row>
              </li>
            ))}
          </Section>
        )}
        <Section title={x('文献分类', 'Browse')}>
          {index.items.map((item) => {
            const active = view === 'library' && !topic && filter === item.id
            return (
              <li key={item.id}>
                <Row active={active} aria-pressed={active} onClick={() => scope(item.id)}>
                  {item.icon}
                  <span className="name">{item.title}</span>
                  <span className="side-count">{item.count}</span>
                </Row>
              </li>
            )
          })}
        </Section>
        <Section title={x('添加文献', 'Add papers')}>
          <li>
            <Row onClick={() => props.discover('OpenAlex')}>
              <网页图标 />
              <span className="name">{x('在线检索', 'Online search')}</span>
            </Row>
          </li>
          <li>
            <Row onClick={() => props.discover('library')}>
              <文件夹描边图标 />
              <span className="name">{x('馆藏与 Zotero', 'Libraries & Zotero')}</span>
            </Row>
          </li>
          <li>
            <Row onClick={() => props.upload(true)}>
              <上传图标 />
              <span className="name">{x('导入文件夹', 'Import folder')}</span>
            </Row>
          </li>
          <li>
            <Row onClick={props.add}>
              <铅笔图标 />
              <span className="name">{x('手动录入题录', 'Add reference')}</span>
            </Row>
          </li>
        </Section>
      </div>
      <div className="side-bottom">
        <Row className="side-action panel-entry" disabled={props.busy} onClick={props.archive}>
          <下载图标 className="row-icon" />
          <span className="name">{x('批量全文库', 'Full-text archive')}</span>
        </Row>
      </div>
    </aside>
  )
}
