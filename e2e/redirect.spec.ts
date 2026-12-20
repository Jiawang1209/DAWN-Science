import { showProcessTools } from "./response-actions.js"
/**
 * 调整方向（2026-09-25，学自 Codex；spec `2026-09-25-调整方向-design.md` §5）。**跑真实构建产物。**
 *
 * 假模型走 mock 的「慢慢跑」分支（`dev:mock` 里人按的也是它）：带这三个字的一句 → 先说「我先跑一段慢的。」
 * 再调一条 `sleep 20` 的 bash。**20 秒远长于「已中断」「新一轮开始」那几个断言窗口（10 秒）**——「那一步已中断」
 * 在 10 秒内出现，就只可能是被停下的，不是自己跑完的（`waiting.spec.ts` 里变异测试逼出来的那条纪律）。
 * 坞里那几步的等待是 30 秒（另开一段 + 假模型一轮），**它们不许吃主区那 20 秒**：凡是要主区还在跑的断言，
 * 都在坞里的等待之前做完、做完就停（Task 7 审查 m-a），不留一笔看不见的时间预算。
 *
 * ## 两处长得一样
 *
 * 主区与坞里是同一个 `ConversationView`：每一处都先圈定范围——主区 `main.main`、坞里 `aside.right-dock`。
 *
 * ## 不把 `sleep 20` 留在身后
 *
 * 用例结束时还有「慢慢跑」在跑的（调整方向的那句自己也带「慢慢跑」、到坞里问时主区那一步），**收尾时按「停止」并等它停稳**：
 * 不停的话那条 bash 会一直跑满 20 秒，关应用时还挂着一个子进程（Task 6 审查点过）。
 */
import type { Locator, Page } from "@playwright/test"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { test, expect, CANNED_REPLY, 开一段临时会话, 在项目里开会话, 等进了对话, 进坞, 进设置 } from "./fixtures.js"

const 主区 = (page: Page) => page.locator("main.main")
const 坞 = (page: Page) => page.locator("aside.right-dock")
const 框 = (区: Locator) => 区.getByPlaceholder(/输入问题/)
const 待发条 = (区: Locator) => 区.locator(".queued-strip")
const 一条 = (区: Locator, 话: string) => 待发条(区).locator(".queued-one").filter({ hasText: 话 })

async function 说(区: Locator, 话: string, 键 = "Enter") {
  await 框(区).fill(话)
  await 框(区).press(键)
}

/** 说「慢慢跑一下」，等假模型开口、那条 sleep 20 真在跑 */
async function 忙起来(区: Locator) {
  await 说(区, "慢慢跑一下")
  await expect(区.locator(".turns")).toContainText("我先跑一段慢的。", { timeout: 30_000 })
  await showProcessTools(区, false)
  await expect(区.locator(".tool").first()).toHaveAttribute("data-status", "running", { timeout: 30_000 })
}

/** 收尾：按这一处的「停止」，等那一步标已中断、这一处回到能发送（框里可能有退回来的字，所以等的是「停止」不见了） */
async function 停下(区: Locator) {
  await 区.getByRole("button", { name: "停止", exact: true }).click()
  await expect(区.getByRole("button", { name: "停止", exact: true })).toHaveCount(0, { timeout: 10_000 })
  await expect(区.locator(".tool[data-status='running']")).toHaveCount(0)
}

