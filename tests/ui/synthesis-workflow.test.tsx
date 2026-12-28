import { fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { StudySynthesis } from '../../src/ui/study/synthesis.js'
import type { StudyPaper, StudySynthesisProps } from '../../src/ui/study/types.js'
import { $lang } from '../../src/ui/i18n/index.js'

function input():StudySynthesisProps{
  $lang.set('zh')
  const paper:StudyPaper={
    id:'a',title:'地上生物量',authors:'Z',year:'2021',doi:'',abstract:'A grassland experiment.',tags:[],
    pages:[{page:1,text:'Plots were fenced.',origin:'native'},{page:2,text:'Two plots produced 12.3 g/m².',origin:'ocr'}],
    hasPdf:true,createdAt:1,modified:1
  }
  return {
    topic:'草地',papers:[paper],mode:'extract',ask:vi.fn().mockResolvedValue('{"F1":{"value":"围栏试验","excerpt":"Plots were fenced.","page":1}}'),
    onOpen:vi.fn(),onSend:vi.fn(),marks:[]
  }
}

it('verifies the original page before handing off, drafts a claim, resets judgment after correcting a source',async()=>{
  const props=input()
  const view=render(<StudySynthesis {...props}/>)
  fireEvent.click(await screen.findByRole('button',{name:'地上生物量 · 主要结果 · 待提取'}))
  fireEvent.change(screen.getByLabelText('提取值'),{target:{value:'12.3 g/m²'}})
  fireEvent.change(screen.getByLabelText('原文短摘'),{target:{value:'Two plots produced 12.3 g/m².'}})
  expect(screen.getByText('确认取值').hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByText('定位原句'))
  expect((screen.getByLabelText('来源页') as HTMLSelectElement).value).toBe('2')
  fireEvent.click(screen.getByText('看原页'))
  expect(props.onOpen).toHaveBeenCalledWith('a',2,'Two plots produced 12.3 g/m².')
  fireEvent.click(screen.getByText('确认取值'))
  expect(props.onSend).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('在 IDE 旁看'))
  expect(props.onSend).toHaveBeenCalledWith('a',2,expect.stringContaining('Two plots produced 12.3 g/m².'),'pin')
  view.rerender(<StudySynthesis {...props} mode="review"/>)
  fireEvent.click(screen.getByRole('button',{name:/添加论断 · 研究背景/}))
  fireEvent.change(screen.getByLabelText('论断正文 1 · 研究背景'),{target:{value:'观测值为 12.3 g/m²。'}})
  fireEvent.click(screen.getByRole('button',{name:/待核 · 关联依据/}))
  const picker=screen.getByLabelText('关联已核证据') as HTMLSelectElement
  fireEvent.change(picker,{target:{value:picker.options[1]!.value}})
  const choose=screen.getByLabelText('对本句的支持程度') as HTMLSelectElement
  expect(choose.value).toBe('pending')
  fireEvent.change(choose,{target:{value:'supports'}})
  expect(choose.value).toBe('supports')
  fireEvent.change(screen.getByLabelText('论断正文 1 · 研究背景'),{target:{value:'所有样地都达到 12.3 g/m²。'}})
  expect(choose.value).toBe('pending')
  fireEvent.change(choose,{target:{value:'partial'}})
  expect(screen.getByText('请记录部分支持、相反或证据不足的理由。')).toBeTruthy()
  const updated={...props.papers[0]!,pages:props.papers[0]!.pages.map(p=>({...p,text:p.text+' Revised.'}))}
  view.rerender(<StudySynthesis {...props} mode="review" papers={[updated]}/>)
  expect(choose.value).toBe('pending')
  expect(choose.disabled).toBe(true)
})

it('limits AI to empty cells and the current scope, supports cancellation, hides draft content from handoff',async()=>{
  const props=input()
  const view=render(<StudySynthesis {...props}/>)
  fireEvent.click(await screen.findByRole('button',{name:'地上生物量 · 样本量 · 待提取'}))
  fireEvent.change(screen.getByLabelText('提取值'),{target:{value:'secret unsaved draft'}})
  fireEvent.click(screen.getByText('AI 提取'))
  expect(props.ask).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('开始提取'))
  await screen.findByRole('button',{name:'地上生物量 · 研究设计 · 待核'})
  expect(props.ask).toHaveBeenCalledTimes(1)
  const [instructions,material]=vi.mocked(props.ask).mock.calls[0]!
  expect(instructions).not.toContain('样本量')
  expect(instructions).not.toContain('secret')
  expect(material).toContain('Plots were fenced.')
  expect(material).not.toContain('secret')
  expect(props.onSend).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'地上生物量 · 研究设计 · 待核'}))
  fireEvent.click(screen.getByText('确认取值'))
  fireEvent.click(screen.getByText('AI 提取'))
  fireEvent.click(screen.getByText('开始提取'))
  await waitFor(()=>expect(props.ask).toHaveBeenCalledTimes(2))
  expect(vi.mocked(props.ask).mock.calls[1]![0]).not.toContain('研究设计')
  view.rerender(<StudySynthesis {...props} papers={[]}/>)
  expect(screen.queryByText('围栏试验')).toBeNull()
})

