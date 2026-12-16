import { expect, it } from 'vitest'
import { imageClipboardText } from '../../src/ui/clipboard-text.js'

function extract(html: string, plain = '') {
  return imageClipboardText({
    getData: (type: string) => type === 'text/html' ? html : type === 'text/plain' ? plain : '',
  } as DataTransfer)
}

it('移除正文中间的图片占位符，同时保留纯文本列和换行', () => {
  expect(extract('<p>备用</p>', '甲\uFFFC乙\t\uFFFC\t丙\r\n丁')).toBe('甲乙\t\t丙\n丁')
  expect(extract('<p>备用</p>', '\uFFFC')).toBe('备用')
})

it('表格为跨行和跨列单元格补空位，包括末尾的跨行列', () => {
  expect(extract(`<table>
    <tr><th rowspan="2">组</th><th colspan="2">指标</th><th rowspan="2">备注</th></tr>
    <tr><td>甲</td><td>乙</td></tr>
    <tr><td>A</td><td>1</td><td>2</td><td></td></tr>
  </table>`)).toBe('组\t指标\t\t备注\n\t甲\t乙\t\nA\t1\t2\t')
})

it('内联元素间的换行折叠成空格，段落之间的缩进不生成空行', () => {
  expect(extract('<p><span>one</span>\n  <b>two</b></p>\n   <p>three</p>')).toBe('one two\nthree')
})

it('忽略 Office 标注隐藏的文字', () => {
  expect(extract('<p>甲<span style="color:blue; mso-hide: all">隐藏</span>乙</p>')).toBe('甲乙')
})

it('独立的空格节点也分隔相邻单词，避免表格缩进被当成文字', () => {
  expect(extract('<span>one</span><span> </span><span>two</span>')).toBe('one two')
  expect(extract('<table>  <tr><td>A</td><td>B</td></tr>  </table>')).toBe('A\tB')
})
