import { createCodeEditorStore } from "../../src/ui/state/code-editor.js"
import type { ResultLinks } from "../../src/ui/science-results.js"
import { expect, it, vi } from 'vitest'
import { render, fireEvent, screen } from '@testing-library/react'
import { ArtifactsPanel } from '../../src/ui/artifacts.js'
import { artifactEntries } from '../../src/ui/artifact-list.js'
import { 本轮产物 } from '../../src/ui/generated-strip.js'
import { AgentMarkdown, ChatResultImages } from '../../src/ui/markdown.js'
import { representativeFigures, fileRef, resultCategory } from '../../src/ui/result-model.js'
import { thumbnailLoader } from '../../src/ui/result-previews.js'
import type { ArtifactList } from '../../src/ui/state/catalog.js'
import type { TranscriptItem } from '../../src/protocol/index.js'

const step = {
  execution: 'e',
  title: 'analysis',
  summary: 'done',
  failed: false,
  attempts: 1,
  tool: 'c',
  stale: false,
  script: '/srv/project/analysis/plot.py',
  outputs: ['figures/plot.png', 'results/summary.csv'],
  dependencies: [],
}
const items: TranscriptItem[] = [
  { type: 'tool', id: 'c', name: 'bash', input: {}, status: 'ok' },
  { type: 'turn', id: 'a', who: 'agent', text: 'ok', final: true },
]
const data: ArtifactList = { artifacts: [], unknown: [], analysisSteps: [step] }
const image = { kind: 'image' as const, mediaType: 'image/png', base64: 'QQ==', bytes: 1 }
const props = { readFile: vi.fn().mockResolvedValue(image), onOpenInFiles: vi.fn(), onOpenExternally: vi.fn() }

it('merges verified server outputs once and associates only matching tool outputs with a reply', () => {
  const list = { ...data, analysisSteps: [step, { ...step, tool: 'different', outputs: ['other.png'] }] }
  expect(artifactEntries(list).map((f) => f.path)).toEqual([...step.outputs, step.script, 'other.png'])
  expect(本轮产物(items, 'a', list, 'native')).toEqual({
    kind: 'some',
    artifacts: step.outputs.map(fileRef),
    unknownCount: 0,
  })
  const offline = { artifacts: [], unknown: [], offlineResults: [...step.outputs, step.script] }
  expect(本轮产物(items, 'a', offline, 'native')).toEqual({ kind: 'none' })
  render(<ArtifactsPanel {...props} data={offline} />)
  expect(screen.getByRole('status').textContent).toContain('已保留上次读取的文件清单')
  expect(screen.getByRole('button', { name: step.script })).toBeTruthy()
})

it('uses the recorded script when bringing a figure into chat', async () => {
  const onAttachFigure = vi.fn(),
    onOpenScript = vi.fn()
  render(<ArtifactsPanel {...props} data={data} onAttachFigure={onAttachFigure} onOpenScript={onOpenScript} />)
  fireEvent.click(screen.getByRole('button', { name: 'figures/plot.png' }))
  fireEvent.click(await screen.findByRole('button', { name: '查看脚本' }))
  expect(onOpenScript).toHaveBeenCalledWith(step.script)
  expect(screen.queryByRole('button', { name: '添加到对话' })).toBeNull()
  fireEvent.contextMenu(screen.getByRole('img'))
  fireEvent.click(screen.getByRole('menuitem', { name: '添加到对话' }))
  expect(onAttachFigure).toHaveBeenCalledWith('figures/plot.png', image, step.script)
})

