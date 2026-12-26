import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react"
import { BotPane } from "../../src/ui/bot-pane.js"
import { $bots, clearBotSession, $botSession, $botTask, Bot槽, resyncBot, selectBotSession } from "../../src/ui/state/bots.js"
import { $botRooms, botRoomKey, updateBotRoom } from "../../src/ui/state/bot-room.js"
import type { WorkbenchClient } from "../../src/ui/client.js"
import type { SessionSummary, TeamSnapshot } from "../../src/protocol/index.js"
const bot = { id: "b", name: "统计助手", role: "模型检查", instructions: "检查假设", enabled: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }
beforeEach(() => { $bots.set([]); $botRooms.set({}); clearBotSession() })
afterEach(cleanup)
function openLibrary(bots = [bot], list = async () => ({ sessions: [] as SessionSummary[] })) {
  const client = { get: async (op: string) => op === "listBots" ? { bots } : list() } as unknown as WorkbenchClient
  render(<BotPane client={client} ownerSessionId="main" models={[]} conversation={() => undefined} />)
}
it("selecting Custom preserves the hand-edited profile instead of injecting the first template", async () => {
  openLibrary()
  await screen.findByRole("button", { name: "与统计助手交流" })
  fireEvent.click(screen.getByRole("button", { name: "创建 Bot" }))
  const template = screen.getByLabelText("专业角色")
  fireEvent.change(template, { target: { value: "1" } })
  const name = screen.getByLabelText("名称") as HTMLInputElement
  expect(name.value).toBe("统计助手")
  fireEvent.change(name, { target: { value: "我的统计助手" } })
  fireEvent.change(template, { target: { value: "" } })
  expect(name.value).toBe("我的统计助手")
  expect((screen.getByLabelText("专业职责") as HTMLInputElement).value).toBe("统计建模与诊断")
})
it("keeps a single tab stop for Bot views with arrow and Home/End navigation", async () => {
  openLibrary()
  await screen.findByRole("button", { name: "与统计助手交流" })
  const assistants = screen.getByRole("tab", { name: "助手" })
  const team = screen.getByRole("tab", { name: "团队对话" })
  assistants.focus()
  for (const [key, tab] of [["ArrowLeft", team], ["Home", assistants], ["End", team], ["ArrowRight", assistants]] as const) {
    fireEvent.keyDown(document.activeElement!, { key })
    expect(document.activeElement).toBe(tab)
    expect(screen.getByRole("tab", { selected: true })).toBe(tab)
    expect(screen.getAllByRole("tab").filter(button => button.tabIndex === 0)).toEqual([tab])
    expect(screen.getByRole("tabpanel").id).toBe(tab.getAttribute("aria-controls"))
  }
})
it("distinguishes filtered and empty history, hides background actions and restores keyboard focus", async () => {
  const archived = { ...bot, enabled: false, archivedAt: "2026-02-01T00:00:00.000Z" }
  openLibrary([archived])
  await screen.findByText("这个筛法下没有记录。")
  fireEvent.click(screen.getByLabelText("显示已封存 Bot"))
  const history = screen.getByRole("button", { name: "历史" })
  history.focus()
  fireEvent.click(history)
  const close = await screen.findByRole("button", { name: "收起记录" })
  expect(document.activeElement).toBe(close)
  expect(screen.getByText("还没有记录")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "创建 Bot" })).toBeNull()
  fireEvent.keyDown(close, { key: "Escape" })
  expect(document.activeElement).toBe(history)
})
it("a late history response cannot cover a different Bot tab", async () => {
  let resolve!: (result: { sessions: SessionSummary[] }) => void
  openLibrary([bot], () => new Promise(result => { resolve = result }))
  fireEvent.click(await screen.findByRole("button", { name: "历史" }))
  fireEvent.click(screen.getByRole("tab", { name: "团队对话" }))
  await act(async () => resolve({ sessions: [] }))
  expect(screen.queryByRole("button", { name: "收起记录" })).toBeNull()
  expect(screen.getByRole("tab", { name: "团队对话", selected: true })).toBeTruthy()
})
it("selecting the current history entry restores focus without invalidating its pending subscription", async () => {
  const current = { sessionId: "direct", title: "仍在载入的分析" } as SessionSummary
  openLibrary([bot], async () => ({ sessions: [{ ...current }] }))
  await screen.findByRole("button", { name: "与统计助手交流" })
  act(() => selectBotSession(current, bot.id))
  let release!: () => void
  const delayed = new Promise<void>(resolve => { release = resolve })
  const client = {
    expectRevision: vi.fn(),
    get: async (op: string) => {
      if (op !== "subscribeSession") return {}
      await delayed
      return { sessionId: "direct", revision: 7, items: [{ type: "turn", id: "first", who: "agent", text: "已有分析" }] }
    },
  }
  const pending = resyncBot(client as unknown as WorkbenchClient, "direct")
  const origin = screen.getByLabelText("更多操作")
  fireEvent.click(origin)
  fireEvent.click(screen.getByRole("button", { name: "历史" }))
  fireEvent.click(await screen.findByRole("button", { name: "仍在载入的分析", current: true }))
  await act(async () => { release(); await pending })
  expect(client.expectRevision).toHaveBeenCalledWith("direct", 7)
  expect(Bot槽.$items.get()[0]).toMatchObject({ text: "已有分析" })
  expect(document.activeElement).toBe(origin)
})
async function openMemberDiscussion() {
  const team: TeamSnapshot = {
    id: "team", captainSessionId: "main", name: "协作", goal: "数据分析", createdAt: 1, messages: [], taskSeq: 1,
    members: ["甲", "乙"].map(name => ({ name, botId: name, agent: "bot", status: "idle", sessionDir: name, turns: 1, joinedAt: 1 })),
    tasks: [{ id: "t1", subject: "分析", status: "completed", assignee: "甲", dependencies: [], attempt: 1, createdAt: 1, updatedAt: 2 }],
    conversation: ["甲", "乙"].map((from, index) => ({
      id: String(index), role: "bot", from, botId: from, content: "结果", createdAt: 1, kind: "reply",
    })),
  }
  updateBotRoom(botRoomKey("main", undefined, team.id), { page: "discussion" })
  const replies = new Map<string, () => void>()
  const wait = (name: string) => new Promise<void>(resolve => replies.set(name, resolve))
  const client = { get: async (op: string) => {
    if (op === "listBots") return { bots: [] }
    if (op !== "openBotTask") throw Error(op)
    await wait("task")
    return { session: { sessionId: "task" } }
  } } as unknown as WorkbenchClient
  const view = render(<BotPane client={client} ownerSessionId="main" team={team} models={[]} conversation={() => undefined}
    onViewMember={async (botId, isCurrent) => {
      await wait(botId)
      if (isCurrent()) selectBotSession({ sessionId: botId } as SessionSummary, botId)
    }} />)
  const pick = (name: string) => fireEvent.click(screen.getByRole("button", { name: `查看${name}的协作对话` }))
  await screen.findByRole("button", { name: "查看甲的协作对话" })
  return { pick, reply: (name: string) => act(async () => { replies.get(name)!() }), unmount: view.unmount }
}
it("the most recent member choice wins even if the previous request returns first", async () => {
  const { pick, reply } = await openMemberDiscussion()
  pick("甲")
  pick("乙")
  await reply("甲")
  expect($botSession.get()).toBeUndefined()
  await reply("乙")
  expect($botSession.get()?.sessionId).toBe("乙")
})
it("a later task detail request supersedes the pending member conversation on the same page", async () => {
  const { reply } = await openMemberDiscussion()
  fireEvent.click(screen.getByRole("button", { name: "团队总览" }))
  fireEvent.click(screen.getByRole("button", { name: "查看甲的结果" }))
  fireEvent.click(screen.getByRole("button", { name: "查看执行对话" }))
  fireEvent.click(screen.getByRole("button", { name: "打开任务：分析" }))
  await reply("甲")
  expect($botSession.get()).toBeUndefined()
  await reply("task")
  expect($botSession.get()?.sessionId).toBe("task")
  expect($botTask.get()).toEqual({ ownerSessionId: "main", teamId: "team", taskId: "t1" })
})
it("leaving the team discussion or closing the pane retires pending member requests", async () => {
  const { pick, reply, unmount } = await openMemberDiscussion()
  pick("甲")
  fireEvent.click(screen.getByRole("tab", { name: "助手" }))
  fireEvent.click(screen.getByRole("tab", { name: "团队对话" }))
  await reply("甲")
  expect($botSession.get()).toBeUndefined()
  pick("乙")
  unmount()
  await reply("乙")
  expect($botSession.get()).toBeUndefined()
})
it("creates a professional Bot then opens only a backend scoped conversation", async () => {
  const get = vi.fn(async (op, input) => {
    if (op === "listBots") return { bots: $bots.get().length ? [bot] : [] }
    if (op === "createBot") { $bots.set([bot]); return { bot } }
    if (op === "openBotConversation") return { session: { sessionId: "direct", title: "Bot", kind: "native", state: "alive" } }
    throw Error(op)
  })
  render(<BotPane client={{ get } as unknown as WorkbenchClient} ownerSessionId="main" models={[]} conversation={() => undefined} />)
  fireEvent.click(await screen.findByRole("button", { name: "创建 Bot" }))
  fireEvent.change(screen.getByLabelText("名称"), { target: { value: "统计助手" } })
  fireEvent.change(screen.getByLabelText("专业职责"), { target: { value: "模型检查" } })
  fireEvent.change(screen.getByLabelText("工作指令"), { target: { value: "检查假设" } })
  fireEvent.click(screen.getByRole("button", { name: "保存" }))
  fireEvent.click(await screen.findByRole("button", { name: "与统计助手交流" }))
  await waitFor(() => expect($botSession.get()?.sessionId).toBe("direct"))
  expect(get).toHaveBeenCalledWith("openBotConversation", { botId: "b", ownerSessionId: "main" })
})
it("scope switch clears visible old conversation without stopping it", async () => {
  const get = vi.fn(async (_op: string) => ({ bots: [bot] }))
  const p = { client: { get } as unknown as WorkbenchClient, models: [], conversation: () => undefined }
  const view = render(<BotPane {...p} ownerSessionId="a" />)
  await screen.findByRole("button", { name: "与统计助手交流" })
  view.rerender(<BotPane {...p} ownerSessionId="b" />)
  expect($botSession.get()).toBeUndefined()
  expect(get.mock.calls.every(x => x[0] !== "stopSession")).toBe(true)
})

