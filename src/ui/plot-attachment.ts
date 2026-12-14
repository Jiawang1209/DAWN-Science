import { atom } from 'nanostores'
import type { ComposerImageAttachment } from './state/view.js'

export interface PlotAttachment {
  kind?: 'selection' | 'plot'
  preview?: string
  question?: string
  label: string
  action: string
  context: string
  image?: ComposerImageAttachment
}

// Keep the snapshot out of the editable text, including history and prompt enhancement.
export const $plotAttachments = atom<Record<string, PlotAttachment>>({})
export function setPlotAttachment(sessionId: string, item?: PlotAttachment) {
  const next = { ...$plotAttachments.get() }
  if (item) next[sessionId] = item
  else delete next[sessionId]
  $plotAttachments.set(next)
}

// Only explicit edit instructions may carry a writable script snapshot.
export function requestsChange(text: string) {
  if (/[?？]|如何|怎么|怎样|什么|有何|吗|能否|可否|是否|为什么|解释|示例|不要|不用|无需|别改|先不|不修改|不运行|不执行|不重绘|禁止|不改|能不能|只看|建议|\b(?:why|how|what|should|can|could|would|explain|example|avoid|without|don't|do not|not|never)\b/i.test(text)) return false
  return /修改|改写|改成|改为|改一下|改颜色|改字体|调大|改小|换个|改下|换成|换为|变成|替换|修复|修正|重构|优化|调整|添加|增加|加上|删除|去掉|设置为|调成|调小|重绘|\b(?:change|edit|rewrite|fix|replace|add|update|remove|refactor|make|redraw|replot|set)\b/i.test(text)
}

export function withPlot(instruction: string, item: PlotAttachment) {
  const context = item.question && !requestsChange(instruction) ? item.question : item.context
  return (instruction.trim() ? instruction : item.action) + '\n\n<!-- dawn-plot:' + encodeURIComponent(item.label) + ' -->\n\n' + context
}

export function splitPlot(text: string) {
  const marker = /\n\n<!-- dawn-plot:([^\s]+) -->\n\n/.exec(text)
  if (!marker || !/<!-- dawn-(?:script-edit|run):[\w-]+ -->$/.test(text)) return
  try {
    return { instruction: text.slice(0, marker.index), label: decodeURIComponent(marker[1]!),
      context: text.slice(marker.index + marker[0].length) }
  } catch { return }
}