test.describe("运行中提交 /goal", () => {
  const goal = "/goal 演示持续目标"
  test.use({ dawnOptions: { toolCall: { when: "先等一会", toolName: "bash", args: { command: "sleep 4" }, say: "开始等待。" } } })

  test("回车先排队，当前轮自然结束才启动持续目标", async ({ dawn }, info) => {
    await 开一段临时会话(dawn.page)
    const main = 主区(dawn.page)
    await 说(main, "先等一会")
    await expect(main.locator(".turns")).toContainText("开始等待。")
    await 说(main, goal)
    const queued = 一条(main, goal)
    await expect(queued).toContainText("排队中", { timeout: 3000 })
    await expect(main.locator(".goal-strip")).toHaveCount(0)
    await expect(main.locator(".progress-strip li")).toHaveCount(0)
    await expect(main.locator(".turn.user")).toHaveCount(1)
    await main.locator(".conversation").screenshot({ path: info.outputPath("queued-goal.png"), scale: "css" })
    await expect(main.locator(".goal-strip")).toContainText("请补充样方数据文件")
    await expect(main.locator(".goal-text")).toHaveText("演示持续目标")
    await expect(main.locator(".progress-strip li")).toHaveCount(6)
    await expect(main.locator(".progress-strip li").first()).toHaveText("核对字段和单位")
    await expect(待发条(main)).toHaveCount(0)
    await expect(main.locator(".turn.user")).toHaveCount(2)
    await expect(main.locator(".turn.user").last()).toContainText(goal)
    await expect(main.getByRole("button", { name: /执行过程.*已停止/ })).toHaveCount(0)
  })

  test("用普通消息调整方向后，原先排队的目标仍能跨轮继续到完成", async ({ dawn }) => {
    await 开一段临时会话(dawn.page)
    const main = 主区(dawn.page)
    await 忙起来(main)
    const long = "/goal 演示十轮目标"
    await 说(main, long)
    await expect(一条(main, long)).toBeVisible()
    await 说(main, "先给出简短说明", "ControlOrMeta+Enter")
    await expect(main.locator(".progress-heading")).toContainText("10 已完成", { timeout: 30000 })
    // 长会话只渲染最近的转录，轮次导航保留了从第一轮起的完整顺序。
    await expect(main.getByRole("button", { name: "第 2 轮：先给出简短说明", exact: true })).toHaveCount(1)
    await expect(main.getByRole("button", { name: "第 3 轮：" + long, exact: true })).toHaveCount(1)
    await expect(main.getByRole("button", { name: /^第 \d+ 轮：自动继续目标/ })).toHaveCount(9)
    await expect(main.locator(".goal-strip")).toHaveCount(0)
    await expect(待发条(main)).toHaveCount(0)
  })

  test("调整方向让十轮目标先完成，再送原先排着的普通消息", async ({ dawn }) => {
    await 开一段临时会话(dawn.page)
    const main = 主区(dawn.page)
    await 忙起来(main)
    const long = "/goal 演示十轮目标"
    await 说(main, "最后给出摘要")
    await expect(一条(main, "最后给出摘要")).toBeVisible()
    await 说(main, long, "ControlOrMeta+Enter")
    await expect(main.getByRole("button", { name: "第 12 轮：最后给出摘要", exact: true })).toHaveCount(1, { timeout: 30000 })
    await expect(main.getByRole("button", { name: "第 2 轮：" + long, exact: true })).toHaveCount(1)
    await expect(main.getByRole("button", { name: /^第 \d+ 轮：自动继续目标/ })).toHaveCount(9)
    await expect(main.locator(".goal-strip")).toHaveCount(0)
    await expect(待发条(main)).toHaveCount(0)
  })

  test("取回和停止都保留 /goal 原文，取消后不会创建目标", async ({ dawn }) => {
    await 开一段临时会话(dawn.page)
    const main = 主区(dawn.page)
    await 忙起来(main)
    await 说(main, goal)
    await 一条(main, goal).getByRole("button", { name: "取回" }).click()
    await expect(框(main)).toHaveValue(goal)
    await expect(待发条(main)).toHaveCount(0)
    await 框(main).press("Enter")
    await expect(一条(main, goal)).toBeVisible()
    await 停下(main)
    await expect(框(main)).toHaveValue(goal)
    await expect(待发条(main)).toHaveCount(0)
    await expect(main.locator(".turn.user")).toHaveCount(1)
    await expect(main.locator(".goal-strip")).toHaveCount(0)
  })

  for (const fromQueue of [true, false]) {
    test((fromQueue ? "待发条调整方向" : "Cmd/Ctrl+回车") + "中断当前步骤后启动真正的持续目标", async ({ dawn }) => {
      await 开一段临时会话(dawn.page)
      const main = 主区(dawn.page)
      await 忙起来(main)
      await 说(main, goal, fromQueue ? "Enter" : "ControlOrMeta+Enter")
      if (fromQueue) await 一条(main, goal).getByRole("button", { name: "调整方向" }).click({ timeout: 3000 })
      // 目标也会调用工具。展开已停止的第一轮，核对原来的 bash 回执。
      const stopped = main.getByRole("button", { name: /执行过程.*已停止/ })
      await expect(stopped).toBeVisible({ timeout: 10000 })
      if (await stopped.getAttribute("aria-expanded") === "false") await stopped.click()
      const first = main.locator(".response-process").first()
      const phase = first.locator(".response-phase-head").first()
      if (await phase.getAttribute("aria-expanded") === "false") await phase.click()
      await expect(first.locator('.tool[data-tool-name="bash"]')).toHaveAttribute("data-interrupted", "true")
      await expect(main.locator(".goal-strip")).toContainText("请补充样方数据文件")
      await expect(main.locator(".goal-text")).toHaveText("演示持续目标")
      await expect(待发条(main)).toHaveCount(0)
      await expect(main.locator(".turn.user")).toHaveCount(2)
    })
  }
})

