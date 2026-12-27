import { describe, expect, it } from 'vitest'
import { approvedLiteratureModel, literatureModels } from '../../src/electron/literature-models.js'
import { literatureReview } from '../../src/electron/literature-safety.js'

const first = {provider:'a', model:'shared'}
const live = {provider:'b', model:'shared'}
const directory = {
  providers: [first,live].map(({provider}) => ({
    providerId: provider, available: ['shared', 'shared', 'org/large'], models: ['old'],
  })),
  agents: [{kind:'cli',agentId:'external'}, {kind:'native',agentId:'default', ...first}],
}

describe('study model choice', () => {
  it('honors the workbench default at home and the actual live provider after a session switch', () => {
    const home = literatureModels(directory, null, undefined, undefined, 0)
    const session = literatureModels(directory, 'native', live, undefined, 0)
    expect(home).toMatchObject({source:'default',effective:first})
    expect(session).toMatchObject({source:'session',effective:live})
    expect(session.choices).toHaveLength(4)
    expect(approvedLiteratureModel(session, 'b/shared', session.revision)).toEqual(live)
    expect(() => approvedLiteratureModel(session, 'a/shared', home.revision)).toThrow()
    expect(JSON.stringify(session)).not.toContain('native')
  })
  it('exposes only the display name of available services without changing the route', () => {
    const providers = [
      { ...directory.providers[0]!, name: 'Research', endpoint: 'private-server', apiKey: 'private-token' },
      { ...directory.providers[1]!, name: 'Hidden', available: [] },
    ]
    const state = literatureModels({ ...directory, providers }, null, undefined, undefined, 0)
    expect(state.providerNames).toEqual({a: 'Research'})
    expect(JSON.stringify(state)).not.toContain('private-')
    expect(approvedLiteratureModel(state, 'a/shared', state.revision)).toEqual(first)
  })
  it('never falls through to another provider on an unsupported session or a removed model', () => {
    expect(literatureModels(directory, 'cli', undefined, undefined, 0).effective).toBeNull()
    const missing = literatureModels(directory, 'a', first, JSON.stringify({...live,model:'old'}), 0)
    expect(missing.selected?.model).toBe('old')
    expect(missing.effective).toBeNull()
    expect(() => approvedLiteratureModel(missing,'a/shared')).toThrow()
    expect(literatureModels(directory,'a',first,'broken',0,null).effective).toEqual(first)
    expect(() => literatureModels(directory,null,undefined,undefined,0,{...live,apiKey:'not accepted'})).toThrow()
    expect(() => literatureModels(directory,null,undefined,undefined,0,{...live,model:'unknown'})).toThrow()
  })
  it('binds permission to the same account and session; an override can span sessions', () => {
    const saved = JSON.stringify({...live,model:'org/large'})
    const a = literatureModels(directory,'s1',live,saved,1)
    const b = literatureModels(directory,'s2',first,saved,1)
    expect(a.revision).toEqual(b.revision)
    expect(approvedLiteratureModel(b,'b/org/large',a.revision)).toEqual(b.effective)
    const newer = literatureModels(directory,'s2',first,saved,2)
    expect(() => approvedLiteratureModel(newer,'b/org/large',b.revision)).toThrow()
    const x = literatureModels(directory,'s1',first,undefined,2)
    const y = literatureModels(directory,'s2',first,undefined,2)
    expect(() => approvedLiteratureModel(y,'a/shared',x.revision)).toThrow()
  })
  it('restricts independent review to explicit text and bounded encoded images', () => {
    const image = { mimeType:'image/png',data:'YWJj' }
    const payload = {id:crypto.randomUUID(), name:'a/shared',revision:'0'.repeat(64),prompt:'test',images:[image]}
    expect(literatureReview.safeParse(payload).success).toBe(true)
    for (const images of [[{from:'path',path:'a.png'}], [{...image,mimeType:'image/svg+xml'}], Array(6).fill(image)]) {
      expect(literatureReview.safeParse({...payload,images}).success).toBe(false)
    }
  })
})
