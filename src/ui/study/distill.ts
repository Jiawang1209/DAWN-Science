import { termsFor, wordingRisks } from './distill-terms.js'
import { searchStudyStructure, type StudyHit } from './structure.js'
import type { StudyPaper } from './types.js'

export const purposes = ['design', 'sample', 'result', 'mechanism', 'limit'] as const
export type Purpose = (typeof purposes)[number]
export type Extract = StudyHit & { purpose: Purpose; score: number }
export interface Digest {
  paper: StudyPaper
  hits: Extract[]
  kind: 'review' | 'observation' | 'experiment' | 'data' | 'unclear'
  limited: boolean
}
export type Citation = Extract & { id: string; title: string; doi: string }
export const readable = (s: string) =>
  s
    .replace(/(?<=\p{Ll})-\n(?=\p{Ll})/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
const normalize = (s: string) => readable(s).normalize('NFKC').toLowerCase()
const design =
  /\b(?:we (?:used|used a|measured|estimated|conducted|tested|sampled|compared|investigated|evaluated|analy[sz]ed)|controlled experiment|eddy covariance|experiment(?:al)? (?:design|site)|meta-analysis (?:was|of)|random forest|regression model|our (?:field )?experiment|plot[s]? (?:were|with)|effects? of .{0,75}(?:on |studied|grazing intensities))\b|采用|选取|基于.{2,22}数据|观测试验|设置.{1,12}处理|处理组/i
const counted =
  /\b(?:\d+(?:[.,]\d+)?|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|thirty|forty|fifty)\s*(?:different |sampling |grazing |field |consecutive |grassland |controlled |replicate |experimental |study |paired |permanent |independent |distinct |nested ){0,3}(?:sites?|sets?|intensities|plots?|pairs?|studies|data ?sets?|samples?|years?|quadrats?|replicates?|regions?|locations?|ecosystems?|treatments?|observations?|stations?|transects?|exclosures?|species)\b|\bn\s*=\s*\d+|\d+\s*(?:篇|项研究|个样|个站|个处理|块样地|组数据|组观测|年连续)/i
const years = /\b(?:19|20)\d{2}\s*(?:[-–−]|to|至)\s*(?:19|20)\d{2}\b/
const effect =
  /\b(?:decreas\w*|increas\w*|declin\w*|reduc\w*|higher|lower|lowest|highest|varied|enhanced|greater|less|smaller|positive(?:ly)?|negative(?:ly)?|little affected|(?:not|no|weakly) (?:\w+ ){0,3}(?:significant|differ|affect\w*|effect\w*|change\w*)|net (?:annual |carbon |co2 ){0,2}(?:sink|source)s?|rmse|r2|correlated|explained)\b|升高|降低|减少|提高|增加|显著|不显著|无明显|正相关|负相关|年碳汇|年碳源/i
const finding =
  /\b(?:our (?:study|results?|analysis|findings?)|we (?:found|show|observed|demonstrate)|results? (?:show|suggest|indicat)|was (?:a )?net|significant(?:ly)?|little affected|respectively|average r2|confidence interval)\b|结果表明|本研究发现/i
const quantitative = /\d\s*%|(?:^|\s)p\s*[=<>≤≥]\s*0|95\s*%?\s*ci\b|rmse|\d[ .\d]*\s*(?:kg|mg|g|mm|cm|m2)\b/i
const explanation =
  /\b(?:may|might|could|possibly|probably) (?:be )?(?:partly |largely |mainly |explained |attributed |related |result |arise |reflect |stem |associated |caused |linked |due )|\b(?:possible|likely|potential|underlying) (?:explanations?|mechanisms?)|\b(?:explained by|attributed to|mediated by|driven by|because of|we speculate|due to)\b|可能(?:与|是|由于|通过|源于)|推测|驱动机制|潜在机制|这或许/i
const response =
  /\b(?:we (?:found|observed|showed|demonstrated)|our (?:results|findings) (?:show|indicat|reveal)|showed (?:a |an )?(?:strong|weak|significant)|significantly (?:affected|altered|varied|changed|improved)|was (?:strongly |positively |negatively )?associated with|did not (?:differ|affect|change)|had (?:a |an )?(?:significant|positive|negative|no) (?:effect|impact))|研究(?:发现|结果)|结果(?:显示|表明)/i
const limits =
  /\b(?:a limitation|limitations? (?:of|include)|limited by|remains? (?:uncertain|unclear|unknown)|further (?:studies|research|investigation|work|measurements)|future (?:experiments|research|studies|work)|more (?:research|studies|measurements) (?:is|are)|caution|uncertaint(?:y|ies) (?:in|of|due)|will be (?:needed|necessary)|cannot (?:exclude|determine|be generalized|rule out)|should (?:be interpreted|be considered|investigate))\b|局限|尚需|仍需|仍不清楚|未来研究|有待|不确定性|尚不明确/i
const fieldTerms: Record<string, string[]> = {
  生物量: ['biomass', 'agb', 'bgb'],
  地上生物量: ['aboveground biomass', 'above-ground biomass', 'agb'],
  放牧: ['grazing', 'grazed', 'herbivory'],
  干旱: ['drought', 'aridity', 'water deficit', 'water stress'],
  多样性: ['biodiversity', 'diversity', 'richness'],
  生态系统功能: ['ecosystem function', 'multifunctionality'],
  生产力: ['productivity', 'primary production', 'gpp', 'npp'],
  物候: ['phenology', 'green-up', 'leaf onset'],
  物种丰富度: ['species richness'],
  物种多样性: ['species diversity', 'species richness'],
  碳通量: ['carbon flux', 'exchange', 'nee', 'carbon sink', 'carbon source', 'co2 source', 'co2 flux'],
  降水: ['precipitation', 'rainfall'],
  碳储量: ['carbon stock', 'carbon storage', 'soc'],
  土壤水分: ['soil moisture', 'soil water'],
}
export function topicTerms(topic: string) {
  return [
    ...new Set(
      topic
        .split(/[;；,，\n]+/)
        .map(normalize)
        .filter(Boolean)
        .slice(0, 12)
        .flatMap((t) => [t, ...(fieldTerms[t] ?? [])]),
    ),
  ]
}
function matches(text: string, terms: string[]) {
  return terms.some((t) =>
    t.length <= 4 && /^[a-z]+$/.test(t) ? new RegExp('\\b' + t + '\\b').test(text) : text.includes(t),
  )
}
function classify(paper: StudyPaper, lead: string): Digest['kind'] {
  const title = normalize(paper.title)
  if (/\bmeta[- ]analys[ie]s|systematic review|整合分析|荟萃分析|系统综述/i.test(title + ' ' + lead.slice(0, 900)))
    return 'review'
  if (/\bdata ?set\b|数据集/.test(title)) return 'data'
  if (/grazing intensities|experiment|manipulat|exclusion|exclosure|试验|实验/.test(lead)) return 'experiment'
  if (/eddy covariance|fluxes|flux tower|ecosystem (?:carbon dioxide|co2) exchange|net ecosystem|观测|监测/.test(lead))
    return 'observation'
  return 'unclear'
}
function rank(hit: StudyHit, terms: string[], groups: string[][], summary: string) {
  const t = normalize(hit.text),
    a = hit.chapter === 'abstract' || (hit.page <= 2 && t.length >= 35 && summary.includes(t)),
    m = hit.chapter === 'methods',
    r = hit.chapter === 'results',
    d = hit.chapter === 'discussion'
  const topic = groups.length ? groups.every((group) => matches(t, group)) : matches(t, terms)
  if (
    (a && hit.page > 2) ||
    /^(?:[a-z]+(?:-[a-z]+)?\s+[a-z]{1,3},\s*){2,}|^\d+\.\s|line is a regression|^\b(?:the )?dotted line|table \d+\.|^(?:copyright|abstract|acknowledg|keywords|page \d+)/i.test(
      t,
    )
  )
    return {}
  if (!/[.!?。！？)）]$/.test(t) && !/[\p{Script=Han}]/u.test(t) && t.length < 320) return {}
  if (terms.length && !topic) return {}
  const boosts = Number(topic) * 8
  const values: Partial<Record<Purpose, number>> = {}
  if (
    (t.length < 28 && !/[\p{Script=Han}]/u.test(t)) ||
    t.length < 12 ||
    t.length > 950 ||
    hit.chapter === 'references' ||
    /^(?:fig(?:ure)?\.?|table|图|表)\s*\d|^doi\b|https?:\/\/|copyright|creative commons|editor:|citation:|accepted:|received:|funding:|wrote the paper/i.test(
      t,
    )
  )
    return values
  if (
    (design.test(t) ||
      /weighted log response ratio|effect size|randomi[sz]ed|\bwe (?:employed|studied|collected)/.test(t)) &&
    !d &&
    !r &&
    !/^background/.test(t)
  )
    values.design =
      boosts +
      Number(a) * 9 +
      Number(m) * 8 +
      Number(/weighted log|meta-analysis was conducted|eddy covariance|randomi[sz]ed/.test(t)) * 6 +
      Number(counted.test(t)) * 4 +
      Number(years.test(t)) * 2
  if ((counted.test(t) || (m && years.test(t))) && !d)
    values.sample =
      boosts +
      Number(a || hit.page === 1) * 10 +
      Number(m) * 6 +
      Number(counted.test(t)) * 4 +
      Number(/data ?sets?|studies.{0,10}including/.test(t)) * 5 +
      Number(years.test(t)) * 3 -
      Number(/recovering naturally|annual average|dry years|climate averages/.test(t)) * 7 +
      Number(/a total of|independent|including|[0-9]+ (?:studies|plots|sites|pairs|samples)/.test(t)) * 6
  if (
    (!terms.length || topic) &&
    !m &&
    !/designed to|to better understand|in order to|we hypothesi|we aimed to|研究目的|旨在|为了检验/.test(t) &&
    hit.chapter !== 'intro' &&
    (effect.test(t) || response.test(t) || (finding.test(t) && quantitative.test(t)))
  ) {
    values.result =
      Number(a) * 12 +
      Number(/(?:carbon|co2) sink.{0,160}sources?/.test(t)) * 6 +
      Number(r) * 6 +
      Number(hit.page === 1 && r) * 8 +
      Number(/\bwe observed\b/.test(t)) * 4 +
      Number(
        /net (?:annual |carbon |co2 ){0,2}(?:sink|source)|little affected|results show|our study showed|was not significant|no significant (?:effect|impact)|no effect|影响较小|无显著/.test(
          t,
        ),
      ) *
        6 +
      Number(d) * 2 +
      Number(finding.test(t)) * 4 +
      Number(quantitative.test(t)) * 4 +
      Number(
        /net (?:annual |carbon |co2 ){0,2}(?:sink|source)|little affected|rmse|significantly|95\s*% ci|显著/i.test(t),
      ) *
        5 +
      Number(effect.test(t)) * 2 +
      Number(response.test(t)) * 4 +
      Number(
        /\b(?:we (?:observed|found|showed)|our results|the results (?:indicat|show))|本研究发现|结果表明/i.test(t),
      ) *
        4 -
      Number(
        /\b(?:have been (?:suggested|reported|indicated)|has been (?:reported|suggested)|as (?:previously )?reported|accordance with|as shown by)\b/.test(
          t,
        ),
      ) *
        10 -
      Number(
        /^(?:if |when considering|this study aims|we (?:predict|expect|ask)|although earlier)|^\b(?:it|they|these|this|those|such)\b|\b(?:it is (?:important|essential)|expected to|are likely to|might result in)\b/.test(
          t,
        ),
      ) *
        6 -
      Number(/\b(?:fig(?:ure)?s?\.?|tables?)\s*\d/.test(t) && !response.test(t)) * 2 -
      Number(/previous|earlier studies|et al[.,]|has been|had been|may have|could have|hypothesi/.test(t)) * 6
  }
  if (
    (a || r || d || hit.chapter === 'other') &&
    explanation.test(t) &&
    !/\b(?:et al\.|download|excluded due to|data (?:gap|loss)|sampling (?:error|bias))/.test(t)
  )
    values.mechanism =
      boosts + 4 + Number(d) * 10 + Number(a) * 4 + Number(/may|could|probably|might|possible|可能|推测/.test(t)) * 6
  if (limits.test(t) && (a || d || r || hit.chapter === 'other')) values.limit = boosts + Number(d) * 8 + Number(a) * 6
  return values
}
/** Extractive only. Keep the exact source string for navigation and audit.
 * Never infer independent observations or a pooled effect from a sentence. */
