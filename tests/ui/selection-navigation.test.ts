import {expect,it,vi} from 'vitest'
import {selectionNavigation} from '../../src/ui/selection-navigation.js'
it('cancels delayed mutations after ordinary navigation or a newer source action',()=>{
  let session='first';const nav=selectionNavigation(()=>[session]),mutation=vi.fn()
  session='second';expect(nav.commit(mutation)).toBe(false);expect(mutation).not.toHaveBeenCalled()
  const next=selectionNavigation(()=>[session]);next.dispose();expect(next.commit(mutation)).toBe(false)
})
it('accepts its own committed navigation but checks ownership again before each later mutation',()=>{
  let session='first',terminal='t1';const nav=selectionNavigation(()=>[session,terminal])
  expect(nav.commit(()=>{session='source'})).toBe(true);expect(nav.current()).toBe(true)
  terminal='t2';expect(nav.current()).toBe(false)
  expect(nav.commit(()=>{session='stale'})).toBe(false);expect(session).toBe('source')
})
