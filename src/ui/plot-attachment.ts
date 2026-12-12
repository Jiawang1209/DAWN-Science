import { atom } from 'nanostores'
import type { ComposerImageAttachment } from './state/view.js'

export interface PlotAttachment {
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

export function withPlot(instruction: string, item: PlotAttachment) {
  return (instruction || item.action) + '\n\n<!-- dawn-plot:' + encodeURIComponent(item.label) + ' -->\n\n' + item.context
}

export function splitPlot(text: string) {
  const marker = /\n\n<!-- dawn-plot:([^\s]+) -->\n\n/.exec(text)
  if (!marker || !/<!-- dawn-(?:script-edit|run):[\w-]+ -->$/.test(text)) return
  try {
    return { instruction: text.slice(0, marker.index), label: decodeURIComponent(marker[1]!),
      context: text.slice(marker.index + marker[0].length) }
  } catch { return }
}