export function distill(paper: StudyPaper, topic = '', matchAll = false): Digest {
  const terms = topicTerms(topic)
  const groups = matchAll
    ? topic
        .split(/[;；,，\n]+/)
        .slice(0, 12)
        .map(topicTerms)
        .filter((t) => t.length)
    : []
  const sentences = searchStudyStructure([paper], '', { unit: 'sentence', limit: 10000 })
  const ranked: Extract[] = []
  const summary = normalize(paper.abstract).slice(0, 8000)
  for (const hit of sentences) {
    const scores = rank(hit, terms, groups, summary)
    for (const purpose of purposes) {
      const score = scores[purpose]
      if (score !== undefined && score > 0) ranked.push({ ...hit, score, purpose })
    }
  }
  const lead = normalize(
    paper.abstract ||
      sentences
        .filter((s) => s.chapter === 'abstract' || s.page === 1)
        .map((s) => s.text)
        .join(' '),
  ).slice(0, 3300)
  const hits: Extract[] = []
  ranked.sort((a, b) => b.score - a.score || a.page - b.page)
  for (const kind of ['sample', 'result', 'design', 'mechanism', 'limit'] as const) {
    // One sentence can describe both the sample and a result.
    const used = new Set<string>()
    let n = 0
    for (const item of ranked) {
      if (item.purpose !== kind) continue
      const key = normalize(item.text)
        .replace(/[^\p{L}\d]/gu, '')
        .slice(0, 110)
      if (used.has(key)) continue
      if ((kind === 'result' || kind === 'limit') && item.score < 4) continue
      if (kind === 'result') {
        const nums = measurements(item.text)
        if (
          nums.length >= 2 &&
          hits.some((h) => h.purpose === kind && nums.every((v) => measurements(h.text).includes(v)))
        )
          continue
      }
      used.add(key)
      hits.push(item)
      if (++n === (kind === 'result' ? 3 : 1)) break
    }
  }
  // In the combined view give sample and result labels priority over design.
  return { paper, hits, kind: classify(paper, lead), limited: sentences.length === 10000 }
}
export function citations(rows: Digest[], which: Purpose | 'all' = 'all') {
  const result: Citation[] = []
  const seen = new Set<string>()
  for (const { paper, hits } of rows)
    for (const h of hits) {
      if (which !== 'all' && which !== h.purpose) continue
      const key = JSON.stringify([paper.id, h.page, h.text])
      if (seen.has(key)) continue
      seen.add(key)
      result.push({ ...h, title: paper.title, doi: paper.doi, id: 'S' + (result.length + 1) })
    }
  return result
}
export function distillPrompt(rows: Citation[], question: string, en: boolean) {
  const ids = rows.map((r) => '[' + r.id + ']').join(' ')
  return {
    instructions:
      (en
        ? 'Summarize the evidence relevant to the question. Output short plain-text sentences, one per line. Begin each line with its exact [S1] or [S2] source labels. Use the actual identifiers. Include only supported observations. Distinguish methods from results and separate non-comparable indicators. Preserve direction, qualifiers, numbers and units. Do not pool values. No headings.'
        : '围绕问题用中文凝练证据，每行一句，句首标原句的编号如 [S1]，可并列多个编号。只用实际提供的编号。保留方向、数字、单位及不确定性。不同指标分开写，区分综述与原始研究，不合并样本或效应量。不要标题。') +
      (en
        ? '\nAccount for the following sources in order. For mixed directions keep each variable with its effect, and keep any limitations. If there is no evidence, say so.'
        : '\n按以下顺序逐条回复，不要漏项。每条只总结该条原句，避免引入其他条目的指标。先写研究对象与条件，再写发现。对多项指标逐个核实增减；保留无显著、可能、部分等限定。若无相关证据，写“材料不足”。采用随附术语，不要重复题名。') +
      '\n' +
      ids,
    material: JSON.stringify({
      question,
      terms: en ? [] : termsFor(rows.map((r) => r.text).join('\n')),
      evidence: rows.map((h) => ({ id: h.id, paper: h.title, page: h.page, role: h.purpose, text: readable(h.text) })),
    }),
  }
}

