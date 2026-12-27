import type { Citation } from './distill.js'

// These are conservative text cues, not a finding of equivalence. A shared
// exposure, topic, taxon or site alone is insufficient. Resolve qualified
// metrics first so “aboveground” and “belowground” don't collapse to biomass.
const indicators: [string, RegExp][] = [
  ['aboveground biomass', /\babove[- ]?ground biomass\b|\bagb\b|地上生物量/i],
  ['belowground biomass', /\bbelow[- ]?ground biomass\b|\bbgb\b|地下生物量/i],
  ['root biomass', /\broot biomass\b|根系?生物量/i],
  ['total biomass', /\btotal biomass\b|总生物量/i],
  ['biomass', /\bbiomass\b|生物量/i],
  ['native plant cover', /\bnative (?:plant|vegetation) cover\b|(?:本地|乡土|原生)植物盖度/i],
  ['vegetation cover', /\b(?:plant|vegetation) cover\b|植被盖度/i],
  ['canopy cover', /\bcanopy cover\b|冠层盖度/i],
  ['native plant abundance', /\bnative plant abundance\b|(?:本地|乡土|原生)植物多度/i],
  ['plant abundance', /\bplant abundance\b|植物多度/i],
  ['community composition', /\bcommunity compositions?\b|群落组成/i],
  ['functional divergence', /\bfunctional divergence\b|功能离散度/i],
  ['regression slope', /\bregression slopes?\b|回归斜率/i],
  ['plant height', /\b(?:plant|vegetation) height\b|株高|植被高度/i],
  ['species richness', /\bspecies richness\b|物种丰富度/i],
  ['functional diversity', /\bfunctional diversity\b|功能多样性/i],
  ['species diversity', /\bspecies diversity\b|物种多样性/i],
  ['species composition', /\bspecies composition\b|物种组成/i],
  ['species abundance', /\bspecies abundance\b|物种多度/i],
  ['species evenness', /\bspecies evenness\b|物种均匀度/i],
  ['soil organic carbon', /\bsoil organic carbon\b|\bsoc\b|土壤有机碳/i],
  ['soil carbon', /\bsoil carbon\b|土壤碳/i],
  ['soil moisture', /\bsoil moisture\b|土壤水分/i],
  ['soil respiration', /\bsoil respiration\b|土壤呼吸/i],
  ['net primary production', /\bnet primary product(?:ion|ivity)\b|\bnpp\b|净初级生产[力量]/i],
  ['gross primary production', /\bgross primary product(?:ion|ivity)\b|\bgpp\b|总初级生产[力量]/i],
  ['water use efficiency', /\bwater[- ]use efficiency\b|水分利用效率/i],
  ['gene flow', /\bgene flow\b|基因流/i],
  ['specific root length', /\bspecific root length\b|\bsrl\b|比根长/i],
  ['dry matter intake', /\bdry matter intake\b|干物质采食量/i],
  ['weight gain', /\bweight gain\b|增重/i],
  ['nitrous oxide production', /\b(?:n2o|nitrous oxide) production\b|氧化亚氮产生/i],
  ['carbon allocation', /\b(?:carbon|13c) allocation\b|碳分配/i],
  ['drought occurrence', /\b(?:occurrence|frequency) of (?:extreme )?drought\b|干旱频率/i],
  ['importance value', /\bimportance values?\b|\bIVs\b|重要值/],
]
export function outcomeKeys(text: string) {
  let source = text.normalize('NFKC')
  const names: string[] = []
  for (const [name, pattern] of indicators) {
    if (!pattern.test(source)) continue
    names.push(name)
    source = source.replace(new RegExp(pattern.source, pattern.flags + 'g'), ' ')
  }
  return names
}
export function commonOutcomes(refs: Citation[]) {
  const sets = refs.map((c) => outcomeKeys(c.text))
  return (sets[0] ?? []).filter((name) => sets.every((s) => s.includes(name)))
}
function direction(text: string) {
  if (/not significantly|no (?:significant )?(?:change|difference)|无显著|不显著/i.test(text)) return 0
  const pos = /\b(?:increas\w*|higher|greater|rise|rose|positive)\b|增加|升高|提高|正相关/i.test(text)
  const neg = /\b(?:decreas\w*|lower|smaller|declin\w*|reduc\w*|negative)\b|降低|减少|下降|负相关/i.test(text)
  return pos === neg ? 0 : pos ? 1 : -1
}
export function comparisonRisk(refs: Citation[], facet: number, body: string) {
  if (refs.length < 2 || facet < 0) return
  if (facet === 1) {
    if (
      /^(?:未(?:报告|发现|识别出?)|没有|无|缺乏)(?:相同|共同|可比)(?:的)?(?:响应)?指标[。.!！]?$/i.test(body) ||
      /^no (?:common|shared|comparable) (?:response )?(?:variable|outcome|indicator)s?(?: (?:reported|identified))?\.?$/i.test(
        body,
      )
    )
      return 'vague'
    if (
      /未被研究|没有研究|尚无研究|研究空白|通过.+(?:调控|导致|影响)|导致了?|caused by|no studies|unstudied|research gap/i.test(
        body,
      )
    )
      return 'bridge'
    return
  }
  if (!commonOutcomes(refs).length) return 'outcome'
  if (facet === 0) {
    const signs = refs.map((r) => direction(r.text))
    if (!signs[0] || signs.some((s) => s !== signs[0]) || (direction(body) && direction(body) !== signs[0]))
      return 'direction'
  }
  if (
    facet === 2 &&
    (!refs.some((r) => r.purpose === 'mechanism') ||
      !/可能|推测|假设|\b(?:may|might|could|hypothes\w*|possibly)\b/i.test(body))
  )
    return 'mechanism'
}
