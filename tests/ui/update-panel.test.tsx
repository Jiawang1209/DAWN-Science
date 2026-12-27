/**
 * 「有新版本」在界面上的两处（规格 U1）。
 *
 * 盯的四件：**那一行看得见**（不是 `opacity: 0` 的裸图标）、
 * **装不了时说得出为什么**、**忽略之后侧栏没了但关于里还在**、
 * **失败的原话在屏幕上**。
 */
import { 下载图标, 勾图标 } from "../../src/ui/icons.js"
import { describe, expect, it, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import { 更新侧栏行, 关于一格, type 更新回执, type 更新动作 } from "../../src/ui/update-panel.js"

const 空动作 = (): 更新动作 => ({
  检查: vi.fn(),
  下载: vi.fn(),
  取消: vi.fn(),
  装: vi.fn(),
  忽略: vi.fn(),
  设自动: vi.fn(),
  开链接: vi.fn(),
})

const 有新版 = (over: Record<string, unknown> = {}): 更新回执 => ({
  自动检查: true,
  状态: {
    阶段: "available",
    当前: "0.0.2",
    版本: "v0.0.3",
    页面: "https://github.com/x/y/releases/tag/v0.0.3",
    查于: 1,
    安装: { 能: true, 资源: { name: "a.zip", size: 10, url: "u" }, 方式: "mac-zip" },
    ...over,
  } as never,
})

describe("侧栏那一行", () => {
  it.each(["available", "downloading", "ready"])("%s 使用符合状态含义的图标", (阶段) => {
    const 预期图标 = 阶段 === "ready" ? 勾图标 : 下载图标
    const { container } = render(<><预期图标 className="expected-icon" /><更新侧栏行
      回执={有新版({ 阶段, 已下: 1, 共: 10, 包路径: "/tmp/update.zip" })} 动作={空动作()} /></>)
    expect(container.querySelector(".update-row svg path")?.getAttribute("d"))
      .toBe(container.querySelector(".expected-icon path")?.getAttribute("d"))
  })
  it("下载入口为紧凑按钮，图形限制为小图标", () => {
    render(<更新侧栏行 回执={有新版()} 动作={空动作()} />)
    const 下载 = screen.getByRole("button", { name: "下载新版本 0.0.3" })
    expect(下载.className).toContain("btn-icon")
    expect(下载.className).toContain("btn-primary")
    expect(下载.querySelector("svg")?.getAttribute("class")).toContain("update-dot")
    expect(下载.parentElement?.className).toBe("update-actions")
  })
  it("左下角下载图标单击即开始下载，不需要先展开卡片", () => {
    const actions = 空动作()
    render(<更新侧栏行 回执={有新版()} 动作={actions} />)
    fireEvent.click(screen.getByRole("button", { name: "下载新版本 0.0.3" }))
    expect(actions.下载).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/你在/)).toBeTruthy()
  })

  it("有新版时在，而且**真的看得见**（带文字、不是 opacity:0）", () => {
    render(<更新侧栏行 回执={有新版()} 动作={空动作()} />)
    const 行 = screen.getByRole("button", { name: /有新版本 0\.0\.3/ })
    // `toBeVisible()` 对 opacity:0 仍然算可见——这个项目栽过，所以直接量
    expect(getComputedStyle(行).opacity).not.toBe("0")
    expect(行.textContent).toContain("0.0.3")
  })
  it("已是最新时**一行都不占**", () => {
    render(
      <更新侧栏行 回执={{ 自动检查: true, 状态: { 阶段: "latest", 当前: "0.0.2", 查于: 1 } }} 动作={空动作()} />,
    )
    expect(screen.queryByRole("button")).toBeNull()
  })
  it("查失败时侧栏不出现——自动那次失败不打扰人（规格 U2）", () => {
    render(
      <更新侧栏行
        回执={{ 自动检查: true, 状态: { 阶段: "failed", 当前: "0.0.2", 原话: "GitHub 回了 403", 失败于: "检查" } }}
        动作={空动作()}
      />,
    )
    expect(screen.queryByRole("button")).toBeNull()
  })
  it("**换包失败时侧栏要看得见**（人刚按过，不能只留一句「点了没反应」）", () => {
    render(
      <更新侧栏行
        回执={{
          自动检查: true,
          状态: { 阶段: "failed", 当前: "0.0.2", 原话: "包里没有 .app", 失败于: "安装" },
        }}
        动作={空动作()}
      />,
    )
    expect(screen.getByText(/安装没成/)).toBeTruthy()
    expect(screen.getByText("包里没有 .app")).toBeTruthy()
  })

  it("说了「不再提醒」之后侧栏没有它了", () => {
    render(<更新侧栏行 回执={有新版({ 阶段: "ignored" })} 动作={空动作()} />)
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("点开：主按钮是「下载并安装」", () => {
    const 动作 = 空动作()
    render(<更新侧栏行 回执={有新版()} 动作={动作} />)
    fireEvent.click(screen.getByRole("button", { name: /有新版本/ }))
    fireEvent.click(screen.getByRole("button", { name: "更新到 0.0.3" }))
    expect(动作.下载).toHaveBeenCalled()
  })

  it("装不了时主按钮换成下载页，**并且原因原样摆在屏幕上**", () => {
    render(
      <更新侧栏行
        回执={有新版({ 安装: { 能: false, 因为: "deb 装的版本要 root 才能换（`sudo dpkg -i`）" } })}
        动作={空动作()}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: /有新版本/ }))
    expect(screen.getByRole("button", { name: "打开发布页" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "更新到 0.0.3" })).toBeNull()
    expect(screen.getByText(/sudo dpkg -i/)).toBeTruthy()
  })

  it("点过「重启并更新」之后按钮当场变样并禁用——**再点一次会换两遍包**", () => {
    const 动作 = 空动作()
    render(<更新侧栏行 回执={有新版({ 阶段: "ready", 包路径: "/tmp/x.zip" })} 动作={动作} />)
    fireEvent.click(screen.getByRole("button", { name: /已就绪/ }))
    const 按钮 = screen.getByRole("button", { name: "重启并更新" })
    fireEvent.click(按钮)
    const 装着 = screen.getByRole("button", { name: "正在装，装完会自己重开…" })
    expect((装着 as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(装着)
    expect(动作.装).toHaveBeenCalledTimes(1)
  })

  it("下好了：按钮是「重启并更新」，**不会自己重启**", () => {
    const 动作 = 空动作()
    render(<更新侧栏行 回执={有新版({ 阶段: "ready", 包路径: "/tmp/x.zip" })} 动作={动作} />)
    fireEvent.click(screen.getByRole("button", { name: /已就绪/ }))
    expect(动作.装).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "重启并更新" }))
    expect(动作.装).toHaveBeenCalled()
  })
})

