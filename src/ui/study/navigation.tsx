import { useMemo, useRef, useState, type ReactNode } from 'react'
import { SessionMenu } from '../session-menu-items.js'
import { Button, Row } from '../primitives.js'
import {
  三角图标,
  分类图标,
  分类描边图标,
  文件夹图标,
  文件夹描边图标,
  下拉图标,
  勾图标,
  复制图标,
  导航图标,
  数据集图标,
  记忆图标,
  LiteratureIcon,
  LiteratureFilledIcon,
  概览图标,
  概览描边图标,
  圆加号图标,
  时钟图标,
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
  PDF文件图标,
} from '../icons.js'
import { $lang } from '../i18n/index.js'
import { Modal, x } from './common.js'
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
  const all = { id: 'all', title: x('全部文献', 'All papers'), count: active.length }
  const categories = [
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
      icon: <铅笔图标 />,
      title: x('摘录与笔记', 'Notebook'),
      count: markCount,
    },
    ...(duplicates.ids.size || filter === 'duplicates'
      ? [
          {
            id: 'duplicates',
            icon: <复制图标 />,
            title: x('疑似重复', 'Possible duplicates'),
            count: duplicates.ids.size,
          },
        ]
      : []),
    { id: 'archive', icon: <归档描边图标 />, title: x('已归档', 'Archived'), count: papers.length - active.length },
  ]
  const section = filter === 'all' ? all : categories.find(item => item.id === filter)
  return { all, categories, section, duplicates, topicCounts: counts.topics }
}

const sections = {
  reading: { open: LiteratureIcon, closed: LiteratureFilledIcon, level: 'primary' },
  topics: { open: 文件夹描边图标, closed: 文件夹图标, level: 'primary' },
  results: { open: 概览描边图标, closed: 概览图标, level: 'secondary' },
  categories: { open: 分类描边图标, closed: 分类图标, level: 'secondary' },
} as const

function Section({
  id,
  title,
  count,
  children,
  action,
}: {
  id: keyof typeof sections
  title: string
  count?: number
  children: ReactNode
  action?: ReactNode
}) {
  // Match the workbench's disclosure behavior while keeping its preferences independent.
  const key = 'study.nav.folded.' + id
  const [expanded, expand] = useState(() => localStorage.getItem(key) !== '1')
  const { open, closed, level } = sections[id]
  const Icon = expanded ? open : closed
  const toggle = () => {
    expand(!expanded)
    try {
      if (expanded) localStorage.setItem(key, '1')
      else localStorage.removeItem(key)
    } catch (error) {
      console.warn('[study] Could not save sidebar preferences', error)
    }
  }
  return (
    <>
      <p className={'side-section side-section-' + level} data-section={id}>
        <Button
          variant="text"
          size="inline"
          className="side-section-toggle"
          aria-expanded={expanded}
          onClick={toggle}
        >
          <三角图标 className={expanded ? 'twisty open' : 'twisty'} />
          <Icon className="side-section-icon" />
          <span className="side-section-title">{title}</span>
          {!!count && <span className="side-count side-section-count">{count}</span>}
        </Button>
        {action}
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
  discover: () => void
  add: () => void
  archive: () => void
  guide: () => void
  busy: boolean
  search: () => void
}

const results = [
  { id: 'extract', icon: <表格文件图标 />, hint: () =>
    x('逐篇提取数据，核对原文和共享对照，导出分析表。', 'Extract values, check sources and shared controls, then export a table.') },
  { id: 'review', icon: <研究文稿图标 />, hint: () =>
    x('把已核数据或原文写入章节，逐句核对引用。', 'Build a chapter from verified data or passages and check each claim.') },
  { id: 'explore', icon: <导航图标 />, hint: () =>
    x('从不同结论中提出问题，查找证据并跟踪新论文。', 'Turn disagreements into questions, look up evidence and track new papers.') },
] as const

export function ResearchGuide({ topic, count, manual, go, close }: {
  topic: string
  count: number
  manual: boolean
  go: (view: View) => void
  close: () => void
}) {
  return (
    <Modal title={x('如何使用研究成果', 'Working with research outputs')} close={close}>
      <div className="study-research-guide">
        <p>{topic || x('全部文献', 'All papers')} · {manual ? x('已勾选', 'Selected') : x('未排除', 'Not excluded')} {count} {x('篇', 'papers')}</p>
        {results.map(({ id, icon, hint }) => (
          <Button key={id} variant="ghost" aria-label={studyViewLabel(id)} onClick={() => { close(); go(id) }}>
            {icon}<span><strong>{studyViewLabel(id)}</strong><small>{hint()}</small></span>
          </Button>
        ))}
        <p>{x('可任选一项开始。在会话里点「整理回答」，也能把证据或想法带到这里。',
          'Start anywhere, or choose Use answer in the discussion to bring evidence or ideas here.')}</p>
      </div>
    </Modal>
  )
}

export function studyViewLabel(view: View) {
  switch (view) {
    case 'library': return x('文献库', 'Library')
    case 'read': return x('精读', 'Read')
    case 'extract': return x('对照提取', 'Extract')
    case 'review': return x('综述', 'Review')
    case 'explore': return x('研究探索', 'Explore')
  }
}

function ImportActions({ upload, discover, add }: Pick<NavigationProps, 'upload' | 'discover' | 'add'>) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = useState<{ left: number; top: number; width: number }>()
  const label = x('其他导入方式', 'More import options')
  const close = () => {
    setMenu(undefined)
    trigger.current?.focus()
  }
  const actions = [
    { title: x('导入文件夹', 'Import folder'), icon: <上传图标 />, run: () => upload(true) },
    { title: x('检索与馆藏（含 Zotero）', 'Search & libraries (incl. Zotero)'), icon: <网页图标 />, run: discover },
    { title: x('手动录入题录', 'Add reference'), icon: <铅笔图标 />, run: add },
  ]
  return (
    <div className="side-actions study-import-actions">
      <Row className="side-action" onClick={() => upload()}>
        <圆加号图标 className="row-icon" />
        <span className="name">{x('导入文献', 'Import papers')}</span>
      </Row>
      <Button
        ref={trigger}
        variant="ghost"
        size="icon"
        aria-label={label}
        data-tooltip={label}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        onClick={(e) => {
          const { left, bottom, width } = e.currentTarget.parentElement!.getBoundingClientRect()
          setMenu({ left, top: bottom, width })
        }}
      >
        <下拉图标 />
      </Button>
      {menu && (
        <SessionMenu label={label} position={menu} onClose={() => setMenu(undefined)}
          restoreFocus={() => trigger.current?.focus()}>
          <div className="study-import-menu" style={{ width: menu.width - 12 }}
            onKeyDown={e => { if (e.key === 'Tab') close() }}>
            {actions.map(({ title, icon, run }) => (
              <Button key={title} variant="ghost" size="menu-row" role="menuitem"
                onClick={() => { close(); run() }}>
                {icon}
                {title}
              </Button>
            ))}
          </div>
        </SessionMenu>
      )}
    </div>
  )
}