it('chooses stage representatives only for large batches and skips missing results', () => {
  const files = ['GO_1.png', 'GO_2.png', 'GO_3.png', 'volcano.png', 'PCA.png'].map(fileRef)
  expect(representativeFigures(files).map((f) => f.path)).toEqual(['PCA.png', 'volcano.png', 'GO_1.png'])
  expect(representativeFigures([...files.slice(0, 4), { ...files[4]!, exists: false }])).toEqual(files.slice(0, 4))
  expect(
    [
      'plot.svg',
      'data.csv',
      'readme.md',
      'report.pdf',
      'report.html',
      'plot.R',
      'figure.ipynb',
      'archive.zip',
    ].map((path) => resultCategory(fileRef(path))),
  ).toEqual(['figures', 'tables', 'reports', 'reports', 'reports', 'scripts', 'scripts', 'all'])
})

it('never loads arbitrary local paths from Markdown or duplicates a registered figure', () => {
  const { container } = render(
    <ChatResultImages.Provider value={['turtle.png']}>
      <AgentMarkdown
        streaming={false}
        text={
          '![小乌龟](turtle.png)\n\n![重复][plot]\n\n[plot]: ./turtle.png\n\n![另一个](../unknown.png)\n\n`![literal](other.png)`'
        }
      />
    </ChatResultImages.Provider>,
  )
  expect(container.querySelector('img')).toBeNull()
  expect(container.textContent).not.toMatch(/小乌龟|重复|Image blocked|Image not available/)
  expect(container.textContent).toContain('unknown.png')
  expect(container.textContent).toContain('![literal](other.png)')
})

it('shares reads and bounds concurrent work while allowing retry after failure', async () => {
  let active = 0,
    peak = 0
  const read = vi.fn(async (path: string) => {
    peak = Math.max(++active, peak)
    await Promise.resolve()
    active--
    if (path === 'missing') throw Error('gone')
    return image
  })
  const load = thumbnailLoader(read)
  await Promise.all(['a', 'a', 'b', 'c', 'd', 'e', 'f'].map(load))
  expect(peak).toBe(3)
  expect(await load('a')).toBe('data:image/png;base64,QQ==')
  expect(read).toHaveBeenCalledTimes(6)
  await expect(load('missing')).resolves.toBeUndefined()
  await Promise.resolve()
  await expect(load('missing')).resolves.toBeUndefined()
  expect(read).toHaveBeenCalledTimes(8)
})

it('keeps unsaved kernel plots available alongside saved tables and separates the all-files count', () => {
  const list = { ...data, analysisSteps: [{ ...step, outputs: ['summary.csv'] }] }
  render(<ArtifactsPanel {...props} data={list} kernelCells={[{
    id:"unlinked",n:1,who:"you",language:"python",languageKnown:true,code:"plot()",status:"ok",
    outputs:[{type:"kernelOutput",id:"img",kernelInstanceId:"k",kernelRevision:1,
      output:{kind:"display",mediaType:"image/png",data:"YQ==",bytes:1,alsoAvailable:[]}}]
  }]} />)
  expect(screen.getByRole('region',{name:'会话图形历史'})).toBeTruthy()
  fireEvent.click(screen.getByRole('button', {name:'按文件类型'}))
  expect(screen.getByRole('button', { name: '图形 1' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('region',{name:'会话图形历史'})).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '全部文件 2' }))
  expect(screen.queryByRole('region',{name:'会话图形历史'})).toBeNull()
  expect(screen.getByRole('button', { name: 'summary.csv' })).toBeTruthy()
})

it('only reads a thumbnail’s original after choosing the menu item, and supports keyboard dismissal', async () => {
  const readFile = vi.fn().mockResolvedValue(image)
  const onAttachFigure = vi.fn()
  render(<ArtifactsPanel {...props} readFile={readFile} data={data} onAttachFigure={onAttachFigure} />)
  const tile = screen.getByRole('button', {name:'figures/plot.png'})
  fireEvent.keyDown(tile, {key:'F10', shiftKey:true})
  expect(screen.getByRole('menuitem', {name:'添加到对话'})).toBeTruthy()
  fireEvent.keyDown(document, {key:'Escape'})
  expect(document.activeElement).toBe(tile)
  expect(screen.queryByRole('menu')).toBeNull()
  fireEvent.contextMenu(tile)
  expect(readFile).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('menuitem', {name:'添加到对话'}))
  await vi.waitFor(()=>expect(onAttachFigure).toHaveBeenCalledWith('figures/plot.png',image,step.script))
  expect(readFile).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('menu')).toBeNull()
})

