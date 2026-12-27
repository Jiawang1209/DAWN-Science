import { matchingTerms, loadTerms, type Term } from './glossary.js'

// Optional user terms take precedence for the same source phrase. Only
// matching entries are sent, alongside the actual evidence selected.
const scientificPairs: Term[] = [
  ['forbs', '非禾本科草本植物'],
  ['grasses', '禾本科植物'],
  ['clipping', '刈割'],
  ['vegetation height', '植被高度'],
  ['abiotic', '非生物'],
  ['biotic', '生物'],
  ['drought', '干旱'],
  ['precipitation', '降水'],
  ['litter', '凋落物'],
  ['livestock exclusion', '禁牧'],
  ['pika', '鼠兔'],
  ['pikas', '鼠兔'],
  ['plant species abundance', '植物物种多度'],
  ['species abundance', '物种多度'],
  ['species richness', '物种丰富度'],
  ['species diversity', '物种多样性'],
  ['root/shoot ratio', '根冠比'],
  ['aboveground biomass', '地上生物量'],
  ['belowground biomass', '地下生物量'],
  ['net ecosystem exchange', '净生态系统交换'],
  ['soil respiration', '土壤呼吸'],
  ['soil moisture', '土壤水分'],
  ['soil organic carbon', '土壤有机碳'],
  ['carbon sink', '碳汇'],
  ['carbon source', '碳源'],
  ['standard deviation', '标准差'],
  ['standard error', '标准误'],
  ['confidence interval', '置信区间'],
  ['vegetation cover', '植被盖度'],
  ['canopy cover', '冠层盖度'],
  ['grazing intensity', '放牧强度'],
  ['cattle grazing', '牛放牧'],
  ['temperate steppe', '温带草原'],
  ['alpine meadow-steppe', '高寒草甸草原'],
  ['alpine shrub-meadow', '高寒灌丛草甸'],
  ['net carbon sink', '净碳汇'],
  ['species composition', '物种组成'],
  ['modest', '有限的'],
  ['little affected', '影响较小'],
  ['control group', '对照组'],
  ['plant height', '株高'],
  ['dry mass', '干质量'],
  ['plant productivity', '植物生产力'],
].map(([en, zh]) => ({ en: en!, zh: zh! }))
export function termsFor(text: string, userTerms: Term[] = loadTerms()) {
  const unique = new Map<string, Term>()
  for (const term of [...scientificPairs, ...userTerms]) unique.set(term.en.trim().toLowerCase(), term)
  return matchingTerms(text, 'zh', [...unique.values()]).slice(0, 40)
}
export function wordingRisks(source: string, output: string) {
  const chinese = /[\u3400-\u9fff]/.test(output)
  const risks: string[] = []
  if (chinese)
    for (const { en, zh } of termsFor(source, [])) {
      if (
        !output.includes(zh) &&
        !output.toLowerCase().includes(en.toLowerCase()) &&
        (/^(?:pikas?|forbs|grasses|clipping|vegetation height|plant height|litter|abiotic|root\/shoot ratio|species richness|species composition|alpine meadow-steppe|alpine shrub-meadow|species abundance|plant species abundance|standard deviation|standard error)$/.test(
          en,
        ) ||
          (en.includes('ground biomass') && /生物量/.test(output) && !/[上下]生物量/.test(output)))
      )
        risks.push(en + ' → ' + zh)
    }
  const units = (s: string) =>
    [
      ...s
        .normalize('NFKC')
        .replace(/−/g, '-')
        .matchAll(/(\d+(?:\.\d+)?)\s*(kg|mg|Mg|µg|μg|g|mm|cm|km|m|ha|°C|°F|K|%)(?![a-zA-Z])/g),
    ].map((match) => [match[1], match[2]] as const)
  const given = units(source)
  for (const [n, unit] of units(output)) {
    const choices = given.filter(([v]) => v === n)
    if (choices.length && !choices.some(([, u]) => u === unit)) risks.push(n + ' ' + unit)
  }
  return [...new Set(risks)]
}
