import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { QuestionCard } from "../../src/ui/question-card.js"
const record = { requestId: "c1", state: "pending" as const, questions: [
 { id: "q1", question: "范围？", options: [{ label: "全部", description: "保留所有样本" }] },
 { id: "q2", question: "指标？", multi_select: true, options: [{ label: "多样性" }, { label: "丰度" }] },
 { id: "q3", question: "备注？" },
] }
it("左右导航只浏览题目，右侧只有跳过与下一题；浏览未答题不算跳过", () => {
 const answer = vi.fn()
 const { container } = render(<QuestionCard sessionId="nav" record={record} onAnswer={answer} />)
 expect(container.querySelector(".question-primary-actions")?.textContent).toBe("跳过下一题")
 fireEvent.click(screen.getByRole("button", { name: "后一题" }))
 expect(screen.getByRole("heading").textContent).toBe("指标？")
 fireEvent.click(screen.getByRole("button", { name: "上一题" }))
 expect(screen.getByRole("heading").textContent).toBe("范围？")
 expect(answer).not.toHaveBeenCalled()
 expect((screen.getByRole("button", { name: "下一题" }) as HTMLButtonElement).disabled).toBe(true)
})
it("逐题选择与自由输入、明确跳过后整批提交", async () => {
 const answer = vi.fn().mockResolvedValue(undefined)
 render(<QuestionCard sessionId="ui1" record={record} onAnswer={answer} />)
 fireEvent.click(screen.getByRole("radio", { name: /全部/ }))
 fireEvent.click(screen.getByRole("button", { name: "下一题" }))
 fireEvent.click(screen.getByRole("checkbox", { name: "多样性" }))
 fireEvent.change(screen.getByRole("textbox", { name: "输入你的答案" }), { target: { value: "加上均匀度" } })
 fireEvent.click(screen.getByRole("button", { name: "下一题" }))
 fireEvent.click(screen.getByRole("button", { name: "跳过" }))
 await waitFor(() => expect(answer).toHaveBeenCalledWith({ answers: [
 { id: "q1", selected: ["全部"] }, { id: "q2", selected: ["多样性"], custom: "加上均匀度" }, { id: "q3", selected: [] },
 ] }))
})
it("未回答不能前进，提交失败保持答案可重试，收起不是取消", async () => {
 const answer = vi.fn().mockRejectedValueOnce(new Error("连接断开")).mockResolvedValue(undefined)
 render(<QuestionCard sessionId="ui2" record={{ ...record, questions: [record.questions[0]!] }} onAnswer={answer} />)
 expect((screen.getByRole("button", { name: "提交答案" }) as HTMLButtonElement).disabled).toBe(true)
 fireEvent.click(screen.getByRole("button", { name: "收起提问" }))
 expect(answer).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole("button", { name: "展开提问" }))
 fireEvent.change(screen.getByRole("textbox", { name: "输入你的答案" }), { target: { value: "仅健康组" } })
 fireEvent.click(screen.getByRole("button", { name: "提交答案" }))
 await screen.findByText("连接断开")
 expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("仅健康组")
 fireEvent.click(screen.getByRole("button", { name: "提交答案" }))
 await waitFor(() => expect(answer).toHaveBeenCalledTimes(2))
})
it("收起后取消提问失败，错误仍然可见且能够重试", async () => {
 const answer = vi.fn().mockRejectedValueOnce(new Error("取消失败，请重试")).mockResolvedValue(undefined)
 render(<QuestionCard sessionId="cancel-collapsed" record={record} onAnswer={answer} />)
 fireEvent.click(screen.getByRole("button", { name: "收起提问" }))
 fireEvent.click(screen.getByRole("button", { name: "不再提问" }))
 await screen.findByRole("alert")
 expect(screen.getByRole("alert").textContent).toBe("取消失败，请重试")
 fireEvent.click(screen.getByRole("button", { name: "不再提问" }))
 await waitFor(() => expect(answer).toHaveBeenCalledTimes(2))
})
it("会话重挂载保留草稿，另一会话不继承；组词与修饰回车不提交", async () => {
 const one = { ...record, requestId: "draft", questions: [record.questions[0]!] }
 const answer = vi.fn().mockResolvedValue(undefined)
 const first = render(<QuestionCard sessionId="draftA" record={one} onAnswer={answer} />)
 fireEvent.change(screen.getByRole("textbox"), { target: { value: "自定义范围" } })
 fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", isComposing: true })
 fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", ctrlKey: true })
 expect(answer).not.toHaveBeenCalled()
 first.unmount()
 const second = render(<QuestionCard sessionId="draftB" record={one} onAnswer={answer} />)
 expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("")
 second.unmount()
 render(<QuestionCard sessionId="draftA" record={one} onAnswer={answer} />)
 expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("自定义范围")
 fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" })
 await waitFor(() => expect(answer).toHaveBeenCalledTimes(1))
})