test.describe("调整方向 · 假模型", () => {
  test("**待发条上点「调整方向」**：那一步已中断、那句进转录、新的一轮开始、其余那条仍排队中", async ({ dawn }) => {
    const { page } = dawn
    await 开一段临时会话(page)
    await 忙起来(主区(page))
    await 说(主区(page), "别打了，改成只打偶数，慢慢跑")
    await 说(主区(page), "顺便画个图")
    await expect(待发条(主区(page)).locator(".queued-one")).toHaveCount(2)

    await 一条(主区(page), "改成只打偶数").getByRole("button", { name: "调整方向", exact: true }).click()

    await showProcessTools(主区(page))
    const 第一步 = 主区(page).locator(".tool").first()
    await expect(第一步).toHaveAttribute("data-interrupted", "true", { timeout: 10_000 })
    await expect(第一步.locator(".tool-status")).toHaveText("已中断")
    const 用户话 = 主区(page).locator(".turn.user")
    await expect(用户话).toHaveCount(2)
    await expect(用户话.nth(1)).toContainText("改成只打偶数")
    /** 新的一轮开始了：假模型又开口、又跑一段（第二条工具行在跑） */
    await showProcessTools(主区(page), false)
    await expect(主区(page).locator(".tool")).toHaveCount(2, { timeout: 10_000 })
    await expect(主区(page).locator(".tool").nth(1)).toHaveAttribute("data-status", "running")
    /** 其余那条不动：仍排着，没有退回输入框（与「停止」不同） */
    await expect(待发条(主区(page)).locator(".queued-one")).toHaveCount(1)
    await expect(一条(主区(page), "顺便画个图")).toContainText("排队中")
    await expect(框(主区(page))).toHaveValue("")
    /** 新的一轮那句也带「慢慢跑」，第二条 sleep 20 还在跑：停掉；排着的那条按停止的规矩回到输入框 */
    await 停下(主区(page))
    await expect(框(主区(page))).toHaveValue("顺便画个图")
  })

  test("**忙着时 Cmd/Ctrl+回车 = 直接调整方向**：不上待发条，那一步已中断，这句开新一轮", async ({ dawn }) => {
    const { page } = dawn
    await 开一段临时会话(page)
    await 忙起来(主区(page))
    await 说(主区(page), "直接换个做法", "ControlOrMeta+Enter")
    /** 任何时候都不上待发条：按下去立刻看一次、中断之后再看、收尾再看 */
    await expect(待发条(主区(page))).toHaveCount(0)

    await showProcessTools(主区(page))
    await expect(主区(page).locator(".tool").first()).toHaveAttribute("data-interrupted", "true", { timeout: 10_000 })
    await expect(待发条(主区(page))).toHaveCount(0)
    await expect(主区(page).locator(".turn.user").nth(1)).toContainText("直接换个做法")
    await expect(主区(page).locator(".turns")).toContainText(CANNED_REPLY, { timeout: 10_000 })
    await expect(待发条(主区(page))).toHaveCount(0)
  })

  test("**到坞里问**：坞打开到「对话」、新问题接在继承历史后；主区标题不变、待发单少一条、仍在跑", async ({ dawn }) => {
    const { page } = dawn
    await 在项目里开会话(page)
    await 忙起来(主区(page))
    const 标题 = await page.locator(".topbar .conv-title").innerText()
    await 说(主区(page), "旁边问一句：这个目录多大")
    await 一条(主区(page), "旁边问一句").getByRole("button", { name: "到坞里问", exact: true }).click()

    await 坞(page).locator(".side-chat-head").waitFor({ timeout: 30_000 })
    await expect(坞(page).locator(".turn.user").first()).toContainText("慢慢跑一下", { timeout: 30_000 })
    await expect(坞(page).locator(".turn.user").last()).toContainText("旁边问一句：这个目录多大", { timeout: 30_000 })
    /** 主区仍在跑：趁那 20 秒还没用完就断言、随即停掉——下面等坞里回复不再吃主区的时间 */
    await expect(主区(page).getByRole("button", { name: "停止", exact: true })).toBeVisible()
    await expect(主区(page).locator(".tool").first()).toHaveAttribute("data-status", "running")
    await expect(待发条(主区(page))).toHaveCount(0)
    await 停下(主区(page))
    /** 停下之后框里是空的：那句已经去了坞里，没有被当成排着的退回来 */
    await expect(框(主区(page))).toHaveValue("")
    await expect(坞(page).locator(".turns")).toContainText(CANNED_REPLY, { timeout: 30_000 })
    await expect(page.locator(".topbar .conv-title")).toHaveText(标题)
    await expect(主区(page).locator(".turns")).not.toContainText("旁边问一句")
  })

  test("三颗按钮常驻看得见（opacity 1）；坞里那段的待发条没有「到坞里问」；旧的「插队」不见了", async ({ dawn }) => {
    const { page } = dawn
    await 在项目里开会话(page)
    await 忙起来(主区(page))
    await 框(主区(page)).fill("打了字")
    await expect(主区(page).getByText("回车排到这一轮后面 · Cmd/Ctrl+回车调整方向")).toBeVisible()
    await 框(主区(page)).press("Enter")
    for (const 名 of ["调整方向", "到坞里问", "取回"]) {
      const 键 = 待发条(主区(page)).getByRole("button", { name: 名, exact: true })
      await expect(键).toBeVisible()
      expect(await 键.evaluate((el) => getComputedStyle(el).opacity)).toBe("1")
    }
    await expect(待发条(主区(page))).not.toContainText("插队")
    /** 主区的断言到此为止：先停掉，坞里那段的准备不吃主区 sleep 20 的时间（Task 7 审查 m-a） */
    await 停下(主区(page))

    await 进坞(page, "对话")
    await 坞(page).getByRole("button", { name: "另开一段", exact: true }).click()
    await 坞(page).locator(".side-chat-head").waitFor({ timeout: 30_000 })
    await 框(坞(page)).waitFor({ timeout: 30_000 })
    await 忙起来(坞(page))
    await 说(坞(page), "坞里排一句")
    await expect(待发条(坞(page))).toContainText("坞里排一句")
    await expect(待发条(坞(page)).getByRole("button", { name: "调整方向", exact: true })).toBeVisible()
    await expect(待发条(坞(page)).getByRole("button", { name: "取回", exact: true })).toBeVisible()
    await expect(待发条(坞(page)).getByRole("button", { name: "到坞里问", exact: true })).toHaveCount(0)
    await 停下(坞(page))
  })
})

