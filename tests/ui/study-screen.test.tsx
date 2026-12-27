import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { $lang } from '../../src/ui/i18n/index.js'
import { emptyPaper, reviewDecision } from '../../src/ui/study/model.js'
import { StudyScreen } from '../../src/ui/study/screen.js'
import type { StudyAsk, StudyPaper } from '../../src/ui/study/types.js'

const a={...emptyPaper('a','First study'),abstract:'Independent plots.',pages:[{page:1,text:'Three plots were measured.',origin:'native' as const}]}
const b={...emptyPaper('b','Second study'),abstract:'Different results.'}
const answer=JSON.stringify({status:'include',reason:'独立样地',excerpt:'Independent plots.',page:0})
beforeEach(()=>{
  $lang.set('zh')
  HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
  HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')}
})
function mount(input:StudyPaper[],ask:StudyAsk){
  const writes=vi.fn(),close=vi.fn(),go=vi.fn()
  function App(){
    const [papers,setPapers]=useState(input)
    return <StudyScreen papers={papers} topic="grassland" ask={ask} close={close} go={go}
      update={paper=>{writes(paper);setPapers(ps=>ps.map(p=>p.id===paper.id?paper:p))}}/>
  }
  const component=render(<App/>)
  return {writes,close,go,...component}
}
async function setGoal(){
  fireEvent.change(await screen.findByLabelText('纳入与排除标准'),{target:{value:'Include independent studies'}})
}

it('scopes suggestions to selected material and skips decided or already-screened papers',async()=>{
  const prior=reviewDecision(b,'grassland','exclude','既有决定')
  const ask=vi.fn<StudyAsk>().mockResolvedValue(answer)
  const {writes}=mount([a,prior],ask)
  await setGoal()
  fireEvent.click(screen.getByText('AI 初筛未核文献'))
  await screen.findByText('确认建议')
  expect(ask).toHaveBeenCalledTimes(1)
  expect(ask.mock.calls[0]![1]).toContain('Independent plots.')
  expect(ask.mock.calls[0]![1]).not.toContain('Three plots')
  expect(ask.mock.calls[0]![1]).not.toContain('Second study')
  expect(writes).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('AI 初筛未核文献'))
  expect(ask).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('确认建议'))
  expect(writes.mock.calls[0]![0].decisions).toMatchObject([{status:'include',topic:'grassland',reason:'独立样地'}])
  fireEvent.change(screen.getByLabelText('纳入与排除标准'),{target:{value:'Different criteria'}})
  expect(screen.getByText('确认建议').hasAttribute('disabled')).toBe(true)
})
it('never automatically excludes on an unmatched quote and requires a reason for a manual exclusion',async()=>{
  const ask=vi.fn<StudyAsk>().mockResolvedValue(JSON.stringify({status:'exclude',reason:'Wrong',excerpt:'Not in the paper'}))
  const other=reviewDecision(a,'other','include','other topic')
  const {writes}=mount([other],ask)
  await setGoal()
  fireEvent.click(screen.getByText('AI 初筛未核文献'))
  await screen.findByText('AI 建议 · 待定')
  expect(screen.getByRole('button',{name:'排除'}).hasAttribute('disabled')).toBe(true)
  fireEvent.change(screen.getByLabelText('人工筛选理由'),{target:{value:'没有对照组'}})
  fireEvent.click(screen.getByRole('button',{name:'排除'}))
  expect(writes.mock.calls[0]![0].decisions).toMatchObject([{topic:'other'},{topic:'grassland',status:'exclude',reason:'没有对照组'}])
  fireEvent.click(screen.getByText('撤销决定'))
  expect(writes.mock.calls[1]![0].decisions).toEqual(other.decisions)
  fireEvent.click(screen.getByText('恢复此决定'))
  expect(writes.mock.calls[2]![0].decisions).toMatchObject([{topic:'other'},{topic:'grassland',status:'exclude'}])
})
it('keeps completed proposals after cancellation, and can jump to the exact cited page',async()=>{
  const ask=vi.fn<StudyAsk>()
    .mockResolvedValueOnce(JSON.stringify({status:'include',reason:'样地记录',excerpt:'Three plots were measured.',page:1}))
    .mockImplementationOnce((_,__,signal)=>new Promise((_,reject)=>signal!.addEventListener('abort',()=>reject(Error('Stopped')))))
  const {writes,go,close}=mount([a,b],ask)
  await setGoal()
  fireEvent.change(screen.getByLabelText('初筛材料'),{target:{value:'pages'}})
  fireEvent.click(screen.getByText('AI 初筛未核文献'))
  await waitFor(()=>expect(ask).toHaveBeenCalledTimes(2))
  fireEvent.click(screen.getByText('停止初筛'))
  await screen.findByText(/已停止 · 1/)
  expect(ask.mock.calls[1]![2]!.aborted).toBe(true)
  expect(writes).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('回原文核对'))
  expect(go).toHaveBeenCalledWith('a',1,'Three plots were measured.')
  expect(close).toHaveBeenCalledTimes(1)
})
