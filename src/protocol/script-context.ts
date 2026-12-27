/** Parse only the generated outer envelope, leaving user/source lookalikes inside intact. */
export function splitLinkedScriptPrompt(text: string): { instruction: string; context: string; label: string } | undefined {
  const ending = /\n\n<!-- dawn-linked-script-end:([A-Za-z0-9_-]{1,128}) -->$/.exec(text)
  if (!ending) return undefined
  const id = ending[1]!
  const prefix = `\n\n<!-- dawn-linked-script:${id}:`
  const from = text.indexOf(prefix)
  if (from < 0 || text.indexOf(prefix, from + prefix.length) !== -1) return undefined
  const labelFrom = from + prefix.length
  const labelTo = text.indexOf(' -->\n\n', labelFrom)
  if (labelTo < 0) return undefined
  const context = text.slice(labelTo + ' -->\n\n'.length, ending.index)
  if (!context.endsWith(`<!-- dawn-script-edit:${id} -->`)) return undefined
  try { return { instruction: text.slice(0, from), context, label: decodeURIComponent(text.slice(labelFrom, labelTo)) } }
  catch { return undefined }
}

export function splitPlot(text: string) {
  const marker = /\n\n<!-- dawn-plot:([^\s]+) -->\n\n/.exec(text)
  if (!marker || !/<!-- dawn-(?:script-edit|run):[\w-]+ -->$/.test(text)) return
  try {
    return { instruction: text.slice(0, marker.index), label: decodeURIComponent(marker[1]!),
      context: text.slice(marker.index + marker[0].length) }
  } catch { return }
}

// Only the reviewed paper attachment opts out of implicit notebook enrichment.
// Ignore similar-looking strings inside ordinary documents and chat examples.
export const studyReviewMarker = '<!-- dawn-study-review -->'
export function splitStudyReview(text: string) {
  if (!text.includes(studyReviewMarker)) return
  const envelope = splitPlot(text)
  return envelope?.context.startsWith(studyReviewMarker + '\n') ? envelope : undefined
}

// 手动执行的脚本和输出都可能含任意文字。保留实际首行，便于识别分析路线指令。
const notebookHeader = /^(?:（更早的 \d+ 条已省略）\n\n)?\[用户(?:在 (?:Python|R) 内核里跑了|已保存脚本)\]/

export function markNotebookContext(context: string) {
  return notebookHeader.test(context) ? context + '\n<!-- dawn-notebook-end:' + context.length + ' -->' : context
}

export function withoutNotebookContext(text: string) {
  // 输出里可能又打印了上一次的完整上下文。只剥离最外层长度匹配的前缀。
  const start = text.startsWith('[analysis_route_action] ') ? text.indexOf('\n') + 1 : 0
  if (notebookHeader.test(text.slice(start))) {
    let end = 0
    for (const marker of text.matchAll(/\n<!-- dawn-notebook-end:(\d+) -->\n\n/g)) {
      if (marker.index === start + Number(marker[1])) end = marker.index + marker[0].length
    }
    if (end) return text.slice(0, start) + text.slice(end)
  }
  return text
}