describe("设置 → 关于", () => {
  it("检查中只播报检查状态并阻止重复检查，回执完成后可再检查", () => {
    const actions = 空动作()
    const { rerender } = render(<关于一格 回执={{ 自动检查: true, 状态: { 阶段: "checking", 当前: "0.0.2" } }} 动作={actions} />)
    const button = screen.getByRole("button", { name: "正在检查…" }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(screen.getByRole("status").textContent).toBe("正在检查…")
    fireEvent.click(button)
    expect(actions.检查).not.toHaveBeenCalled()
    rerender(<关于一格 回执={{ 自动检查: true, 状态: { 阶段: "latest", 当前: "0.0.2", 查于: 1 } }} 动作={actions} />)
    fireEvent.click(screen.getByRole("button", { name: "检查更新" }))
    expect(actions.检查).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("status").textContent).toBe("已是最新")
  })
  it("没有新版时也在，说得出当前版本", () => {
    render(
      <关于一格 回执={{ 自动检查: true, 状态: { 阶段: "latest", 当前: "0.0.2", 查于: 1 } }} 动作={空动作()} />,
    )
    expect(screen.getByText("0.0.2")).toBeTruthy()
    expect(screen.getByText("已是最新")).toBeTruthy()
  })
  it("被忽略的那一版在这里照样看得见（忽略不是抹掉）", () => {
    render(<关于一格 回执={有新版({ 阶段: "ignored" })} 动作={空动作()} />)
    expect(screen.getByText(/0\.0\.3 已发布（你选择了这一版不再提醒）/)).toBeTruthy()
  })
  it.each(["available", "ignored"])("%s 可在关于页直接下载，重新检查时不能下载旧回执", (阶段) => {
    const 动作 = 空动作()
    const 回执 = 有新版({ 阶段 })
    const { rerender } = render(<关于一格 回执={回执} 动作={动作} 查着 />)
    expect(screen.queryByRole("button", { name: /下载新版本/ })).toBeNull()
    rerender(<关于一格 回执={回执} 动作={动作} />)
    fireEvent.click(screen.getByRole("button", { name: "下载新版本 0.0.3" }))
    expect(动作.下载).toHaveBeenCalledTimes(1)
    expect(动作.装).not.toHaveBeenCalled()
    expect(动作.忽略).not.toHaveBeenCalled()
    expect(动作.开链接).not.toHaveBeenCalled()
  })
  it("不能在应用内安装时说明原因并打开该版本的下载页", () => {
    const 动作 = 空动作()
    const 回执 = 有新版({ 阶段: "ignored", 安装: { 能: false, 因为: "缺少当前平台的安装包" } })
    render(<关于一格 回执={回执} 动作={动作} />)
    expect(screen.getByText("缺少当前平台的安装包")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "去发布页下载 0.0.3" }))
    expect(动作.开链接).toHaveBeenCalledWith("https://github.com/x/y/releases/tag/v0.0.3")
    expect(动作.下载).not.toHaveBeenCalled()
  })
  it("关于页展示下载进度，可以中止，只有明确要求才安装", () => {
    const 动作 = 空动作()
    const { rerender } = render(<关于一格 回执={有新版({ 阶段: "downloading", 已下: 5, 共: 10 })} 动作={动作} />)
    expect(screen.getByRole("progressbar").getAttribute("value")).toBe("5")
    expect(screen.getByRole("status").textContent).toContain("50%")
    fireEvent.click(screen.getByRole("button", { name: "中止更新" }))
    expect(动作.取消).toHaveBeenCalledTimes(1)
    rerender(<关于一格 回执={有新版({ 阶段: "ready", 包路径: "/tmp/x.zip" })} 动作={动作} />)
    expect(screen.queryByRole("progressbar")).toBeNull()
    expect(动作.装).not.toHaveBeenCalled()
    const restart = screen.getByRole("button", { name: "重启并更新" })
    fireEvent.click(restart)
    fireEvent.click(restart)
    expect(动作.装).toHaveBeenCalledTimes(1)
  })
  it.each(["下载", "安装"])("关于页区分%s失败与检查失败", (失败于) => {
    render(<关于一格 回执={有新版({ 阶段: "failed", 失败于, 原话: "文件校验异常" })} 动作={空动作()} />)
    expect(screen.getByRole("status").textContent).toBe(`${失败于}失败：文件校验异常`)
  })
  it("**手动那次失败的原话在屏幕上**（规格 7.5）", () => {
    render(
      <关于一格
        回执={{ 自动检查: true, 状态: { 阶段: "failed", 当前: "0.0.2", 原话: "GitHub 没应：超时 10 秒", 失败于: "检查" } }}
        动作={空动作()}
      />,
    )
    expect(screen.getByText(/超时 10 秒/)).toBeTruthy()
  })
  it("关掉自动检查那一格", () => {
    const 动作 = 空动作()
    render(
      <关于一格 回执={{ 自动检查: true, 状态: { 阶段: "idle", 当前: "0.0.2" } }} 动作={动作} />,
    )
    fireEvent.click(screen.getByRole("checkbox"))
    expect(动作.设自动).toHaveBeenCalledWith(false)
  })
})