it("archived Bots expose preserved history but cannot open a new direct conversation", async () => {
  const archived = { ...bot, enabled: false, archivedAt: "2026-02-01T00:00:00.000Z" }
  const get = vi.fn(async (op: string) => {
    if (op === "listBots") return { bots: [archived] }
    if (op === "listBotSessions") return { sessions: [{ sessionId: "old", title: "历史分析" }] }
    throw Error(op)
  })
  render(<BotPane client={{ get } as unknown as WorkbenchClient} ownerSessionId="main" models={[]} conversation={() => undefined} />)
  fireEvent.click(screen.getByLabelText("显示已封存 Bot"))
  await screen.findByRole("button", { name: "与统计助手交流" })
  expect((screen.getByRole("button", { name: "与统计助手交流" }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: /^历史$/ }))
  fireEvent.click(await screen.findByRole("button", { name: "历史分析" }))
  expect($botSession.get()?.sessionId).toBe("old")
  expect(get).not.toHaveBeenCalledWith("openBotConversation", expect.anything())
})

it("same owner changing workspace scope immediately drops the selected old Bot view", async()=>{
 const state=await import("../../src/ui/state/bots.js")
 const get=vi.fn(async()=>({bots:[bot]}))
 const p={client:{get} as unknown as WorkbenchClient,ownerSessionId:"same",models:[],conversation:()=>undefined}
 const view=render(<BotPane {...p} ownerScope="workspace-A"/>)
 await screen.findByRole("button",{name:"与统计助手交流"})
 state.selectBotSession({sessionId:"old-workspace-member",kind:"native",state:"alive",agentId:"native"} as never,bot.id)
 view.rerender(<BotPane {...p} ownerScope="workspace-B"/>)
 expect(state.$botSession.get()).toBeUndefined()
})
it('does not label an ordinary Bot conversation as a collaboration return',async()=>{
 const {act}=await import('@testing-library/react'),state=await import('../../src/ui/state/bots.js')
 render(<BotPane client={{get:vi.fn(async()=>({bots:[bot]}))} as unknown as WorkbenchClient} ownerSessionId="main" models={[]} conversation={()=>undefined} returnLabel="返回协作台"/>);
 await screen.findByRole('button',{name:'与统计助手交流'})
 act(()=>state.selectBotSession({sessionId:'ordinary',kind:'native',state:'alive',agentId:'native'} as never,bot.id))
 expect(screen.getByRole('button',{name:'Bot 清单'})).toBeTruthy()
 expect(screen.queryByRole('button',{name:'返回协作台'})).toBeNull()
})
