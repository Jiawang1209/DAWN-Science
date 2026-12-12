import { showProcessTools } from "./response-actions.js"
/**
 * 对话是**一栏**（2026-08-12）。**跑真实构建产物。**
 *
 * 作者：*「点进去可以正常聊，但是我看聊天窗口、聊天页面，和 workbuddy 还是差得挺远。」*
 *
 * 量了一次才知道差在哪：**不是配色也不是字号，是没有那一栏。**
 * CDP 连上运行中的 WorkBuddy 读到的是：内容区 `1113px`，对话列 `784px`，
 * 左右各留约 160——正文、用户气泡、输入卡**共用同一条左右缘**。
 * 我们那时是 880px 顶着侧栏铺开，右边一大片空，
 * 而输入卡自己另有一条边界。三样东西三条线，看起来就是「散的」。
 *
 * ## 为什么这条非得在真实产物上量
 *
 * 这一栏是**三个不同 CSS 规则算出来的巧合**：`.turn` 的
 * `max-width + margin:auto`、`.composer > *` 的 `max-width`、
 * 还有 `.turns` 与 `.composer` 各自的左右内边距。单元测试读得到那几个数，
 * **读不出它们最后是否落在同一条线上**——那要等布局算完。
 *
 * 断言的是「边缘对齐」而不是「宽度等于 784」：**数可以再调**
 * （作者随时可能改窗口宽度或那个上限），而三者对齐是这条设计意图本身。
 */
import { test, expect, 开一段临时会话, 等进了对话 } from "./fixtures.js"

test("**正文、气泡、输入卡在同一条左右缘上**", async ({ dawn }) => {
  const { page } = dawn
  // This case also asserts wide-window whitespace; pin that precondition.
  await page.setViewportSize({ width: 1280, height: 840 })
  await 开一段临时会话(page)

  await page.getByPlaceholder(/输入问题/).fill("量一下这一栏")
  await page.getByRole("button", { name: "发送", exact: true }).click()
  await expect(page.getByText(/假模型已应答/).last()).toBeVisible({ timeout: 30_000 })

  const 边 = async (sel: string) =>
    await page.locator(sel).first().evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { 左: Math.round(r.left), 右: Math.round(r.right), 宽: Math.round(r.width) }
    })

  const 助手 = await 边(".turn.agent")
  const 用户 = await 边(".turn.user")
  const 输入 = await 边(".composer-box")

  // 三者同宽同位。**留 2px 容差**：亚像素舍入是真实存在的，1px 的抖动
  // 不是这条要抓的东西——「差 96px 的两条边界」才是
  expect(Math.abs(助手.左 - 输入.左)).toBeLessThanOrEqual(2)
  expect(Math.abs(助手.右 - 输入.右)).toBeLessThanOrEqual(2)
  // 用户那一段的盒子是靠右的，所以只对右缘（左缘由气泡宽度决定）
  expect(Math.abs(用户.右 - 输入.右)).toBeLessThanOrEqual(2)

  /**
   * **这一栏不许铺满。**
   *
   * 这是作者那句「差得挺远」里最重的一条：铺开的文档与居中的一栏，
   * 是两种排版。留白低于两成就退回成前者了。
   */
  const 内容区 = await 边(".conversation")
  expect(助手.宽 / 内容区.宽).toBeLessThan(0.85)
})

/**
 * **窗口放大，这一栏跟着放大；到上限封顶**（2026-09-15，作者把窗口最大化后报的）。
 *
 * 08-12 量 WorkBuddy 量到的其实是一个比例：内容区 1113 里对话列 784，**占七成**。
 * 那个比例被写成了死数 784——普通窗口里没区别，最大化之后对话缩在中间一窄条，两边空一大片。
 *
 * 三个窗口宽度各验一次，每次都连带验「三条边仍然对齐」：
 * 列宽变成算出来的之后，对话与输入卡是**两个不同的包含块**，最容易在这里错开。
 */
test("**窗口放大时这一栏跟着放大，封顶，三条边仍对齐**", async ({ dawn }) => {
  const { app, page } = dawn
  await 开一段临时会话(page)
  await page.getByPlaceholder(/输入问题/).fill("量一下宽窗口")
  await page.getByRole("button", { name: "发送", exact: true }).click()
  await expect(page.getByText(/假模型已应答/).last()).toBeVisible({ timeout: 30_000 })

  const 量 = async (窗宽: number) => {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]?.setSize(w, 900), 窗宽)
    await page.waitForTimeout(500)
    return page.evaluate(() => {
      const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect()
      return { 列: r(".turn.agent"), 输入: r(".composer-box"), 内容区: r(".conversation").width }
    })
  }

  const 宽度们: number[] = []
  for (const 窗宽 of [1400, 2000, 3000]) {
    const m = await 量(窗宽)
    expect(Math.abs(m.列.left - m.输入.left), `窗宽 ${窗宽}：左缘`).toBeLessThanOrEqual(2)
    expect(Math.abs(m.列.right - m.输入.right), `窗宽 ${窗宽}：右缘`).toBeLessThanOrEqual(2)
    expect(m.列.width, `窗宽 ${窗宽}：不低于 784`).toBeGreaterThanOrEqual(783)
    expect(m.列.width, `窗宽 ${窗宽}：封顶 1200`).toBeLessThanOrEqual(1201)
    宽度们.push(Math.round(m.列.width))
  }
  // 内容区足够宽时要真的变宽——不是一直停在 784
  expect(宽度们[2]!, `三个窗宽下的列宽：${宽度们.join(" / ")}`).toBeGreaterThan(1000)
  expect(宽度们[1]!).toBeGreaterThan(宽度们[0]!)
})