it('回改已答题时即使暂停还在同步也保留新输入，回车提交修改后的答案', async () => {
 const onStep = vi.fn().mockResolvedValue(undefined)
 const step = { index: 0, timer: 'paused' as const, answers: [{id:'q1', selected:[],custom:'上半年'}] }
 render(<QuestionCard sessionId="editing" record={{ ...record, step }} onAnswer={vi.fn()} onStep={onStep} />)
 const input = screen.getByRole('textbox') as HTMLTextAreaElement
 fireEvent.change(input, { target: { value: '下半年' } })
 expect(input.value).toBe('下半年')
 fireEvent.keyDown(input, { key:'Enter' })
 await waitFor(() => expect(onStep).toHaveBeenCalledWith('q1',{answer:{id:'q1',selected:[],custom:'下半年'}}))
})
it('按当前题的截止时间读秒，输入或选项变更通知宿主暂停，代答中可手动接管', () => {
 vi.useFakeTimers()
 try {
  const onStep = vi.fn().mockResolvedValue(undefined)
  const timed = { ...record, step: { index: 0, timer: Date.now() + 60000, answers: [] } }
  const props = {sessionId:'timed', onAnswer:vi.fn(), onStep}
  const view = render(<QuestionCard {...props} record={timed} />)
  expect(screen.getByRole('timer').textContent).toBe('60')
  expect(screen.queryByText(/秒后模型代答/)).toBeNull()
  expect(screen.getByRole('button',{name:'暂停计时'})).toBeTruthy()
  act(() => vi.advanceTimersByTime(55000))
  expect(screen.getByRole('timer').textContent).toBe('5')
  expect(screen.getByRole('timer').querySelector('circle[pathLength]')?.getAttribute('stroke-dashoffset')).toBe('55')
  fireEvent.click(screen.getByRole('radio', { name:/全部/ }))
  expect(onStep).toHaveBeenCalledWith('q1','pause')
  view.rerender(<QuestionCard {...props} record={{ ...record, step: { index:1, timer:Date.now()+60000, answers:[] } }} />)
  expect(screen.getByRole('timer').textContent).toBe('60')
  expect(screen.queryByText(/秒后模型代答/)).toBeNull()
  fireEvent.compositionStart(screen.getByRole('textbox'))
  expect(onStep).toHaveBeenCalledWith('q2','pause')
  view.rerender(<QuestionCard {...props} record={{ ...record, step: { index:2, timer:'generating', answers:[] } }} />)
  fireEvent.click(screen.getByRole('button',{name:'停止代答'}))
  expect(onStep).toHaveBeenCalledWith('q3','pause')
 } finally { vi.useRealTimers() }
})

it('文字作答无需先点按钮，开放题没有空选项组，输入暂停计时并按原文提交', async () => {
 const onStep = vi.fn().mockResolvedValue(undefined)
 const timed = { requestId:'one', state:'pending' as const, questions:[{id:'open',question:'目标读者是谁？'}], step: {index:0,timer:Date.now()+60000,answers:[]} }
 render(<QuestionCard sessionId="no-options" record={timed} onStep={onStep} onAnswer={vi.fn()} />)
 expect(screen.queryByRole('group')).toBeNull()
 expect(screen.queryByText('我来回答')).toBeNull()
 fireEvent.change(screen.getByRole('textbox'), {target:{value:'小学五年级的学生'}})
 expect(onStep).toHaveBeenCalledWith('open','pause')
 fireEvent.click(screen.getByRole('button',{name:'提交答案'}))
 await waitFor(() => expect(onStep).toHaveBeenCalledWith('open',{answer:{id:'open',selected:[],custom:'小学五年级的学生'}}))
})
