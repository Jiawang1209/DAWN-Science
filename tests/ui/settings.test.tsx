/**
 * 模型服务设置（2026-08-10 重做后）。
 *
 * 形态变了：**一条一行摘要 + 点开编辑**，外加一个「添加」入口。
 * 所以这里的用例大多要先点开那一行——**那正是要验的东西之一**：
 * 入口得看得见、点得着。
 */
import { describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { SettingsPanel } from "../../src/ui/Settings.js"
import { $lang } from "../../src/ui/i18n/index.js"
import { $notes, dismissNote } from "../../src/ui/state/connection.js"

const noop = () => {}

/** 一份最少的必填 props；每个用例只覆盖它关心的那几个 */
function 面板(over: Partial<Parameters<typeof SettingsPanel>[0]> = {}) {
  return (
    <SettingsPanel
      providers={["deepseek"]}
      known={["deepseek"]}
      modelsOf={() => ["deepseek-flash", "deepseek-v4-pro"]}
      connections={{}}
      onSaveConnection={noop}
      credentials={{ configured: ["deepseek"], encrypted: true }}
      onSet={noop}
      onDelete={noop}
      {...over}
    />
  )
}

/** 点开那一行的编辑器。**先点，再断言**——收起时它根本不在 DOM 里 */
function 点开(名: string | RegExp = /deepseek/) {
  fireEvent.click(screen.getByRole("button", { name: 名 }))
}

function 填写本地服务() {
  点开(/添加模型服务/)
  fireEvent.click(screen.getByRole("radio", { name: "自定义端点" }))
  fireEvent.change(screen.getByLabelText("新服务的名字"), { target: { value: "local-model" } })
  fireEvent.change(screen.getByLabelText("新服务的端点地址"), { target: { value: "http://localhost:8000/v1" } })
  fireEvent.change(screen.getByLabelText("新服务的模型清单"), { target: { value: "demo" } })
  fireEvent.change(screen.getByLabelText("新服务的 API key"), { target: { value: "local" } })
}

describe("模型服务 · 一行摘要", () => {
  it("**三件事各自都是能出错的那一件**：地址、几个模型、key 填没填", () => {
    render(面板())
    expect(screen.getByText(/pi 自带地址 · 2 个模型 · 已填 key/)).toBeDefined()
  })

  it("**地址没填要显眼** —— 那 8 个不自带地址的 provider，填了 key 也连不上", () => {
    render(面板({ providers: ["azure-openai-responses"], known: ["azure-openai-responses"], credentials: { configured: [], encrypted: true }, needsBaseUrl: ["azure-openai-responses"] }))
    expect(screen.getByText(/⚠ 还没填地址/)).toBeDefined()
  })

  it("**「0 个模型」要显眼** —— 它意味着这个服务在对话里选不到任何东西", () => {
    render(面板({ modelsOf: () => [] }))
    expect(screen.getByText(/⚠ 没有模型/)).toBeDefined()
  })

  it("填过的地址就摆在摘要上，不用点开才知道打到哪", () => {
    render(面板({ connections: { deepseek: { baseUrl: "https://我的.example.com/v1" } } }))
    expect(screen.getByText(/我的\.example\.com\/v1/)).toBeDefined()
  })
})

describe("模型服务 · Anthropic 协议的地址别带 /v1（2026-09-21，pi 0.86）", () => {
  /** kimi-coding：pi 目录里整家都走 Anthropic 协议，也正是最常被改地址的那家 */
  const kimi = (baseUrl: string, api?: string) =>
    面板({
      providers: ["kimi-coding"],
      known: ["kimi-coding"],
      anthropicProtocol: ["kimi-coding"],
      credentials: { configured: ["kimi-coding"], encrypted: true },
      connections: { "kimi-coding": { baseUrl, ...(api ? { api } : {}) } },
    })

  it("**收起时就在**，并给出改成什么——升级前存的 `…/v1` 不会自己跳出来，人只会看见一个 404", () => {
    render(kimi("https://api.moonshot.cn/anthropic/v1"))
    expect(screen.getByText(/地址末尾不要带 \/v1.*改成 https:\/\/api\.moonshot\.cn\/anthropic$/)).toBeDefined()
  })

  it("结尾斜杠也算：`…/v1/` 同样 404", () => {
    render(kimi("https://x.example.com/v1/"))
    expect(screen.getByText(/改成 https:\/\/x\.example\.com$/)).toBeDefined()
  })

  it("不带 /v1 的不说——路径中间有 v1 的也不说", () => {
    render(kimi("https://gw.example.com/v1/anthropic"))
    expect(screen.queryByText(/不要带 \/v1/)).toBeNull()
  })

  it("**不在名单上的不说**：OpenAI 协议的地址本来就带 /v1", () => {
    render(面板({ connections: { deepseek: { baseUrl: "https://api.deepseek.com/v1" } } }))
    expect(screen.queryByText(/不要带 \/v1/)).toBeNull()
  })

  it("**协议以填了的为准**：名单上的那家改走 openai-completions 就不说，名单外的写了 anthropic-messages 就说", () => {
    const { unmount } = render(kimi("https://x.example.com/v1", "openai-completions"))
    expect(screen.queryByText(/不要带 \/v1/)).toBeNull()
    unmount()
    render(面板({ connections: { deepseek: { baseUrl: "https://x.example.com/v1", api: "anthropic-messages" } } }))
    expect(screen.getByText(/不要带 \/v1/)).toBeDefined()
  })

  it("点开之后**只说一遍**，并跟着输入框走——改掉 /v1 的那一下就消失，不用先保存", () => {
    render(kimi("https://x.example.com/v1"))
    点开(/kimi-coding/)
    expect(screen.getAllByText(/不要带 \/v1/)).toHaveLength(1)
    fireEvent.change(screen.getByLabelText("kimi-coding 的端点地址"), { target: { value: "https://x.example.com" } })
    expect(screen.queryByText(/不要带 \/v1/)).toBeNull()
  })

  it("**只提醒，不替人改**：照原样保存", () => {
    const onSaveConnection = vi.fn()
    render(面板({ ...kimi("https://x.example.com/v1").props, onSaveConnection }))
    点开(/kimi-coding/)
    fireEvent.click(screen.getByRole("button", { name: "保存" }))
    expect(onSaveConnection).toHaveBeenCalledWith("kimi-coding", { baseUrl: "https://x.example.com/v1" })
  })

  it("自定义端点：协议框写 anthropic-messages 时同样提醒", () => {
    render(面板())
    fireEvent.click(screen.getByRole("button", { name: /添加模型服务/ }))
    fireEvent.click(screen.getByRole("radio", { name: "自定义端点" }))
    fireEvent.change(screen.getByLabelText("新服务的端点地址"), { target: { value: "https://gw.example.com/v1" } })
    expect(screen.queryByText(/不要带 \/v1/)).toBeNull()
    fireEvent.change(screen.getByLabelText("新服务的协议"), { target: { value: "anthropic-messages" } })
    expect(screen.getByText(/改成 https:\/\/gw\.example\.com$/)).toBeDefined()
  })
})

describe("模型服务 · 绝不回显已存的凭证", () => {
  it("点开之后 key 输入框里没有原值", () => {
    const { container } = render(面板())
    点开()
    const input = screen.getByLabelText(/deepseek 的 API key/) as HTMLInputElement
    expect(input.value).toBe("")
    expect(input.type).toBe("password")
    // 界面根本拿不到凭证，所以整个 DOM 里也不该出现任何像 key 的东西
    expect(container.textContent).not.toMatch(/sk-/)
  })
})

describe("模型服务 · 加密状态如实告知", () => {
  it("有安全存储时说明由系统加密", () => {
    render(面板())
    expect(screen.getByText(/安全存储/)).toBeDefined()
  })

  it("没有安全存储时明说是明文 —— 不能让人以为加了密", () => {
    render(面板({ credentials: { configured: [], encrypted: false } }))
    expect(screen.getByText(/明文/)).toBeDefined()
  })
})

describe("模型服务 · 编辑器", () => {
  it("**四样都能改**，包括 pi 自带地址的那些的地址", () => {
    render(面板())
    点开()
    expect(screen.getByLabelText(/deepseek 的 API key/)).toBeDefined()
    expect(screen.getByLabelText(/deepseek 的端点地址/)).toBeDefined()
    expect(screen.getByLabelText(/deepseek 的协议/)).toBeDefined()
    expect(screen.getByLabelText(/deepseek 的模型清单/)).toBeDefined()
  })

  it("**一次保存两处都落地** —— 「存在哪」是我们的实现细节", async () => {
    const onSet = vi.fn()
    const onSaveConnection = vi.fn()
    render(面板({ onSet, onSaveConnection }))
    点开()
    fireEvent.change(screen.getByLabelText(/deepseek 的 API key/), { target: { value: "sk-new" } })
    fireEvent.change(screen.getByLabelText(/deepseek 的端点地址/), {
      target: { value: "https://按量.example.com" },
    })
    // key 在连接落地之后才存（F1），所以要等一拍
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "保存" }))
    })

    expect(onSet).toHaveBeenCalledWith("deepseek", "sk-new")
    expect(onSaveConnection).toHaveBeenCalledWith("deepseek", {
      baseUrl: "https://按量.example.com",
    })
  })

  it("**空白的 key 不触发保存** —— 只改地址时不该顺手写一个空密钥", () => {
    const onSet = vi.fn()
    const onSaveConnection = vi.fn()
    render(面板({ onSet, onSaveConnection }))
    点开()
    fireEvent.change(screen.getByLabelText(/deepseek 的 API key/), { target: { value: "   " } })
    fireEvent.click(screen.getByRole("button", { name: "保存" }))
    expect(onSet).not.toHaveBeenCalled()
    expect(onSaveConnection).toHaveBeenCalled()
  })

  it("模型清单按逗号拆开，**空的不给字段**（空串与「没写」是两回事）", () => {
    const onSaveConnection = vi.fn()
    render(面板({ onSaveConnection }))
    点开()
    fireEvent.change(screen.getByLabelText(/deepseek 的模型清单/), {
      target: { value: "a, b ,, c" },
    })
    fireEvent.click(screen.getByRole("button", { name: "保存" }))
    expect(onSaveConnection).toHaveBeenCalledWith("deepseek", { models: ["a", "b", "c"] })
  })

  it("没填过 key 时没有「删掉 key」 —— 删一个不存在的东西没有意义", () => {
    render(面板({ credentials: { configured: [], encrypted: true } }))
    点开()
    expect(screen.queryByRole("button", { name: "删掉 key" })).toBeNull()
  })

  it("填过就能删", () => {
    const onDelete = vi.fn()
    render(面板({ onDelete }))
    点开()
    fireEvent.click(screen.getByRole("button", { name: "删掉 key" }))
    expect(onDelete).toHaveBeenCalledWith("deepseek")
  })

  it("**移除整个服务：两处一起清** —— 钥匙串里的 key，和配置里的那一段", async () => {
    const onDelete = vi.fn()
    const onSaveConnection = vi.fn()
    render(面板({ onDelete, onSaveConnection, connections: { deepseek: { baseUrl: "https://x" } } }))
    点开()
    await act(async () => 点开("移除这个服务"))
    expect(onDelete).toHaveBeenCalledWith("deepseek")
    expect(onSaveConnection).toHaveBeenCalledWith("deepseek", {})
  })

  it("密钥删除失败时保留连接并允许重试", async () => {
    const onDelete = vi.fn().mockRejectedValueOnce(new Error("暂时不能移除")).mockResolvedValue(undefined)
    const onSaveConnection = vi.fn()
    render(面板({ onDelete, onSaveConnection, connections: { deepseek: { baseUrl: "https://x" } } }))
    点开()
    await act(async () => 点开("移除这个服务"))
    expect(screen.getByRole("alert").textContent).toContain("暂时不能移除")
    expect(onSaveConnection).not.toHaveBeenCalled()
    await act(async () => 点开("移除这个服务"))
    expect(onSaveConnection).toHaveBeenCalledExactlyOnceWith("deepseek", {})
  })

  it("**解不开的 key 有自己的一行、能移除**（审查 2026-08-29）——不然那句「需要重新填写」指着空处，旧密文也永远删不掉", () => {
    const onDelete = vi.fn()
    render(面板({ providers: [], known: ["kimi"], onDelete, credentials: { configured: [], broken: ["kimi"], encrypted: true } }))
    expect(screen.getByText(/解不开了，需要重新填写：kimi/)).toBeDefined()
    点开(/kimi/)
    fireEvent.click(screen.getByRole("button", { name: "移除这个服务" }))
    expect(onDelete).toHaveBeenCalledWith("kimi")
  })
})