/**
 * **自己说的那句话：四角一样圆，底色是主题色的淡底**（2026-09-30 翻面，C15）。
 *
 * 原先这条盯「右下缺角还在」（08-12 照 WorkBuddy 实测 `16px 16px 0px`）。
 * **09-30 作者看三列对比图后改了方向**：灰底缺角在浅灰页面上几乎看不见，
 * 过程压低（C13/C14）之后画面变平；学 dsh「人话抬高」——四角 20px、主题色 11% 淡底。
 * 谁说的靠位置与底色，不再靠缺口。
 *
 * 所以这条改盯**新形状**：四角相同且不是 0；底色不是透明、也不是侧栏色（旧做法的那个灰）。
 */
test("**用户气泡四角一样圆、底色不是侧栏灰**", async ({ dawn }) => {
  const { page } = dawn
  await 开一段临时会话(page)
  await page.getByPlaceholder(/输入问题/).fill("看看形状")
  await page.getByRole("button", { name: "发送", exact: true }).click()

  const 量 = await page.locator(".turn.user .bubble").first().evaluate((el) => {
    const s = getComputedStyle(el)
    const 探 = document.createElement("span")
    探.style.backgroundColor = "var(--dawn-surface-sidebar)"
    document.body.appendChild(探)
    const 侧栏 = getComputedStyle(探).backgroundColor
    探.remove()
    return { 右下: s.borderBottomRightRadius, 左上: s.borderTopLeftRadius, 底: s.backgroundColor, 侧栏 }
  })
  expect(量.右下).toBe(量.左上)
  expect(量.右下).not.toBe("0px")
  expect(量.底).not.toBe("rgba(0, 0, 0, 0)")
  expect(量.底).not.toBe(量.侧栏)
})

/**
 * **命令行与回复内容同宽**（2026-08-13，作者提）。
 *
 * *「我看会话里面会有 Linux 的命令，其实我感觉 Linux 在会话里面太长了，
 * 其长度应该和真实回复的内容的宽度保持一致。」*
 *
 * ## 根因不是「命令太长」，是它不在那个盒子里
 *
 * 宽度上限原先写在 `.turn` 上，而 `.tool`（工具调用那一行）**不是 `.turn`
 * 的子节点**——它和 `.caveat`、子 agent 那几行一样，都是转录内容层的
 * 直接子节点。于是**只有发言被管住了**，命令行一路铺到窗口右缘。
 *
 * 上限现在挂在内容层（`.turns-inner`），**每一种行都自动被管住，
 * 包括还没写出来的那些**——写在 `.turn` 上是「每加一种行都要记得再写一遍」，
 * 那种规则迟早会漏，这一次就是。
 */
test.describe("命令行的宽度", () => {
  test.use({
    dawnOptions: {
      toolCall: {
        toolName: "bash",
        // 刻意给一条很长的命令：短的话铺不满，什么都验不出来
        args: {
          command:
            "find . -type f -name '*.csv' -not -path './node_modules/*' -exec wc -l {} \; | sort -rn | head -20",
        },
      },
    },
  })

  test("**工具调用那一行不比回复更宽**", async ({ dawn }) => {
    const { page } = dawn
    await 开一段临时会话(page, "跑一条命令")
    await 等进了对话(page)

    const 工具行 = (await showProcessTools(page)).first()
    await 工具行.waitFor({ timeout: 60_000 })

    const 内容层 = (await page.locator(".turns-inner").boundingBox())!
    const 命令 = (await 工具行.boundingBox())!

    /**
     * **判据是「同一个盒子」，不是「差不多宽」。**
     * 量右缘：铺到窗口右缘的那一版，命令行的右缘会远远超过内容层。
     */
    expect(命令.x + 命令.width).toBeLessThanOrEqual(内容层.x + 内容层.width + 1)
    expect(命令.x).toBeGreaterThanOrEqual(内容层.x - 1)

    // 整个过程与发言左缘齐平，展开行遵循内部缩进。
    const 发言 = (await page.locator(".turn").first().boundingBox())!
    const 过程 = (await page.locator(".response-process").first().boundingBox())!
    expect(Math.round(过程.x)).toBe(Math.round(发言.x))
    expect(命令.x).toBeGreaterThanOrEqual(过程.x)
  })
})