/**
 * **停止真停内核**（spec §4.1 的 bug）。要一台真内核（`dawn-spike` kernelspec），拿不到就跳过并说清为什么——
 * 与 `notebook.spec.ts` 同一个把关。describe 名字里不含「内核会话」「解释器路径」（`test:e2e:only` 用它们排除机器相关的 spec）。
 */
const KERNEL = "dawn-spike"
const KERNEL_JSON = join(homedir(), "Library", "Jupyter", "kernels", KERNEL, "kernel.json")
const 有 = existsSync(KERNEL_JSON)
function 解释器路径(): string {
  const spec = JSON.parse(readFileSync(KERNEL_JSON, "utf8")) as { argv?: string[] }
  const p = spec.argv?.[0]
  if (!p) throw new Error(`${KERNEL_JSON} 里没有 argv[0]`)
  return p
}

test.describe("停止 · 真内核", () => {
  test.use({
    dawnOptions: {
      realKernels: true,
      toolCall: {
        toolName: "run_code",
        args: { language: "python", code: 'import time\nprint("开始了", flush=True)\ntime.sleep(30)' },
        say: "我跑一段。",
      },
    },
  })
  test.skip(!有, `本机没有 ${KERNEL} kernelspec`)

  test("**按停止时内核真的停了**：run_code 在跑 sleep(30)，停止后 10 秒内内核回到空闲、那格标已中断", async ({ dawn }) => {
    const { page } = dawn
    const PY = 解释器路径()
    await 进设置(page, "内核")
    const 解释器框 = page.getByRole("textbox", { name: "Python 解释器" })
    await 解释器框.fill(PY)
    await page.getByRole('group', { name: 'Python 解释器', exact: true }).getByRole("button", { name: "保存", exact: true }).click()
    await expect(解释器框).toHaveValue(PY)

    await page.getByRole("button", { name: "新建任务" }).click()
    await page.getByRole("button", { name: "开始对话", exact: true }).click()
    await 开一段临时会话(page)
    await 等进了对话(page)
    await 说(主区(page), "跑一段")

    await 进坞(page, "笔记本")
    const 胶囊 = page.locator(".nb-pill")
    await expect(胶囊).toContainText("运行中", { timeout: 90_000 })
    await expect(page.locator(".nb-cell").first().locator(".kout-text")).toContainText("开始了", { timeout: 60_000 })

    await 主区(page).getByRole("button", { name: "停止", exact: true }).click()
    /** 修之前：pi 等着工具返回、工具等着内核跑完——胶囊要「运行中」整整 30 秒，停止键按下去这一轮也停不下来 */
    await expect(胶囊).toContainText("空闲", { timeout: 10_000 })
    await expect(page.locator(".nb-cell").first()).toContainText("（已中断）")
    await showProcessTools(主区(page))
    await expect(主区(page).locator(".tool").first().locator(".tool-status")).toHaveText("已中断")
    await expect(主区(page).getByRole("button", { name: "发送", exact: true })).toBeVisible()
  })
})