it('groups mixed files by execution first, preserving script disclosure and report position across views', async () => {
  const recorded = {...step,title:'系统发育树',method:'已记录的方法',summary:'已有输出',reading:{
    model:'mock/test',interpretation:'已保存解读',conclusion:'已有结论',limitations:'已有局限'}}
  const newer = {...recorded,title:'表达谱',execution:'new',script:'second.R',outputs:['figures/other.png'],stale:true}
  const readFile = vi.fn().mockResolvedValue(image)
  const onDownload = vi.fn()
  const {container} = render(<ArtifactsPanel {...props} readFile={readFile} onDownload={onDownload}
    data={{...data,analysisSteps:[recorded,newer]}}/>)
  const click = (name:string)=>fireEvent.click(screen.getByRole('button',{name}))
  expect(screen.getByRole('button',{name:'按分析步骤'}).getAttribute('aria-pressed')).toBe('true')
  const group = container.querySelector('.result-step')!
  expect(group.textContent).toContain('plot.png')
  expect(group.textContent).toContain('summary.csv')
  expect(group.textContent).not.toContain('other.png')
  fireEvent.click(group.querySelector('.result-scripts')!)
  click('下载 '+recorded.script)
  expect(onDownload).toHaveBeenCalledWith(recorded.script)
  click('分析报告')
  expect(screen.getByText('已记录的方法')).toBeTruthy()
  expect(screen.getByText('已有输出')).toBeTruthy()
  expect(screen.getByText('已有结论')).toBeTruthy()
  click('下一章')
  expect(screen.getByText('待更新')).toBeTruthy()
  expect(screen.queryByText('已有结论')).toBeNull()
  click('按文件类型')
  click('表格 1')
  expect(screen.getByText('summary.csv')).toBeTruthy()
  click('分析报告')
  expect(screen.getByText('待更新')).toBeTruthy()
  expect(readFile).not.toHaveBeenCalled()
  click('figures/other.png')
  await screen.findByRole('img')
  click('回到清单')
  expect(screen.getByText('待更新')).toBeTruthy()
  click('按分析步骤')
  expect(screen.getByRole('button',{name:recorded.script})).toBeTruthy()
})

it('never sends data or generates a report on view changes, and only requests a reading on explicit click',async()=>{
  const interpret = vi.fn().mockResolvedValue(undefined)
  const report = vi.fn()
  const store = createCodeEditorStore({read:vi.fn(),run:vi.fn(),save:vi.fn()})
  const eligible = {...step, script:'analysis/plot.py',canInterpret:true,version:'v1'}
  const links:ResultLinks = {
    scope:{key:'s',owner:{sessionId:'s'},sessionId:'s',kind:'native',label:'本机'},store,outputs:new Map(),
    show:vi.fn(),ask:vi.fn(),conversation:{steps:[eligible],tools:vi.fn(),read:vi.fn(),refresh:vi.fn(),active:()=>true,interpret,report},
  }
  render(<ArtifactsPanel {...props} data={{...data,analysisSteps:[eligible]}} resultLinks={links}/>)
  for (const name of ['分析报告','按文件类型','按分析步骤','分析报告'])
    fireEvent.click(screen.getByRole('button',{name}))
  expect(interpret).not.toHaveBeenCalled()
  expect(report).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'用 AI 解读本步'}))
  await screen.findByRole('button',{name:'用 AI 解读本步'})
  expect(interpret).toHaveBeenCalledExactlyOnceWith(step.execution)
  expect(report).not.toHaveBeenCalled()
})

