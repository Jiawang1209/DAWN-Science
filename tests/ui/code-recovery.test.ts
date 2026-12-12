import { afterEach, expect, it, vi } from 'vitest'
import { atom } from 'nanostores'
import type { CodeDocument, CodeEditorStore } from '../../src/ui/state/code-editor.js'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules() })

async function setup(remote = false) {
  vi.useFakeTimers()
  const store = { put: vi.fn(), delete: vi.fn(), index: () => ({ openCursor: () => ({}) }) }
  const db = { transaction: () => ({ objectStore: () => store }) }
  const open = vi.fn(() => {
    const req = { result: db, onsuccess: () => {} }
    void Promise.resolve().then(() => req.onsuccess())
    return req
  })
  vi.stubGlobal('indexedDB', { open })
  vi.stubGlobal('IDBKeyRange', { upperBound: () => 0 })
  const { watchDrafts } = await import('../../src/ui/code-recovery.js')
  const doc = { id:'a', scope:{key:'s', kind:'native',sessionId:'s',owner:remote?{connectionId:'r'}:{}}, language:'python', text:'', savedText:'' } as CodeDocument
  const $documents = atom({a:doc})
  const fail = vi.fn()
  const stop = watchDrafts({$documents} as unknown as CodeEditorStore, fail)
  async function edit(text:string, savedText='') {
    $documents.set({a:{...doc,text,savedText}})
    await vi.advanceTimersByTimeAsync(650)
  }
  return {store,fail,edit,stop,open}
}

it('preserves the last usable snapshot across overflow and resumes after shrinking',async()=>{
  const {edit,store,fail,stop}=await setup()
  await edit('first')
  expect(store.put).toHaveBeenCalledOnce()
  await edit('A'.repeat(4194305))
  await edit('B'.repeat(4194306))
  expect(store.delete).not.toHaveBeenCalled()
  expect(fail).toHaveBeenCalledOnce()
  await edit('next')
  expect(store.put).toHaveBeenLastCalledWith(expect.objectContaining({text:'next'}))
  await edit('next','next')
  expect(store.delete).toHaveBeenCalledOnce()
  stop?.()
})
it('backs up large documents atomically in bounded pieces', async()=>{
  const {edit,store,stop}=await setup()
  const text='x'.repeat(1048575)+'🌲\r\n'
  await edit(text)
  const record=store.put.mock.calls[0]?.[0]
  expect(record?.chunks?.join('')).toBe(text)
  expect(record.chunks.every((s:string)=>s.length<=1048576)).toBe(true)
  stop?.()
})
it('never backs up a remote script locally', async()=>{
  const {edit,open,stop}=await setup(true)
  await edit('remote')
  expect(open).not.toHaveBeenCalled()
  stop?.()
})
it('retries the next edit after storage failed to open',async()=>{
  const {edit,open,store,fail,stop}=await setup()
  open.mockImplementationOnce(()=>{
    const req={error:new Error('storage unavailable'),onerror:()=>{},onsuccess:()=>{},result:{} as never}
    void Promise.resolve().then(()=>req.onerror())
    return req
  })
  await edit('draft')
  expect(fail).toHaveBeenCalledOnce()
  await edit('later')
  expect(store.put).toHaveBeenCalledOnce()
  stop?.()
})
it('reads a split recovery copy and an older plain-text copy',async()=>{
  const read={result:[
    {key:'old:a',at:Date.now(),chunks:['abc','🌲']},
    {key:'old:b',at:Date.now(),text:'legacy'}
  ],onsuccess:()=>{}}
  const index={openCursor:()=>({}),getAll:()=>{void Promise.resolve().then(()=>read.onsuccess());return read}}
  const db={transaction:()=>({objectStore:()=>({index:()=>index})})}
  vi.stubGlobal('indexedDB',{open:()=>{
    const req={result:db,onsuccess:()=>{}}
    void Promise.resolve().then(()=>req.onsuccess())
    return req
  }})
  vi.stubGlobal('IDBKeyRange',{upperBound:()=>0})
  const {recoverable}=await import('../../src/ui/code-recovery.js')
  expect((await recoverable('s')).map(r=>r.text)).toEqual(['abc🌲','legacy'])
})
