import { auditLine, auditSummary, readable, type Citation } from './distill.js'
import { comparisonRisk, outcomeKeys } from './compare-outcomes.js'
import { termsFor } from './distill-terms.js'
import type { EvidenceNote } from './research-model.js'

// A paper can be imported as a record and a PDF. Collapse matching IDs,
// DOIs and identical normalized titles before counting distinct sources.
// Distinct publications need not be independent datasets.
function identities(h: Citation) {
  const doi = h.doi
    .trim()
    .toLowerCase()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/, '')
  const title = h.title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
  return ['id:' + h.paperId, ...(doi ? ['doi:' + doi] : []), ...(title ? ['title:' + title] : [])]
}
export function sourceGroups(refs: Citation[]) {
  const sets: Set<string>[] = []
  for (const h of refs) {
    const keys = new Set(identities(h))
    for (let i = sets.length - 1; i >= 0; i--) {
      const prev = sets[i]!
      if (![...prev].some((k) => keys.has(k))) continue
      for (const k of prev) keys.add(k)
      sets.splice(i, 1)
    }
    sets.push(keys)
  }
  return sets.length
}
export const facets = [
  ['共同发现', 'Agreement'],
  ['差异与边界', 'Differences and limits'],
  ['可能机制', 'Possible mechanism'],
  ['待验证问题', 'Open question'],
] as const
export function crossPrompt(refs: Citation[], question: string, en: boolean) {
  const outcomes = refs.map((h) => outcomeKeys(h.text))
  const shared = outcomes.some((keys, i) =>
    outcomes
      .slice(i + 1)
      .some((other, j) => keys.some((k) => other.includes(k)) && sourceGroups([refs[i]!, refs[i + j + 1]!]) > 1),
  )
  const task = en
    ? 'Write a critical comparison in English. Return 1–5 short lines, no markdown. Begin each line with at least two real source IDs from distinct papers in consecutive brackets, then one of the allowed labels and a dash. Use relevant sources only. No other text.'
    : '用中文对选定的证据作跨篇综合，输出 1 到 5 行。每行开头必须连续写出至少两篇不同论文的真实原句编号，每个编号单独用方括号括住，接分类、空格、破折号和一句中文。不写标题、序号或额外解释。'
  const first = refs[0],
    second = refs.find((c) => first && sourceGroups([first, c]) > 1)
  const template =
    first && second
      ? '[' + first.id + '][' + second.id + '] ' + (en ? 'Differences and limits — …' : '差异与边界 — …')
      : ''
  const shape = facets
    .filter((_, i) => i === 1 || (shared && (i !== 2 || refs.some((h) => h.purpose === 'mechanism'))))
    .map((f) => f[en ? 1 : 0])
    .join(' / ')
  const rules = !shared
    ? en
      ? 'No shared response variable was identified. Write only Differences and limits. Pair adjacent sources, each source once where possible. Name the measure in each excerpt in the order cited and state why they are not directly comparable. No extrapolation, mechanisms, effects, questions, numbers or claims of missing research. No evidence beyond the excerpts.'
      : '未识别出共同响应指标。只写差异与边界。按原句顺序两两配对，尽量每条只用一次。每行依引用顺序分别说明两句各自报告的具体指标，并指出不可直接比较。禁止添加影响关系、机制、显著性、数字、研究空白或问题。不得从用户问题补充事实。'
    : en
      ? 'Compare measured outcomes, levels, exposure, comparisons, spatial and temporal scale. If outcomes differ, state why they cannot be combined. Report agreement only for matching variables and directions. Differences alone are not contradictions. Give mechanisms only if the excerpts suggest them, explicitly as hypotheses. Do not infer causality, statistical significance, independent samples, pooled numbers, or gaps in the wider literature. Only papers sharing the same outcome can be used for a question, mechanism or agreement. A mechanism requires a mechanism excerpt. Omit unsupported categories.'
      : '比较对象、处理、对照、测量指标、时空尺度和方向。仅在指标和方向可比时概括共同发现。不同指标请明确不可比的原因，差异不一定是矛盾。机制必须有依据，明确写成可能的解释。提出可检验的问题、机制和共同发现均需相同指标。机制还须引用 mechanism 句。缺少依据的分类跳过。不添加外部知识、数值、显著性、因果关系或总体效应，不假定样本独立，不把选句没说过的事写成领域空白。保留范围与不确定性。'
  const pairs: string[] = []
  // Give each paper a turn before reusing additional excerpts. An odd
  // final source still needs a partner from a different study.
  const unique: Citation[] = [], remaining: Citation[] = []
  for (const ref of refs) {
    const added = sourceGroups([...unique, ref]) > unique.length
    if (added) unique.push(ref)
    else remaining.push(ref)
  }
  const queue = [...unique, ...remaining]
  while (queue.length && pairs.length < 5) {
    const left = queue.shift()!
    const i = queue.findIndex((other) => sourceGroups([left, other]) > 1)
    const right = i >= 0 ? queue.splice(i, 1)[0] : refs.findLast(other => sourceGroups([left, other]) > 1)
    if (!right) continue
    pairs.push('[' + left.id + '][' + right.id + ']')
  }
  return {
    instructions: [
      task,
      shape,
      rules,
      ...(!shared
        ? [
            (en
              ? 'Exactly one line for each pair. Name both measures. Do not simply say “no common outcomes”. '
              : '每对只写一行。每行要点明两个具体指标，不能只说没有共同指标。请严格按以下配对顺序作答。') +
              pairs.join(' '),
          ]
        : []),
      (en
        ? 'Example of format only, use the actual relevant IDs for each line. '
        : '格式示意，请按每行实际依据更换编号和分类。') + template,
    ].join('\n'),
    material: JSON.stringify({
      question,
      terms: en ? [] : termsFor(refs.map((h) => h.text).join('\n')),
      excerpts: refs.map((h, i) => ({
        id: '[' + h.id + ']',
        indicators: outcomes[i],
        page: h.page,
        role: h.purpose,
        text: readable(h.text),
      })),
    }),
  }
}
function facetOf(statement: string) {
  const folded = statement
    .trim()
    .replace(/^[*\s#\-【]+/, '')
    .toLowerCase()
  return facets.findIndex((pair) =>
    pair.some((label) => folded.startsWith(label.toLowerCase()) && /^[\s】—:：\-*]/u.test(folded.slice(label.length))),
  )
}
function checked(a: ReturnType<typeof auditLine>, cross: boolean) {
  const facet = cross ? facetOf(a.statement) : -1
  const count = sourceGroups(a.cites)
  const single = cross && count < 2
  const body =
    facet >= 0
      ? a.statement
          .replace(
            /^[*\s#\-【]*(?:共同发现|差异与边界|可能机制|待验证问题|agreement|differences and limits|possible mechanism|open question)[\s】—:：\-*]+/i,
            '',
          )
          .trim()
      : a.statement
  const unlabeled = cross && (facet === -1 || !/[\p{L}]/u.test(body))
  const numbers = a.newValues.length > 0 || a.mixing
  const risk = comparisonRisk(a.cites, facet, body)
  const blocked =
    !a.valid || single || unlabeled || numbers || !!risk || a.reversal || a.scopeDrift || a.expansions.length > 0
  return { ...a, risk, facet, count, single, unlabeled, blocked, flagged: a.flagged || blocked }
}
export function checkDraft(answer: string, refs: Citation[], edits: Record<number, string>, cross: boolean) {
  // A full line is the unit edited and reviewed. Revalidate it without trusting
  // the prior IDs, including when someone appends another line or changes a tag.
  // Fold verbatim repeats before indexing reviewer edits. Keep different
  // source IDs and differing measurements as separate claims.
  const seen = new Set<string>()
  const rows = auditSummary(answer, refs).filter((a) => {
    const key = a.line.trim()
    if (cross && seen.has(key)) return false
    seen.add(key)
    return true
  })
  return rows.map((a, i) => checked(edits[i] === undefined ? a : auditLine(edits[i]!, refs), cross))
}
export function questionFromDraft(
  checks: ReturnType<typeof checkDraft>,
  accepted: number[],
  refs: Citation[],
  en: boolean,
) {
  const reviewed = checks.filter((r, i) => !r.blocked && accepted.includes(i))
  const evidence: EvidenceNote[] = []
  for (const h of refs) {
    const cited = reviewed.filter((r) => r.cites.some((c) => c.id === h.id))
    if (!cited.length) continue
    evidence.push({
      paperId: h.paperId,
      page: h.page,
      title: h.title,
      quote: h.text,
      sourceLabel: h.id,
      role: h.purpose === 'limit' || cited.every((c) => c.facet === 3) ? 'gap' : 'basis',
    })
  }
  const notes = [
    en
      ? 'AI-assisted draft · manually selected, verify against linked excerpts'
      : 'AI 辅助草稿 · 已人工选用，请对照关联证据',
    ...reviewed.map((r) => r.cites.map((c) => '[' + c.id + ']').join('') + ' ' + r.statement),
  ]
  return { notes: notes.join('\n'), evidence, reviewed }
}
