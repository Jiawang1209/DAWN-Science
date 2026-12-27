import { webcrypto } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { createLedger, pendingLink } from '../../src/ui/study/synthesis-model.js'
import { emptyPaper } from '../../src/ui/study/model.js'
import { wordDocument } from '../../src/ui/study/synthesis-office.js'
import type { Manuscript } from '../../src/ui/study/synthesis-writing.js'
import { wordChanges, adoptWordChanges } from '../../src/ui/study/word-roundtrip.js'
import { journalRIS } from '../../src/ui/study/zotero-ris.js'

const id = 'local-test-never-embedded'
const draft: Manuscript = {
  title: 'Wetlands',
  scope: 'Test report',
  en: true,
  options: { excerpts: false, supportedOnly: false },
  omitted: 0,
  sections: [
    {
      name: 'Results',
      paragraphs: [
        { claimId: id, text: 'First claim.', evidence: [], citedIds: ['a'], citation: '[1]', status: '' },
        { claimId: id + '2', text: 'Second claim.', evidence: [], citedIds: ['b'], citation: '[2]', status: 'Pending' },
      ],
    },
  ],
  entries: ['a', 'b'].map((k) => ({
    id: k,
    label: k,
    reference: k,
    incomplete: false,
    paper: { ...emptyPaper(k, 'Study ' + k), doi: '10.1234/test-' + k, authors: 'Chen, T.; Wu, A.', year: '2023' },
  })),
}

it('checks only bookmarked text, matches independent of paragraph order and never adopts changed references', async () => {
  vi.stubGlobal('crypto', webcrypto)
  try {
    const raw = await wordDocument(draft, [], true)
    const file = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.onerror = () => reject(reader.error)
      reader.readAsArrayBuffer(raw)
    })
    const zip = await JSZip.loadAsync(file)
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).not.toContain(id)
    const inspect = async (body: string) => {
      zip.file('word/document.xml', body)
      return wordChanges(await zip.generateAsync({ type: 'arraybuffer' }), draft)
    }
    expect(await inspect(xml)).toMatchObject({ unchanged: 2, matched: 2 })
    const edited = xml.replace('First claim.', 'Draft </w:t></w:r><w:r><w:t>one.').replace('>[1]<', '>(Chen, 2023)<')
    const change = await inspect(edited)
    expect(change.changes).toEqual([
      { id, section: 'Results', before: 'First claim.', after: 'Draft one.', problem: '' },
    ])
    const swapped = await inspect(edited.replace('CITATION DAWN1', 'CITATION DAWN2'))
    expect(swapped.changes[0]!.problem).not.toBe('')
    const updated = structuredClone(draft)
    updated.sections[0]!.paragraphs[0]!.text = 'Local edit.'
    expect(
      (await wordChanges(await zip.generateAsync({ type: 'arraybuffer' }), updated)).changes[0]?.problem,
    ).toBeTruthy()
    const reversed = structuredClone(draft)
    reversed.sections[0]!.paragraphs.reverse()
    await inspect(edited)
    expect((await wordChanges(await zip.generateAsync({ type: 'arraybuffer' }), reversed)).changes).toEqual(
      change.changes,
    )
    expect((await inspect(xml.replace('First claim.', '<w:ins>New</w:ins>'))).changes[0]?.problem).toBeTruthy()
    for (const fragment of [
      '</w:r><m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>x=3</m:t></m:r></m:oMath><w:r>',
      '<w:footnoteReference w:id="1"/>',
      '<w:endnoteReference w:id="2"/>',
      '<w:delText>deleted</w:delText>',
      '<w:softHyphen/>',
      '<w:noBreakHyphen/>',
    ]) {
      const review = await inspect(xml.replace('First claim.', 'Result</w:t>' + fragment + '<w:t>observed.'))
      expect(review.changes[0]?.problem, fragment).toBeTruthy()
      expect(review.unchanged).toBe(1)
      const ledger = createLedger()
      ledger.sections[0]!.claims = [{ id, text: 'First claim.', links: [] }]
      expect(adoptWordChanges(ledger, review.changes)).toBe(ledger)
    }
    const partial = await inspect(xml.replace('DSW_', 'Other_'))
    expect(partial.missing).toBe(1)
    expect(partial.matched).toBe(1)
    const prefix = await inspect(xml.replace('<w:bookmarkStart', '<w:r><w:t>Extra</w:t></w:r><w:bookmarkStart'))
    expect(prefix.changes[0]?.problem).toBeTruthy()
    await expect(inspect(xml.replace(/DSW_/g, 'Other_'))).rejects.toThrow()
    await expect(inspect(xml.replace('<w:document', '<!DOCTYPE document><w:document'))).rejects.toThrow()
    zip.file('word/vbaProject.bin', 'blocked')
    await expect(inspect(xml)).rejects.toThrow()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('retains only reviewer-approved text and notes, invalidates prior judgments and keeps local edits', () => {
  const ledger = createLedger()
  ledger.sections[0]!.claims = [
    {
      id,
      text: 'First claim.',
      links: [{ ...pendingLink('source'), judgment: 'supports', assessedText: 'First claim.', note: 'Personal note' }],
    },
  ]
  const row = { id, section: 'Results', before: 'First claim.', after: 'Results changed.', problem: '' }
  const next = adoptWordChanges(ledger, [row])
  expect(ledger.sections[0]!.claims[0]!.text).toBe(row.before)
  expect(next.sections[0]!.claims[0]).toEqual({
    id,
    text: row.after,
    links: [{ ...pendingLink('source'), note: 'Personal note' }],
  })
  expect(adoptWordChanges(ledger, [{ ...row, problem: 'stale' }])).toBe(ledger)
  expect(adoptWordChanges(next, [{ ...row, after: 'Outdated' }])).toEqual(next)
})

it('exports separate RIS author lines and cannot introduce attachment, path, or second record fields', () => {
  const value = journalRIS({
    ...emptyPaper('x', 'Wetland\nL1  - file://old'),
    authors: 'Chen, X.; Du, Y.',
    doi: 'https://doi.org/10.1234/ABC',
    abstract: 'Test\r\nTY  - JOUR\rER  - ',
  })
  expect(value).toContain('AU  - Chen, X.\r\nAU  - Du, Y.')
  expect(value).toContain('DO  - 10.1234/abc')
  expect(value.match(/^TY  - /gm)).toHaveLength(1)
  expect(value.match(/^ER  - /gm)).toHaveLength(1)
  expect(value).not.toMatch(/^L1  - /m)
})
