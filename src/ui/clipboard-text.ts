/** Office 可同时给出 PNG、纯文本和 HTML。只选一份文字，优先保留原有制表符和换行。 */
export function imageClipboardText(data: DataTransfer): string {
  // 文件管理器也可能把文件名或本机路径放进文字格式。
  if (/^file:\/\//im.test(data.getData('text/uri-list'))) return ''
  const plain = data.getData('text/plain').replace(/\r\n?/g, '\n').replaceAll('\uFFFC', '')
  // 有些富文本编辑器用对象占位符代表图片，不能让占位符盖过真正的 HTML 正文。
  if (plain.trim()) return plain

  const html = data.getData('text/html')
  if (!html) return ''
  // 仅遍历惰性模板，不渲染剪贴板标记，也不加载其中引用的图片。
  const template = document.createElement('template')
  const fragment = /<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/i.exec(html)
  template.innerHTML = fragment?.[1] ?? html
  const text = readText(template.content).replace(/^\n+|\n+$/g, '')
  return text.trim() ? text : ''
}

function hidden(node: Element) {
  return node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true' ||
    /(?:^|;)\s*mso-hide\s*:\s*all\b/i.test(node.getAttribute('style') ?? '') ||
    (node instanceof HTMLElement && (node.style.display === 'none' || node.style.visibility === 'hidden'))
}

// 同一行组内，记录各列被上方合并单元格占用到哪一行。只在左上格输出正文。
function readRow(row: HTMLTableRowElement, index: number, occupied: number[]): string {
  const values: string[] = []
  for (const cell of row.cells) {
    while ((occupied[values.length] ?? 0) > index) values.push('')
    for (let i = 0; i < cell.colSpan; i++) {
      if (cell.rowSpan !== 1) occupied[values.length] = cell.rowSpan ? index + cell.rowSpan : Infinity
      values.push(i === 0 && !hidden(cell) ? readText(cell).trim() : '')
    }
  }
  // 末尾的跨行格也要保留制表符。
  for (let i = occupied.length - 1; i >= values.length; i--) {
    if (occupied[i]! > index) { values.length = i + 1; break }
  }
  return values.join('\t')
}

function readText(parent: Node, inline = false): string {
  let result = ''
  const occupied: number[] = []
  let row = 0
  let space = false
  for (const node of parent.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '').replaceAll('\uFFFC', '').replace(/[ \t\r\n]+/g, ' ')
      if (text === ' ') { space = true; continue }
      if (space && (inline || result) && !result.endsWith('\n')) result += ' '
      space = false
      result += text
      continue
    }
    if (!(node instanceof Element)) continue
    const tag = node.localName
    if (hidden(node) || /^(script|style|title|noscript|template|iframe|object|svg|xml)$/.test(tag)) continue
    if (tag === 'br') {
      space = false
      result += '\n'
      continue
    }
    if (node instanceof HTMLTableRowElement) {
      space = false
      result += readRow(node, row++, occupied) + '\n'
      continue
    }
    const block = /^(p|div|li|h[1-6]|section|blockquote|table|thead|tbody|tfoot)$/.test(tag)
    const content = readText(node, !block)
    if (content === ' ') { space = true; continue }
    if (space && !block && content && (inline || result) && !result.endsWith('\n')) result += ' '
    if (block || content) space = false
    if (block && result && !result.endsWith('\n')) result += '\n'
    result += content
    if (block && !result.endsWith('\n')) result += '\n'
  }
  return inline && space ? result + ' ' : result
}