describe("模型服务 · 添加", () => {
  it("**一个都没配时要说清下一步在哪** —— 默认配置不再摆 deepseek，第一次打开就是空的", () => {
    render(面板({ providers: [], known: ["a", "b", "c"], credentials: { configured: [], encrypted: true } }))
    expect(screen.getByText(/还没有配置任何模型服务/)).toBeDefined()
    expect(screen.getByRole("button", { name: /添加模型服务/ })).toBeDefined()
  })

  it("**二选一**：从 pi 认识的里面挑 / 自定义端点", () => {
    render(面板({ known: ["deepseek", "anthropic", "groq"] }))
    fireEvent.click(screen.getByRole("button", { name: /添加模型服务/ }))
    // 已配过的 deepseek 不在可挑的里面——它在上面那条摘要里
    expect(screen.getByRole("radio", { name: /从 pi 认识的里面挑（2）/ })).toBeDefined()
    expect(screen.getByRole("radio", { name: "自定义端点" })).toBeDefined()
  })

  it("从列表挑：**只问 key**，且不给一个存不下的「添加」", () => {
    const onSet = vi.fn()
    render(面板({ known: ["deepseek", "anthropic"], onSet }))
    fireEvent.click(screen.getByRole("button", { name: /添加模型服务/ }))
    fireEvent.click(screen.getByRole("button", { name: "加进来" }))
    // 空 key 点下去什么都不会存，所以当场拦下并说明
    expect(screen.getByText(/要填 key/)).toBeDefined()
    expect(onSet).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/新服务的 API key/), { target: { value: "sk-x" } })
    fireEvent.click(screen.getByRole("button", { name: "加进来" }))
    expect(onSet).toHaveBeenCalledWith("anthropic", "sk-x")
  })

  it("筛选能把要找的那个捞出来", () => {
    render(面板({ known: ["deepseek", "anthropic", "groq"] }))
    fireEvent.click(screen.getByRole("button", { name: /添加模型服务/ }))
    fireEvent.change(screen.getByLabelText("筛选 provider"), { target: { value: "gro" } })
    const 选 = screen.getByLabelText("pi 认识的 provider") as HTMLSelectElement
    expect([...选.options].map((o) => o.value)).toEqual(["groq"])
  })

  it("**自定义端点：模型清单必须写** —— pi 猜不出你的端点上跑着什么", () => {
    const onSaveConnection = vi.fn()
    render(面板({ onSaveConnection }))
    fireEvent.click(screen.getByRole("button", { name: /添加模型服务/ }))
    fireEvent.click(screen.getByRole("radio", { name: "自定义端点" }))

    fireEvent.change(screen.getByLabelText("新服务的名字"), { target: { value: "my-vllm" } })
    fireEvent.change(screen.getByLabelText("新服务的端点地址"), {
      target: { value: "http://localhost:8000/v1" },
    })
    fireEvent.click(screen.getByRole("button", { name: "加进来" }))
    expect(screen.getByText(/至少一个模型 id/)).toBeDefined()
    expect(onSaveConnection).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText("新服务的模型清单"), { target: { value: "local-7b" } })
    // key 同样是必填的（见下一条用例）——这里只是把它填上，好走到保存那一步
    fireEvent.change(screen.getByLabelText("新服务的 API key"), { target: { value: "local" } })
    fireEvent.click(screen.getByRole("button", { name: "加进来" }))
    expect(onSaveConnection).toHaveBeenCalledWith("my-vllm", {
      baseUrl: "http://localhost:8000/v1",
      api: "openai-completions",
      models: ["local-7b"],
    })
  })

  it("**自定义端点：先落连接，落完再存 key**（B9，2026-09-01）——存 key 会当场去端点验一句，端点还没写下就验到空处", async () => {
    let 连接落地!: () => void
    const onSaveConnection = vi.fn(() => new Promise<void>((r) => (连接落地 = r)))
    const onSet = vi.fn()
    render(面板({ onSaveConnection, onSet }))
    fireEvent.click(screen.getByRole("button", { name: /添加模型服务/ }))
    fireEvent.click(screen.getByRole("radio", { name: "自定义端点" }))
    fireEvent.change(screen.getByLabelText("新服务的名字"), { target: { value: "my-vllm" } })
    fireEvent.change(screen.getByLabelText("新服务的端点地址"), { target: { value: "http://localhost:8000/v1" } })
    fireEvent.change(screen.getByLabelText("新服务的模型清单"), { target: { value: "local-7b" } })
    fireEvent.change(screen.getByLabelText("新服务的 API key"), { target: { value: "local" } })
    fireEvent.click(screen.getByRole("button", { name: "加进来" }))
    expect(onSaveConnection).toHaveBeenCalledTimes(1)
    expect(onSet).not.toHaveBeenCalled()
    await act(async () => 连接落地())
    expect(onSet).toHaveBeenCalledWith("my-vllm", "local")
  })

  it("连接保存失败时保留弹窗和填写内容，重试成功后才写入 key", async () => {
    const onSaveConnection = vi.fn().mockRejectedValueOnce(new Error("磁盘已满")).mockResolvedValue(undefined)
    const onSet = vi.fn()
    render(面板({ onSaveConnection, onSet }))
    填写本地服务()
    await act(async () => 点开("加进来"))
    expect(onSet).not.toHaveBeenCalled()
    expect(screen.getByRole("alert").textContent).toContain("磁盘已满")
    expect((screen.getByLabelText("新服务的 API key") as HTMLInputElement).value).toBe("local")
    await act(async () => 点开("加进来"))
    expect(onSet).toHaveBeenCalledExactlyOnceWith("local-model", "local")
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("连接已保存但密钥写入失败时，可以在同一弹窗重试且不触发重名提示", async () => {
    const onSet = vi.fn().mockRejectedValueOnce(new Error("暂时无法保存密钥")).mockResolvedValue(undefined)
    const { rerender } = render(面板({ onSet }))
    填写本地服务()
    await act(async () => 点开("加进来"))
    expect(screen.getByRole("alert").textContent).toContain("暂时无法保存密钥")
    rerender(面板({ onSet, connections: { "local-model": { baseUrl: "http://localhost:8000/v1" } } }))
    await act(async () => 点开("加进来"))
    expect(onSet).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("提交后先关闭弹窗，稍后写入失败也会收到提示", async () => {
    let reject!: (error: Error) => void
    const pending = new Promise<void>((_, fail) => { reject = fail })
    const onSet = vi.fn()
    render(面板({ onSaveConnection: () => pending, onSet }))
    填写本地服务()
    点开("加进来")
    点开("收起添加模型服务")
    expect(screen.queryByRole("dialog")).toBeNull()
    const message = "后台保存连接失败"
    try {
      await act(async () => reject(new Error(message)))
      expect($notes.get()).toContain(message)
      expect(onSet).not.toHaveBeenCalled()
    } finally {
      dismissNote(message)
    }
  })

  it("更新服务失败时不会写 key，也不会丢失新的 key", async () => {
    const onSet = vi.fn()
    render(面板({ onSaveConnection: async () => { throw new Error("写入失败") }, onSet }))
    点开()
    const input = screen.getByLabelText("deepseek 的 API key") as HTMLInputElement
    fireEvent.change(input, { target: { value: "local" } })
    await act(async () => 点开("保存"))
    expect(screen.getByRole("alert").textContent).toContain("写入失败")
    expect(input.value).toBe("local")
    expect(onSet).not.toHaveBeenCalled()
  })

  it("**点开那一行改：也是先落连接，落完再存 key**（2026-09-01 终审 F1）——kimi 换成按量线那次，地址和 key 一起填，先存 key 就验到 pi 自带的订阅线上，好 key 被说成「验证失败」", async () => {
    let 连接落地!: () => void
    const onSaveConnection = vi.fn(() => new Promise<void>((r) => (连接落地 = r)))
    const onSet = vi.fn()
    render(面板({ onSaveConnection, onSet }))
    点开()
    fireEvent.change(screen.getByLabelText("deepseek 的端点地址"), { target: { value: "https://api.moonshot.cn/v1" } })
    fireEvent.change(screen.getByLabelText("deepseek 的 API key"), { target: { value: "sk-good" } })
    fireEvent.click(screen.getByRole("button", { name: /^保存/ }))
    expect(onSaveConnection).toHaveBeenCalledWith("deepseek", { baseUrl: "https://api.moonshot.cn/v1" })
    expect(onSet).not.toHaveBeenCalled()
    await act(async () => 连接落地())
    expect(onSet).toHaveBeenCalledWith("deepseek", "sk-good")
  })

  it("**存 key 那几秒有反馈**（2026-09-01 终审 F3）：按钮灰着、写着「正在保存并验证 key…」，key 框等存完才清空；完了按钮回来", async () => {
    let 存完!: () => void
    const onSet = vi.fn(() => new Promise<void>((r) => (存完 = r)))
    render(面板({ onSet }))
    点开()
    const 框 = screen.getByLabelText("deepseek 的 API key") as HTMLInputElement
    fireEvent.change(框, { target: { value: "sk-new" } })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^保存/ }))
    })
    const 按钮 = screen.getByRole("button", { name: "正在保存并验证 key…" }) as HTMLButtonElement
    expect(按钮.disabled).toBe(true)
    // 还没存完，框里的字不能先没了——没了就等于「已经好了」
    expect(框.value).toBe("sk-new")
    await act(async () => 存完())
    expect((screen.getByRole("button", { name: "保存" }) as HTMLButtonElement).disabled).toBe(false)
    expect(框.value).toBe("")
  })

  it("**key 是必填的，哪怕你的端点不要** —— 这条是在真实产物上验出来的", () => {
    const onSaveConnection = vi.fn()
    render(面板({ onSaveConnection }))
    fireEvent.click(screen.getByRole("button", { name: /添加模型服务/ }))
    fireEvent.click(screen.getByRole("radio", { name: "自定义端点" }))
    fireEvent.change(screen.getByLabelText("新服务的名字"), { target: { value: "ollama" } })
    fireEvent.change(screen.getByLabelText("新服务的端点地址"), {
      target: { value: "http://127.0.0.1:11434/v1" },
    })
    fireEvent.change(screen.getByLabelText("新服务的模型清单"), { target: { value: "qwen3" } })
    fireEvent.click(screen.getByRole("button", { name: "加进来" }))

    /**
     * 2026-08-10：这里原本断言「key 可以留空」，界面上也是那么写的。
     * **在真实产物上跑一遍才发现那句话是错的**——pi 直接拒绝调用，
     * 报 `No API key found for ollama`。与其让人配完发现用不了，
     * 不如当场说清这条约束，并告诉他随便填一个值就行。
     */
    // 说明文字里也写着同一句话，所以断言限定在报错那一条上
    expect(document.querySelector(".svc-add .caveat")?.textContent).toMatch(
      /可填任意值/,
    )
    expect(onSaveConnection).not.toHaveBeenCalled()
  })

  it("名字不合法时当场说清规则，而不是写进 yaml 之后炸", () => {
    render(面板())
    fireEvent.click(screen.getByRole("button", { name: /添加模型服务/ }))
    fireEvent.click(screen.getByRole("radio", { name: "自定义端点" }))
    fireEvent.change(screen.getByLabelText("新服务的名字"), { target: { value: "我的 端点" } })
    fireEvent.click(screen.getByRole("button", { name: "加进来" }))
    expect(screen.getByText(/只能用小写字母、数字和连字符/)).toBeDefined()
  })

  it("英文界面的模型服务空状态、标题和添加方式都显示英文", () => {
    $lang.set("en")
    try {
      render(面板({ providers: [], credentials: { configured: [], encrypted: true } }))
      expect(screen.getByText(/No model providers configured/)).toBeDefined()
      点开(/Add a model provider/)
      expect(screen.getByRole("heading", { name: /Add a model provider/ })).toBeDefined()
      expect(screen.getByRole("radio", { name: /Choose a built-in provider/ })).toBeDefined()
    } finally {
      $lang.set("zh")
    }
  })

  it("那一行的理由带 i18n 时按当前语言显示（B15）——英文设置屏上不再是一句中文", () => {
    $lang.set("en")
    try {
      render(
        面板({
          modelsOf: () => [],
          unusable: [{ providerId: "deepseek", reason: "模型目录读不出来：boom", i18n: { msgid: "模型目录读不出来：{0}", args: ["boom"] } }],
        }),
      )
      expect(screen.getByText(/The model catalogue could not be read: boom/)).toBeDefined()
      expect(screen.queryByText(/模型目录读不出来/)).toBeNull()
    } finally {
      $lang.set("zh")
    }
  })

  it("**填了 key 却建不出 agent 的那一行，收起时就写着为什么**（B8）——「⚠ 没有模型」只说了现象，原因在后端手里", () => {
    render(面板({ modelsOf: () => [], unusable: [{ providerId: "deepseek", reason: "模型目录里没有 deepseek 的模型" }] }))
    expect(screen.getByText(/模型目录里没有 deepseek 的模型/)).toBeDefined()
  })

  it("key 没能验证（soft，B9）的那一行也写着那句话——不拦人，但得让人知道还没验过", () => {
    render(
      面板({
        unusable: [
          {
            providerId: "deepseek",
            reason: "没能验证 deepseek 的 key（Connection error.）——可能是网络；发一句试试就知道",
            soft: true,
            i18n: { msgid: "没能验证 {0} 的 key（{1}）——可能是网络；发一句试试就知道", args: ["deepseek", "Connection error."] },
          },
        ],
      }),
    )
    const 话 = screen.getByText(/没能验证 deepseek 的 key（Connection error.）/)
    // 「没能判定」不是错误（2026-09-01 终审 F7）：中性的 `.hint`，不带 ⚠、不上红
    expect(话.className).toBe("hint")
    expect(话.textContent).not.toContain("⚠")
    expect(document.querySelector(".svc .caveat")).toBeNull()
  })

  it("key 验证失败（hard，B9）的那一行写着对方的原话", () => {
    render(面板({ unusable: [{ providerId: "deepseek", reason: "deepseek 的 key 验证失败：invalid api key", i18n: { msgid: "{0} 的 key 验证失败：{1}", args: ["deepseek", "invalid api key"] } }] }))
    const 话 = screen.getByText(/deepseek 的 key 验证失败：invalid api key/)
    expect(话.className).toBe("caveat")
  })
})