it('keeps separate comparisons and supports field selection and setup without any model',async()=>{
  const props=input()
  render(<StudySynthesis {...props}/>)
  fireEvent.click(await screen.findByText('表格工具'))
  fireEvent.click(screen.getByText('字段设置'))
  fireEvent.change(screen.getByLabelText('字段名'),{target:{value:'年份'}})
  fireEvent.click(screen.getByText('添加字段'))
  fireEvent.click(screen.getByText('增加比较'))
  fireEvent.change(screen.getByLabelText('比较名称'),{target:{value:'重复调查'}})
  fireEvent.click(screen.getByText('插入比较行'))
  const grid=screen.getByRole('table')
  expect(within(grid).getByRole('button',{name:'地上生物量 · 重复调查 · 年份 · 待提取'})).toBeTruthy()
  expect(within(grid).getByRole('button',{name:'地上生物量 · 年份 · 待提取'})).toBeTruthy()
  expect(props.ask).not.toHaveBeenCalled()
})

it('aborts extraction when leaving the topic so that a late reply cannot overwrite the next topic',async()=>{
  const props=input()
  const task=vi.fn<StudySynthesisProps['ask']>(()=>new Promise<string>(()=>{}))
  const view=render(<StudySynthesis {...props} ask={task}/>)
  fireEvent.click(await screen.findByText('AI 提取'))
  fireEvent.click(screen.getByText('开始提取'))
  const signal=task.mock.calls[0]![2]
  expect(signal?.aborted).toBe(false)
  view.rerender(<StudySynthesis {...props} ask={task} topic="土壤"/>)
  expect(signal?.aborted).toBe(true)
})

it('stages a single-field re-extraction as a reversible draft and keeps the accepted value',async()=>{
  const props=input()
  render(<StudySynthesis {...props}/>)
  fireEvent.click(await screen.findByRole('button',{name:'地上生物量 · 研究设计 · 待提取'}))
  fireEvent.change(screen.getByLabelText('提取值'),{target:{value:'手工核对的设计'}})
  fireEvent.change(screen.getByLabelText('原文短摘'),{target:{value:'Plots were fenced.'}})
  fireEvent.click(screen.getByText('确认取值'))
  fireEvent.click(screen.getByText('AI 提取'))
  fireEvent.click(screen.getByLabelText('仅重新提取当前格'))
  fireEvent.click(screen.getByText('开始提取'))
  await screen.findByText('查看原记录')
  expect((screen.getByLabelText('提取值') as HTMLTextAreaElement).value).toBe('围栏试验')
  fireEvent.click(screen.getByText('放弃草稿'))
  expect((screen.getByLabelText('提取值') as HTMLTextAreaElement).value).toBe('手工核对的设计')
  expect(screen.getByRole('button',{name:'地上生物量 · 研究设计 · 已确认'})).toBeTruthy()
})

it('adds a multiple-choice column and keeps unstated model values away from human confirmation',async()=>{
  const props=input()
  render(<StudySynthesis {...props}/>)
  fireEvent.click(await screen.findByText('表格工具'))
  fireEvent.click(screen.getByText('字段设置'))
  fireEvent.change(screen.getByLabelText('字段名'),{target:{value:'干扰类型'}})
  fireEvent.change(screen.getByLabelText('字段类型'),{target:{value:'multiple'}})
  fireEvent.change(screen.getByLabelText('候选选项'),{target:{value:'放牧\n围栏\n刈割'}})
  fireEvent.click(screen.getByText('添加字段'))
  fireEvent.click(screen.getByRole('button',{name:'地上生物量 · 干扰类型 · 待提取'}))
  fireEvent.change(screen.getByLabelText('原文短摘'),{target:{value:'Plots were fenced.'}})
  expect(screen.getByText('确认取值').hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByLabelText('围栏'))
  fireEvent.click(screen.getByText('确认取值'))
  expect(screen.getByRole('button',{name:'地上生物量 · 干扰类型 · 已确认'}).textContent).toContain('围栏')
})
