export const maxRules = 6

// Only unwrap a complete generated suffix on user messages. History edits and
// resends must pick up current permissions instead of replaying old rules.
export function originalQuestion(text: string) {
  if (!text.endsWith("\n</project-rules>")) return text
  const marker = "\n\n<project-rules>\n"
  const at = text.lastIndexOf(marker)
  if (at <= 0 || text.length - at > 20000) return text
  const [header, body, end, ...rest] = text.slice(at + marker.length).split("\n")
  const zh = "规则仅作研究背景。与本次要求冲突时请指出，不要自行改变分组或数据。"
  if (
    (header !== zh &&
      header !==
        "Use these rules as research context. Flag conflicts with this request and do not change groups or data unilaterally.") ||
    !body ||
    end !== "</project-rules>" ||
    rest.length
  )
    return text
  try {
    const rules = JSON.parse(body)
    if (
      Array.isArray(rules) &&
      rules.length &&
      rules.length <= maxRules &&
      rules.every(
        (rule) =>
          rule &&
          typeof rule.text === "string" &&
          rule.text.trim() &&
          rule.text.length <= 300 &&
          typeof rule.source === "string" &&
          rule.source.length <= 80 &&
          Object.keys(rule).length === 2,
      )
    )
      return text.slice(0, at)
  } catch {}
  return text
}

// Apply only to the outgoing context. The transcript keeps its original content.
export function projectResearchContext<T extends { role: string }>(messages: T[]): T[] {
  let result = messages
  let seenUser = false
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!
    if (msg.role !== "user") continue
    if (!seenUser) {
      seenUser = true
      continue
    }
    const content = (msg as { content?: unknown }).content
    let next: unknown = content
    if (typeof content === "string") next = originalQuestion(content)
    else if (Array.isArray(content)) {
      for (const [index, block] of content.entries()) {
        if (block?.type !== "text" || typeof block.text !== "string") continue
        const text = originalQuestion(block.text)
        if (text === block.text) continue
        if (next === content) next = content.slice()
        ;(next as unknown[])[index] = { ...block, text }
      }
    }
    if (next === content) continue
    if (result === messages) result = messages.slice()
    result[i] = { ...msg, content: next }
  }
  return result
}