it('keeps summary-only steps and distinguishes fallback files from recorded outputs',()=>{
  const rows={...data,analysisSteps:[{...step,script:'summary.R',outputs:[],failed:true,summary:'执行出错'}],offlineResults:['PCA_2.png']}
  render(<ArtifactsPanel {...props} data={rows}/>)
  fireEvent.click(screen.getByRole('button',{name:'分析报告'}))
  expect(screen.getByText('运行失败')).toBeTruthy()
  expect(screen.getByText('执行出错')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'下一章'}))
  expect(screen.getByText('仅有文件清单，未找到对应的运行摘要。')).toBeTruthy()
  expect(screen.queryByText('执行出错')).toBeNull()
  expect(screen.getByRole('button',{name:'PCA_2.png'})).toBeTruthy()
})

it("associates a rerun’s new outputs only with the reply that produced them", () => {
  const turns: TranscriptItem[] = [
    ...items,
    { type: "turn", id: "q2", who: "user", text: "重跑", final: true },
    { type: "tool", id: "retry", name: "bash", input: {}, status: "ok" },
    { type: "turn", id: "a2", who: "agent", text: "ok", final: true },
  ]
  const list = { ...data, analysisSteps: [{ ...step, latestTool: "retry", outputs: ["new.png"] }] }
  expect(本轮产物(turns, "a", list, "native")).toEqual({ kind: "none" })
  expect(本轮产物(turns, "a2", list, "native")).toEqual({
    kind: "some", artifacts: [fileRef("new.png")], unknownCount: 0,
  })
})

it('shows all result formats together, disambiguates names and keeps missing files disabled', () => {
  const list = {
    ...data,
    analysisSteps: [
      {
        ...step,
        outputs: [
          'tables/a10.csv',
          'tables/a2.csv',
          'other/a2.csv',
          'report.pdf',
          'archive.zip',
          'raw/sample.fastq',
          'README',
        ],
      },
    ],
    removedResults: new Set(['report.pdf']),
  }
  const { container } = render(<ArtifactsPanel {...props} data={list} initialView="icons" />)
  const files = () =>
    [...container.querySelectorAll('.result-files-open')].map((button) => button.getAttribute('aria-label'))
  expect(files()).toHaveLength(8)
  expect(files().slice(0, 3)).toEqual(['other/a2.csv', 'tables/a2.csv', 'tables/a10.csv'])
  expect(screen.getByRole('button', { name: 'tables/a2.csv' }).textContent).toContain('tables/')
  expect(screen.getByRole('button', { name: 'report.pdf' }).hasAttribute('disabled')).toBe(true)
  fireEvent.change(screen.getByRole('combobox', { name: '格式' }), { target: { value: 'FASTQ' } })
  fireEvent.click(screen.getByRole('button', { name: '详细列表' }))
  expect(files()).toEqual(['raw/sample.fastq'])
  fireEvent.change(screen.getByRole('combobox', { name: '格式' }), { target: { value: '' } })
  expect(files()).toHaveLength(8)
})

