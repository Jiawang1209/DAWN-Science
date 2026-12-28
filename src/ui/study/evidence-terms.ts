export const fieldTerms: Record<string, string[]> = {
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

const stop = new Set('how what are were why the from for which that does these this their and with has under into did paper study studies please about compare'.split(' '))

// An explicit metric in a Chinese query (e.g. Shannon) is more specific than
// a translated field synonym (e.g. diversity). Keep its literal form.
export function namedTerms(input: string) {
  if (!/\p{Script=Han}/u.test(input)) return []
  return [...new Set((input.match(/[\p{Script=Latin}][\p{Script=Latin}\d-]+/gu) ?? [])
    .map(w => w.toLowerCase()).filter(w => w.length >= 3 && w.length <= 80 &&
      !stop.has(w) && !['fig', 'figure', 'table', 'pdf', 'doi', 'meta'].includes(w)))].slice(0, 8)
}

// Only search the documents the researcher has chosen. Expansion is local,
// and never rewrites the question or any text that is shown as a quotation.
export function evidenceTerms(input: string) {
  const text = input.normalize('NFKC').toLowerCase()
  const terms = new Set<string>()
  for (const [zh, alternatives] of Object.entries(fieldTerms)) {
    if (text.includes(zh)) {
      terms.add(zh)
      for (const term of alternatives) terms.add(term)
    }
  }
  for (const token of text.match(/[\p{Script=Han}]{2,}|[\p{Script=Latin}\d][\p{Script=Latin}\d-]+/gu) ?? []) {
    if (terms.size >= 32) break
    if (stop.has(token) || token.length > 100) continue
    terms.add(token)
    if (/^\p{Script=Han}{4,}$/u.test(token)) {
      for (let i = 0; i < token.length - 1 && terms.size < 32; i++) terms.add(token.slice(i, i + 2))
    }
  }
  return [...terms].slice(0, 32)
}

export function evidenceMatch(text: string, terms: string[]) {
  if (!terms.length) return { score: 0, anchor: '' }
  const lower = text.toLowerCase()
  let score = 0, anchor = ''
  for (const term of terms) {
    const short = /^[a-z0-9]{2,4}$/.test(term)
    if (!lower.includes(term) || (short && !new RegExp('\\b' + term + '\\b').test(lower))) continue
    score += Math.min(term.length, 12)
    if (term.length > anchor.length) anchor = term
  }
  return { score, anchor }
}
