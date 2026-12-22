import { fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useDockActions } from '../../src/ui/file-dock-actions.js'
import { pictureFiles } from '../../src/ui/transfer-files.js'

afterEach(() => { delete window.dawn })

it('只有 items 提供图片时仍接收，两个视图都有内容时不重复添加', () => {
  const image = new File(['data'], 'photo.jpg', { type: 'image/jpeg' })
  const items = [{ kind: 'file', getAsFile: () => image }]
  for (const files of [[], [image], [new File([], 'empty.txt')]]) {
    expect(pictureFiles({ items, files } as unknown as DataTransfer)).toEqual([image])
  }
})

it('远端文件坞排除自身导出的临时副本，保留同名外部文件和文件夹的对应关系', () => {
  const upload = vi.fn()
  const copy = new File([], 'a.csv')
  const source = new File([], 'a.csv')
  const folder = new File([], 'files')
  window.dawn = { isDragExport: (file: File) => file === copy } as NonNullable<typeof window.dawn>
  function Panel() {
    const dock = useDockActions({
      manage: vi.fn(), scope: 'remote', current: '/work', project: '/work', machine: 'server',
      upload, download: undefined, paths: vi.fn(), note: vi.fn(), expand: undefined,
    })
    return <div {...dock?.handlers} />
  }
  const { container } = render(<Panel />)
  const drop = (files: File[]) => fireEvent.drop(container.firstChild!, { dataTransfer: {
    types: ['Files'], files,
    items: files.map(file => ({ kind: 'file', webkitGetAsEntry: () => ({ isDirectory: file === folder }) })),
  } })
  drop([copy])
  expect(upload).not.toHaveBeenCalled()
  drop([copy, folder, source])
  expect(upload).toHaveBeenCalledExactlyOnceWith('/work', [source], [folder])
  expect(upload.mock.calls[0]![1][0]).toBe(source)
})