export function StudySidebar(props: NavigationProps) {
  const { view, index, topic, filter, scope } = props
  const { all } = index
  const allActive = view === 'library' && !topic && filter === 'all'
  const createLabel = x('新建专题', 'New collection')
  return (
    <aside className="sidebar study-sidebar" lang={$lang.get()}>
      <ImportActions upload={props.upload} discover={props.discover} add={props.add} />
      <hr className="side-divider" />
      <nav className="study-resources" aria-label={x('文献导航', 'Literature navigation')}>
        <div className="workspace-header">
          <Button className="workspace-title" variant="text" size="inline" onClick={() => props.go('library')}>
            {studyViewLabel('library')}
          </Button>
          <div className="workspace-actions">
            <Button variant="ghost" size="icon" aria-label={studyViewLabel('read')}
              data-tooltip={x('打开当前文献', 'Read current paper')} onClick={() => props.go('read')}>
              <LiteratureIcon />
            </Button>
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
          </div>
        </div>
        <div className="side-scroll">
          <ul className="session-list loose-list">
            <li>
              <Row active={allActive} aria-current={allActive ? 'page' : undefined}
                aria-label={all.title + ' · ' + all.count}
                data-tooltip={x('全部文献 · 清除专题、筛选和勾选', 'All papers · Clear collection, filters and selection')}
                onClick={() => scope('all')}>
                <记忆图标 />
                <span className="name">{all.title}</span>
                <span className="side-count">{all.count}</span>
              </Row>
            </li>
          </ul>
          {!!props.tabs.length && (
            <Section id="reading" title={x('正在阅读', 'Open papers')} count={props.tabs.length}>
              {props.tabs.map((p) => (
                <li key={p.id}>
                  <Row
                    active={view === 'read' && props.current === p.id}
                    aria-current={view === 'read' && props.current === p.id ? 'page' : undefined}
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
          <Section
            id="topics"
            title={x('我的专题', 'Collections')}
            count={props.topics.length}
            action={
              <Button variant="ghost" size="icon" className="study-create-topic"
                aria-label={createLabel} data-tooltip={createLabel} onClick={props.create}>
                <新增文件夹图标 />
              </Button>
            }
          >
            {!props.topics.length && <li className="study-empty-topics">{x('还没有专题', 'No collections yet')}</li>}
            {props.topics.map((t) => (
              <li key={t}>
                <Row className="study-topic" aria-pressed={topic === t} data-tooltip={t} onClick={() => scope('all', t)}>
                  <文件夹描边图标 />
                  <span className="name">{t}</span>
                  <span className="side-count">{index.topicCounts.get(t) ?? 0}</span>
                  {topic === t && <勾图标 />}
                </Row>
              </li>
            ))}
          </Section>
          <Section id="results" title={x('研究成果', 'Research outputs')} action={
            <Button variant="text" size="xs" className="study-guide-trigger" onClick={props.guide}>
              {x('怎么用', 'Guide')}
            </Button>
          }>
            {results.map(({ id, icon, hint }) => (
              <li key={id}>
                <Row active={view === id} aria-current={view === id ? 'page' : undefined} data-tooltip={hint()} onClick={() => props.go(id)}>
                  {icon}
                  <span className="name">{studyViewLabel(id)}</span>
                </Row>
              </li>
            ))}
          </Section>
          <Section id="categories" title={x('文献分类', 'Browse')}>
            {index.categories.map((item) => {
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
        </div>
      </nav>
      <div className="side-bottom">
        <Row className="side-action panel-entry" disabled={props.busy} onClick={props.archive}>
          <数据集图标 />
          <span className="name">{x('批量全文索引', 'Full-text index')}</span>
        </Row>
      </div>
    </aside>
  )
}