/** Scientific notation, percentages and signs stay attached. A value in a
 * different excerpt, or a bare number instead of a percentage, is not enough. */
export function measurements(text: string) {
  const normal = readable(text)
    .normalize('NFKC')
    .replace(/[−﹣]/g, '-')
    .replace(/[，,](?=\d{3}(?!\d))/g, '')

  return Array.from(
    normal.matchAll(/(?<![a-zA-Z0-9.])(?:[<>≤≥=]\s*)?[+\-±]?\s*(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+\-]?\d+)?(?:\s*%)?/g),
    (m) => m[0].replace(/\s/g, '').replace(/^([<>≤≥=]?[+\-±]?)\./, '$10.'),
  )
}
export function auditLine(line: string, sources: Citation[]) {
  const labels = Array.from(line.matchAll(/\[S(\d+)\]/g), (m) => 'S' + m[1])
  const cites = sources.filter((s) => labels.includes(s.id))
  const statement = line
    .replace(/\[S\d+\]/g, '')
    .replace(/^(?:[-*•#]\s+)+/, '')
    .trim()
  const empty =
    !/[\p{L}\p{N}]/u.test(statement) ||
    /^(?:材料不足|无(?:结果|信息|依据)|n\/?a|insufficient (?:data|material|evidence))[。.!\s]*$/i.test(statement)
  const valid = !empty && !!cites.length && labels.every((id) => cites.some((s) => s.id === id))
  const source = cites.map((c) => c.text).join(' ')
  const original = normalize(source)
  const values = measurements(statement)
  const newValues = [...new Set(values.filter((n) => !measurements(original).includes(n)))]
  const mixing =
    values.length > 0 && cites.length > 1 && !cites.some((c) => values.every((n) => measurements(c.text).includes(n)))
  // Keep percentages and uncertainty bounds visible even if the model omits them.
  // Do not demand that a cross-study comparison include all source numbers.
  const omitted =
    cites.length === 1
      ? [...new Set(measurements(source).filter((value) => /(?:%|±)/.test(value) && !values.includes(value)))]
      : []
  const orderedPairs = cites
    .map((c) => readable(c.text))
    .filter((s) => /\brespectively\b|分别为|依次为/i.test(s) && measurements(s).length >= 2)
  const down = /\b(?:loss(?:es)?|decreas\w*|declin\w*|reduc\w*|lower|negative)\b|降低|降至|减少|下降|负相关/i
  const up = /\b(?:increas\w*|enhanc\w*|greater|higher|positive)\b|升高|上升|增加|提高|正相关/i
  const nullEffect =
    /\b(?:not|no|little|weakly) (?:\w+ ){0,4}(?:significant\w*|effect\w*|differ\w*|affect\w*|change\w*)|未(?:达|达到|表现出|显示出?|发现|见|出现|观察到)?显著|没有显著|不显著|无显著|影响较小|影响有限/i
  const reversal =
    (/\b(?:higher|lower|greater)\b/i.test(original) &&
      !/\b(?:trend|over time|increas\w*|declin\w*|decreas\w*)\b/i.test(original) &&
      /(?:上升|增加|减少|下降|降低|升高)趋势|\btrend\b/i.test(statement)) ||
    (/\babundance\b/i.test(original) && !/\brichness\b/i.test(original) && /丰富度|\brichness\b/i.test(statement)) ||
    (/\brichness\b/i.test(original) && !/\babundance\b/i.test(original) && /多度|\babundance\b/i.test(statement)) ||
    (/显著|significant(?:ly)?/i.test(statement) &&
      !nullEffect.test(statement) &&
      !/(?:显著|significan|\bp\s*[<≤]|p-value)/i.test(original)) ||
    (down.test(statement) && !down.test(original)) ||
    (up.test(statement) && !up.test(original)) ||
    (nullEffect.test(original) && !nullEffect.test(statement) && /显著|significan/i.test(statement)) ||
    (nullEffect.test(statement) && !nullEffect.test(original)) ||
    (/碳汇|\bsinks?\b/i.test(statement) && !/碳汇|\bsinks?\b/i.test(original)) ||
    (/碳源|\bsources?\b/i.test(statement) && !/碳源|\bsources?\b/i.test(original))
  const conflicting =
    (/(?:decreas|reduc|declin)\w*[^.]{1,260}\b(?:increas|enhanc)\w*|(?:increas|enhanc)\w*[^.]{1,260}\b(?:decreas|reduc|declin)\w*/.test(
      original.replace(/(\d)\.(\d)/g, '$1$2'),
    ) &&
      /(?:increas|decreas|reduc|declin)\w*\s+(?!grazing intensity|temperature|precipitation)/.test(original)) ||
    (/\bsink\b/.test(original) && /\bsources?\b/.test(original))
  const qualifications =
    (nullEffect.test(original) && !nullEffect.test(statement)) ||
    (/\b(?:little|weakly|modest|slight|partially)\b/.test(original) &&
      !/有限|轻微|小幅|略有|部分|较小|微弱|modest|slight|little|weakly/.test(statement)) ||
    (/\b(?:in contrast|whereas|but|reversed)\b/.test(original) &&
      !/而|但|相反|逆转|反向|较小|差异|然而|与之|分别|[，,].{0,60}(?:碳源|碳汇)|but|whereas|unlike|revers/i.test(
        statement,
      )) ||
    (/\b(may|might|possibly|could|potentially)\b|可能/.test(original) &&
      !/\b(may|might|possibly|could|potentially)\b|可能|或许|推测|或为/.test(statement)) ||
    (/\d\s*%\s*(?:ci|confidence interval)/i.test(original) && !/(?:区间|ci|confidence interval)/i.test(statement))
  // Do not infer which group changed from a bag of matching words. Surface
  // the exact restrictive clause next to the draft, in the original order.
  const restrictions = cites
    .flatMap((c) =>
      Array.from(
        readable(c.text).matchAll(
          /\bonly\s+(?!if\b|when\b)[^,.;:()]{1,65}?\b(?:showed|exhibited|increased|decreased|responded|differed|had|experienced|were|was)\b[^,.;:()]{0,96}|(?:仅有|只有|仅)[^，。；：、（）]{1,65}(?:显著|增加|减少|升高|降低)[^，。；：、（）]{0,45}/gi,
        ),
        (m) => m[0].trim(),
      ),
    )
    .slice(0, 3)
  const terms = wordingRisks(source, statement)
  // A bracketed translation added after a bare acronym is unverifiable
  // from this excerpt alone. Keep the original acronym until it is sourced.
  const expansions = Array.from(statement.matchAll(/\b([A-Z]{2,9})\s*[（(]([\u3400-\u9fff]{2,18})[）)]/g))
    .filter(
      ([, short, full]) =>
        source.includes(short!) &&
        !source.includes(full!) &&
        !source.includes('(' + short + ')') &&
        !source.includes('（' + short + '）'),
    )
    .map((m) => m[0])
  const scopeDrift =
    /\bnative (?:plant|vegetation) cover\b/.test(original) &&
    /盖度|覆盖度/.test(statement) &&
    !/本地|原生|乡土|土著|本土|当地|native/i.test(statement)
  const causal = /导致|引起|证明|causes?|proves?/i.test(statement) && !/导致|引起|证明|causes?|proves?/i.test(original)
  return {
    line,
    empty,
    statement,
    conflicting,
    restrictions,
    qualifications,
    terms,
    scopeDrift,
    expansions,
    cites,
    valid,
    newValues,
    omitted,
    orderedPairs,
    mixing,
    reversal,
    causal,
    flagged:
      conflicting ||
      restrictions.length > 0 ||
      qualifications ||
      terms.length > 0 ||
      scopeDrift ||
      expansions.length > 0 ||
      !statement ||
      !valid ||
      newValues.length > 0 ||
      omitted.length > 0 ||
      orderedPairs.length > 0 ||
      mixing ||
      reversal ||
      causal,
  }
}
export const auditSummary = (answer: string, refs: Citation[]) =>
  answer
    .split(/\r?\n|(?<=[。！？.!?])\s*(?=\[S\d+\])/u)
    .filter((line) => line.trim())
    .map((line) => auditLine(line, refs))

/** Keep one card per request. The renderer supplies the citation for this
 * single known source, even for models that cannot emit reliable identifiers. */
export function singlePrompt(row: Citation, question: string, en: boolean) {
  return {
    instructions: en
      ? 'Restate the supplied excerpt as one short plain-text finding. Use only this excerpt. Retain the study population, exact direction, uncertainty, numerical results and units. Never add citations.'
      : '仅依据所给的一条原文，写一句独立、准确的中文研究发现。问题只用来确定重点，不要从问题推断结果。原文没有的数据不补写。保留研究对象、各指标的增减方向、原始数值、区间、单位和不确定性。优先用提供的术语。不可省略本地、特定类群、地点、样本数等限定。准确区分模拟、作者结果和他人研究。急剧变化不等于统计显著。遇到比较或多个变化时，逐个对应原文中各组和各指标，尤其检查 only、respectively、无显著、正负号。不得把相关性改为因果，不扩大到全文。只回复一个自然段，不要编号、标题或引文。',
    material: JSON.stringify({ question, terms: en ? [] : termsFor(row.text), excerpt: readable(row.text) }),
  }
}
export function bindAnswer(source: Citation, reply: string) {
  const line = reply
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\[S\d+\]/g, '')
    .trim()
  return '[' + source.id + '] ' + line
}
