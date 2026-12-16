/** Office 可同时给出 PNG、纯文本和 HTML。只选一份文字，优先保留原有制表符和换行。 */
export function imageClipboardText(data: DataTransfer): string {
  // 文件管理器也可能把文件名或本机路径放进文字格式。
  if (/^file:\/\//im.test(data.getData('text/uri-list'))) return ''
  const plain = data.getData('text/plain').replace(/\r\n?/g, '\n')
  // 有些富文本编辑器用对象占位符代表图片，不能让占位符盖过真正的 HTML 正文。
  if (plain.replaceAll('\uFFFC', '').trim()) return plain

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
    (node instanceof HTMLElement && (node.style.display === 'none' || node.style.visibility === 'hidden'))
}

function readText(parent: Node): string {
  let result = ''
  for (const node of parent.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? ''
      if (text.trim() || !/[\r\n]/.test(text)) result += text.replace(/[\r\n]+/g, ' ')
      continue
    }
    if (!(node instanceof Element)) continue
    const tag = node.localName
    if (hidden(node) || /^(script|style|title|noscript|template|iframe|object|svg|xml)$/.test(tag)) continue
    if (tag === 'br') {
      result += '\n'
      continue
    }
    if (tag === 'tr') {
      const cells = Array.from(node.children).filter(c => c.localName === 'td' || c.localName === 'th')
      result += cells.map(cell => hidden(cell) ? '' : readText(cell).trim()).join('\t') + '\n'
      continue
    }
    const block = /^(p|div|li|h[1-6]|section|blockquote|table)$/.test(tag)
    const content = readText(node)
    if (block && result && !result.endsWith('\n')) result += '\n'
    result += content
    if (block && !result.endsWith('\n')) result += '\n'
  }
  return result
}
