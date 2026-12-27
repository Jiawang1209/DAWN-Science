// Hide the long, explicitly selected evidence behind a disclosure in the
// transcript. It is still part of the original user turn and can be copied.
export const studyStart = '<!-- dawn-study-sources -->\n'
export const studyEnd = '\n<!-- /dawn-study-sources -->\n\n'
export function splitStudyQuestion(text: string) {
  if (!text.startsWith(studyStart)) return
  const at = text.indexOf(studyEnd, studyStart.length)
  if (at < 0) return
  const materials = text.slice(studyStart.length, at)
  if (!/\]\(#dawn-ref-[a-f0-9]{12}\)/.test(materials)) return
  return { materials, question: text.slice(at + studyEnd.length) }
}
