import { expect, it } from 'vitest'
import { emptyPaper, studyBibliography } from '../../src/ui/study/model.js'
import { findSentences, linkSentence } from '../../src/ui/study/review-search.js'
import { discussionSearch } from '../../src/ui/study/discussion-search.js'
import { assess, bindClaim, claimReady, createLedger, visibleSources } from '../../src/ui/study/synthesis-model.js'
import { reviewMarkdown, exportTables } from '../../src/ui/study/synthesis-export.js'

it('imports plain tagged exports, preserves authors, abstracts and identifiers, and ignores attachment paths', () => {
  const nbib = 'PMID- 123\nTI  - Site A\n      repeated\nFAU - Chen, Ming\nAU  - Chen M\nFAU - Lin, Hong\n' +
    'AB  - Warm\n      grasslands.\nJT  - Ecology\nDP  - 2022 Oct\nLID - 11 [pii]\nAID - 10.1111/AbC [doi]\nOT  - ecology\n\n' +
    'PMID- 124\nTI  - Site B\nAU  - Li Y'
  expect(studyBibliography(nbib)).toMatchObject([
    { title: 'Site A repeated', authors: 'Chen, Ming, Lin, Hong', year: '2022', doi: '10.1111/abc',
      abstract: 'Warm grasslands.', journal: 'Ecology', tags: ['ecology'] },
    { title: 'Site B', authors: 'Li Y' },
  ])
  expect(studyBibliography('FN Clarivate\nVR 1.0\nPT J\nTI Meadow\nAF Chen, Li\n   Wang, Hui\nSO Ecology\nPY 2025\nDE red; green\nER\nPT J\nTI Dry sites\nER\nEF'))
    .toMatchObject([{ authors: 'Chen, Li, Wang, Hui', tags: ['red', 'green'] }, { title: 'Dry sites' }])
  expect(studyBibliography('%0 Journal Article\n%T Wetlands\n%R https://doi.org/10.1234/abc\n%> file:///ignored.pdf\n%0 Book\n%T Flora'))
    .toMatchObject([{ doi: '10.1234/abc', hasPdf: false }, { title: 'Flora' }])
  const xml = '<xml><records><record><titles><title>Forest &amp; <style>Canopy</style></title></titles>' +
    '<abstract>Surveys.</abstract><pdf-urls><url>internal-pdf://irrelevant</url></pdf-urls></record></records></xml>'
  expect(studyBibliography(xml)).toMatchObject([{ title: 'Forest & Canopy', hasPdf: false, abstract: 'Surveys.' }])
  expect(() => studyBibliography('<!DOCTYPE xml>' + xml)).toThrow('DTD')
  expect(() => studyBibliography('<xml>')).toThrow('Invalid EndNote XML')
  expect(() => studyBibliography('PMID- 12\nTI  - Site A\n'.repeat(5001))).toThrow('5000')
})

it('searches the full scope including late pages and respects cancellation', async () => {
  const rows = Array.from({length: 60}, (_, i) => ({
    ...emptyPaper(String(i), 'Field plots'), abstract: i % 2 ? 'Water levels.' : '',
  }))
  const paper = emptyPaper('late', 'Dry steppe')
  paper.pages = [{ page: 1, origin: 'native', text: 'Method' },
    { page: 2, origin: 'native', text: 'Grazing reduces aboveground biomass.' }]
  const result = await discussionSearch([...rows, paper], '地上生物量', 3, new AbortController().signal, () => false)
  expect(result.coverage).toEqual({ searched: 61, readable: 31, matched: 1 })
  expect(result.papers).toHaveLength(3)
  expect(result.papers[0]?.id).toBe('late')
  expect(result.priority('late', 2)).toBe('aboveground biomass')
  await expect(discussionSearch(rows, 'biomass', 2, AbortSignal.abort(), () => false)).rejects.toThrow()
})

it('keeps direct passages out of extraction and invalidates use on a page revision or unlink', async () => {
  const paper = emptyPaper('id', 'Field study')
  const quote = 'Grazing reduced aboveground biomass in a field trial.'
  paper.pages = [
    { page: 1, origin: 'native', text: quote + '\nReferences\nSmith et al. Grazing. 1999.' },
    { page: 2, origin: 'native', text: 'Doe et al. Grazing. 2000.' },
  ]
  paper.abstract = 'Grazing survey.'
  const found = await findSentences([paper], '放牧与地上生物量', new AbortController().signal)
  expect(found.map(hit => hit.quote)).toEqual([quote, paper.abstract])
  const hit = found[0]!
  const ledger = createLedger(), claim = bindClaim('放牧会降低地上生物量。')
  ledger.sections[0]!.claims = [claim]
  const updated = linkSentence(ledger, claim.id, hit, false)
  expect(linkSentence(updated, claim.id, hit, false)).toBe(updated)
  const sources = visibleSources(updated, [paper])
  expect(visibleSources(updated, [paper], false).size).toBe(0)
  expect(visibleSources(updated, []).size).toBe(0)
  const current = updated.sections[0]!.claims[0]!
  expect(claimReady(current, sources)).toBe(false)
  const checked = assess(current, [...sources.values()][0]!, 'supports', '')
  updated.sections[0]!.claims = [checked]
  expect(claimReady(checked, sources)).toBe(true)
  expect(reviewMarkdown(updated, [paper])).toContain(quote)
  expect(exportTables(updated, [paper]).confirmed).toHaveLength(1)
  paper.pages[0]!.text += ' Later revision.'
  expect(claimReady(checked, visibleSources(updated, [paper]))).toBe(false)
  expect(linkSentence(ledger, claim.id, hit, false)).toBe(ledger)
  updated.sections[0]!.claims = []
  expect(visibleSources(updated, [paper]).size).toBe(0)
})

it('keeps a named metric distinct from broader ecological terminology', async () => {
  const paper = emptyPaper('trial', 'Diversity trial')
  paper.abstract = 'Richness decreased at site A. The Shannon index increased at site B.'
  const hits = await findSentences([paper], '用 Shannon 指数度量多样性', new AbortController().signal)
  expect(hits.map(hit => hit.quote)).toEqual(['The Shannon index increased at site B.'])
})
