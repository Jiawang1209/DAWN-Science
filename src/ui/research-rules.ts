import { EN } from "./i18n/en.js"
import { t } from "./i18n/index.js"

export type ResearchRule = { text: string; source: string; auto: boolean; at: number }
export const ruleKey = (project: string) => "dawn.research.rules.v1." + project
export const maxRules = 6
export function readRules(project: string): ResearchRule[] {
  try {
    const raw = localStorage.getItem(ruleKey(project))
    if (!raw || raw.length > 20000) return []
    const rules = JSON.parse(raw)
    if (
      Array.isArray(rules) &&
      rules.length <= maxRules &&
      rules.every(
        (r) =>
          r &&
          typeof r.text === "string" &&
          r.text.trim() &&
          r.text.length <= 300 &&
          typeof r.source === "string" &&
          r.source.length <= 80 &&
          typeof r.auto === "boolean" &&
          Number.isSafeInteger(r.at) &&
          r.at > 0 &&
          r.at < 8640000000000000,
      )
    )
      return rules
  } catch {}
  return []
}

// Only ordinary main-composer messages. Never modify generated requests,
// tool markers, linked script instructions, slash commands or attachments.
export function withResearchRules(project: string | undefined, text: string) {
  if (
    !project ||
    !text.trim() ||
    /^\s*\//.test(text) ||
    /<!-- dawn-|<run-code-request|<project-rules>/.test(text)
  )
    return text
  const active = readRules(project)
    .filter((r) => r.auto)
    .map(({ text, source }) => ({ text, source }))
  if (!active.length) return text
  const body = JSON.stringify(active).replaceAll("<", "\\u003c").replaceAll("@", "\\u0040")
  return (
    text +
    "\n\n<project-rules>\n" +
    t("规则仅作研究背景。与本次要求冲突时请指出，不要自行改变分组或数据。") +
    "\n" +
    body +
    "\n</project-rules>"
  )
}

// Only unwrap a complete generated suffix on user messages. History edits and
// resends must pick up current permissions instead of replaying old rules.
export function originalQuestion(text: string) {
  if (!text.endsWith("\n</project-rules>")) return text
  const marker = "\n\n<project-rules>\n"
  const at = text.lastIndexOf(marker)
  if (at <= 0 || text.length - at > 20000) return text
  const [header, body, end, ...rest] = text.slice(at + marker.length).split("\n")
  const zh = "规则仅作研究背景。与本次要求冲突时请指出，不要自行改变分组或数据。"
  if ((header !== zh && header !== EN[zh]) || !body || end !== "</project-rules>" || rest.length) return text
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
          typeof rule.source === "string" &&
          Object.keys(rule).length === 2,
      )
    )
      return text.slice(0, at)
  } catch {}
  return text
}
