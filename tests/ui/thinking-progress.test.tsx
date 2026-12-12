import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { ConversationView, ThinkingBlock, TranscriptRow } from "../../src/ui/views.js"
import { setLang } from "../../src/ui/i18n/index.js"

afterEach(cleanup)
beforeEach(() => setLang("zh"))

describe("思考段落摘要组件", () => {
  it('从发出请求起就有独立计时，思考开始后仍只有同一个计时器',()=>{
    const session={sessionId:'single-thought',projectId:'p1',agentId:'agent',kind:'native' as const,pinned:false,sortOrder:0,state:'alive' as const,createdAt:'2026-12-05T00:00:00Z'}
    const user={type:'turn' as const,id:'user',who:'user' as const,text:'检查项目',final:true,responseTiming:{startedAt:Date.now()-1000}}
    const {container,rerender}=render(<ConversationView session={session} items={[user]} onSend={()=>{}} />)
    expect(container.querySelector('.waiting')).toBeNull()
    expect(container.querySelector('.response-process-clock')?.textContent).toContain('本轮用时')
    const thought={type:'turn' as const,id:'thought',who:'agent' as const,text:'',thinking:'核查中',thinkingActive:true,final:false}
    rerender(<ConversationView session={session} items={[user,thought]} onSend={()=>{}} />)
    expect(container.querySelector('.waiting')).toBeNull()
    expect(container.querySelectorAll('.brain-circuit-icon[data-active="true"]')).toHaveLength(1)
  })
  it('正文尚未到达时显示真实思考，正文到达后停止动画并保留展开',()=>{
    const item={type:'turn' as const,id:'active-thought',who:'agent' as const,text:'',thinking:'检查内容',thinkingActive:true,final:false}
    const {container,rerender}=render(<TranscriptRow item={item} agentId="agent" />)
    expect(container.querySelector('.brain-circuit-icon')?.getAttribute('data-active')).toBe('true')
    fireEvent.click(container.querySelector('.thought-head')!)
    rerender(<TranscriptRow item={{...item,text:'检查完成',thinkingActive:false,final:true}} agentId="agent" />)
    expect(container.querySelector('.brain-circuit-icon')?.getAttribute('data-active')).toBe('false')
    expect(container.querySelector('.thought-body')?.textContent).toBe('检查内容')
  })
  it("深度思考保留流式摘要和展开原文，不显示秒数", () => {
    const 第一帧 = "第一段首行\n第一段续行\n\n第二段首行\n第二段续行\n\n正在形成的新段"
    const { container, rerender } = render(<ThinkingBlock text={第一帧} />)

    expect(screen.getByText("思考过程")).toBeTruthy()
    expect(container.querySelector('.brain-circuit-icon')?.getAttribute('data-active')).toBe('true')
    expect(container.querySelector(".thought-preview")?.textContent).toBe("第二段首行")
    expect(container.querySelector(".thought-preview")?.classList.contains("sweeping")).toBe(true)

    const 下一帧 = `${第一帧}\n更多未完成内容`
    rerender(<ThinkingBlock text={下一帧} />)
    expect(container.querySelector(".thought-preview")?.textContent).toBe("第二段首行")

    rerender(<ThinkingBlock text={下一帧} ms={2_600} />)
    expect(screen.getByText("思考过程")).toBeTruthy()
    expect(container.querySelector('.brain-circuit-icon')?.getAttribute('data-active')).toBe('false')
    expect(container.querySelector(".thought-secs")).toBeNull()
    expect(container.querySelector(".thought-preview")?.textContent).toBe("正在形成的新段")
    expect(container.querySelector(".thought-preview")?.classList.contains("sweeping")).toBe(false)

    fireEvent.click(container.querySelector(".thought-head")!)
    expect(container.querySelector(".thought-body")?.textContent).toBe(下一帧)
  })

  it("还没有完整段落时不提前显示未完成内容", () => {
    const { container } = render(<ThinkingBlock text="还在写第一段\n这一行也未完成" />)
    expect(container.querySelector(".thought-preview")).toBeNull()
  })

  it('结束但缺少时长的历史思考不会继续流光，展开状态在流式结束后保留', () => {
    const { container, rerender } = render(<ThinkingBlock text="检查范围" active />)
    fireEvent.click(container.querySelector('.thought-head')!)
    rerender(<ThinkingBlock text="检查范围与结果" active={false} />)
    expect(container.querySelector('.brain-circuit-icon')?.getAttribute('data-active')).toBe('false')
    expect(container.querySelector('.thought-body')?.textContent).toBe('检查范围与结果')
    expect(container.querySelector('.brain-circuit-brain')).toBeTruthy()
    expect(container.querySelector('.brain-circuit-wires')).toBeTruthy()
    expect(container.textContent).not.toMatch(/[🧠🤖]/u)
  })
})
