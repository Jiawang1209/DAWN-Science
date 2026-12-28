import { describe, expect, it } from 'vitest'
import { checkLiteraturePrompt, literatureOpen, literaturePreferences, literatureReference, literatureTarget } from '../../src/electron/literature-safety.js'

describe('study window IPC payloads', () => {
  it('rejects paths without an authorized PDF or a known paper reference', () => {
    expect(literatureOpen.safeParse({path:'/another/project/path'}).success).toBe(false)
    expect(literatureOpen.safeParse({paperId:'study-a', page:4}).success).toBe(true)
    expect(literatureOpen.safeParse({paperId:'study-a', page:0}).success).toBe(true)
    expect(literatureOpen.safeParse({paperId:'study-a', page:-1}).success).toBe(false)
  })
  it('restricts target metadata, theme and attachments', () => {
    const target = {id:crypto.randomUUID(), title:'Study A', project:'A', remote:true}
    const info = {theme:'dark', lang:'zh', accent:'#aabbcc'}
    expect(literatureTarget.safeParse(target).success).toBe(true)
    expect(literatureTarget.safeParse({...target, sessionId:'abc'}).success).toBe(false)
    expect(literaturePreferences.safeParse(info).success).toBe(true)
    expect(literaturePreferences.safeParse({...info,path:'hidden'}).success).toBe(false)
    const reference = {kind:'quote',paperId:'a',title:'Paper A',page:1,text:'Mean'}
    expect(literatureReference.safeParse(reference).success).toBe(true)
    expect(literatureReference.safeParse({...reference, reviewScript:'method'}).success).toBe(false)
    expect(literatureReference.safeParse({...reference, kind:'pin', reviewScript:'figure'}).success).toBe(true)
    expect(literatureReference.safeParse({...reference, kind:'pin', reviewScript:'apply'}).success).toBe(false)
    expect(literatureReference.safeParse({...reference,image:'https://untrusted.invalid'}).success).toBe(false)
    expect(literatureReference.safeParse({...reference,image:'data:image/svg+xml;base64,AAAA'}).success).toBe(false)
    expect(literatureReference.safeParse({...reference,kind:'execute'}).success).toBe(false)
    expect(literatureReference.safeParse({...reference,text:'0'.repeat(20_001)}).success).toBe(false)
  })
  it('rejects non-text, empty or over-budget material without truncating it', () => {
    for (const prompt of [42, {}, '  ', 'x'.repeat(150_001)]) expect(()=>checkLiteraturePrompt(prompt)).toThrow()
    expect(checkLiteraturePrompt(' −0.12 ')).toEqual(' −0.12 ')
  })
})