it('gets details once per server directory, omits unrelated files and never reads originals or falls back offline', async () => {
  const root = '/srv/project'
  const list = {
    ...data,
    analysisSteps: [
      {
        ...step,
        outputs: [
          'out/a.csv',
          'out/b.csv',
          'offline/c.csv',
          '../outside/x.csv',
          '/srv/other/d.csv',
          'removed/gone.csv',
        ],
      },
    ],
    removedResults: new Set(['removed/gone.csv']),
  }
  const readFile = vi.fn()
  const directory = vi.fn(async (path: string) => {
    if (path.endsWith('/offline')) throw Error('offline')
    const rows = path.endsWith('/out') ? ['a.csv', 'b.csv', 'unrelated.txt'] : ['plot.py']
    return {
      path,
      parentPath: root,
      projectPath: root,
      ignored: 0,
      omitted: 0,
      entries: rows.map((name, i) => ({
        name,
        kind: 'file' as const,
        size: i * 1024,
        modifiedAt: '2026-12-1' + (3 - i) + 'T01:02:00Z',
      })),
    }
  })
  const fileActions = {
    scope: 'server',
    machine: 'demo',
    remote: true,
    root,
    directory,
    insert: vi.fn(),
    notify: vi.fn(),
    manage: vi.fn(),
  }
  const panel = (
    <ArtifactsPanel {...props} readFile={readFile} data={list} fileActions={fileActions} initialView="details" />
  )
  const { container, rerender } = render(panel)
  const first = () => container.querySelector('.result-files-open')?.getAttribute('aria-label')
  expect(await screen.findByText('1.0 KB')).toBeTruthy()
  expect(directory.mock.calls.map(([path]) => path).sort()).toEqual([
    '/srv/project/analysis',
    '/srv/project/offline',
    '/srv/project/out',
  ])
  expect(screen.queryByText('unrelated.txt')).toBeNull()
  expect(screen.getByRole('button', { name: 'out/a.csv' }).textContent).toContain('0 字节')
  fireEvent.click(screen.getByRole('button', { name: '大小' }))
  expect(first()).toBe('out/b.csv')
  fireEvent.click(screen.getByRole('button', { name: '修改时间' }))
  expect(first()).toBe('out/a.csv')
  rerender(<ArtifactsPanel {...props} readFile={readFile} data={list} fileActions={fileActions} disconnected />)
  expect(screen.queryByText('1.0 KB')).toBeNull()
  expect(directory).toHaveBeenCalledTimes(3)
  expect(readFile).not.toHaveBeenCalled()
})

it('resolves Windows result paths against the active project and refreshes large file sizes', async () => {
  const root = 'C:/work/project'
  const list = {
    ...data,
    analysisSteps: [{ ...step, outputs: ['out\\sample.bam'], script: 'C:\\work\\project\\out\\plot.py' }],
  }
  let size = 3 * 1024 ** 3
  const directory = vi.fn(async (path: string) => ({
    path,
    parentPath: root,
    projectPath: root,
    ignored: 0,
    omitted: 0,
    entries: [{ name: 'sample.bam', kind: 'file' as const, size, modifiedAt: '2026-12-11T01:02:00Z' }],
  }))
  const fileActions = {
    scope: 'windows',
    machine: 'local',
    remote: false,
    root,
    directory,
    insert: vi.fn(),
    notify: vi.fn(),
    manage: vi.fn(),
  }
  const panel = (refreshToken: number) => (
    <ArtifactsPanel
      {...props}
      data={list}
      initialView="details"
      fileActions={fileActions}
      refreshToken={refreshToken}
    />
  )
  const { rerender } = render(panel(0))
  expect(await screen.findByText('3.0 GB')).toBeTruthy()
  expect(directory.mock.calls).toEqual([['C:/work/project/out']])
  size = 1024 ** 4
  rerender(panel(1))
  expect(await screen.findByText('1.0 TB')).toBeTruthy()
})

it('reads metadata for literal POSIX backslashes without mixing up same-suffix files', async () => {
  const root = '/srv/project'
  const directory = vi.fn(async (path: string) => ({
    path, parentPath: root, projectPath: root, ignored: 0, omitted: 0,
    entries: ['final.csv', 'run\\final.csv'].map((name, i) => ({
      name, kind: 'file' as const, size: 5 + i, modifiedAt: '2026-12-11T01:02:00Z',
    })),
  }))
  const fileActions = {scope:'posix', machine:'server', remote:true, root, directory, insert:vi.fn(), notify:vi.fn(), manage:vi.fn()}
  const list = { ...data, analysisSteps: [{ ...step, outputs: ['out/run\\final.csv'] }] }
  render(<ArtifactsPanel {...props} data={list} initialView="details" fileActions={fileActions} />)
  expect(await screen.findByText('6 字节')).toBeTruthy()
  expect(screen.getByText('run\\final.csv')).toBeTruthy()
})
