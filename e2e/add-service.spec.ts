/**
 * 在界面上添加一个模型服务，**从头到能对话**（2026-08-10）。**跑真实构建产物。**
 *
 * 作者：*「一个「添加」入口，二选一（从 pi 的列表里选 → 只问 key；
 * 自定义端点 → 名字/baseUrl/api/models/key）。」*
 *
 * ## 这条用例串起来的那条链
 *
 * 界面填表 → `setProviderConnection` → `providers.yaml` → 重新生成
 * `models.json` → pi 的模型目录失效重取 → **自动有一个同名 agent** →
 * 模型选择器里出现 → 建会话 → 真的打到我填的那个地址上。
 *
 * **中间断任何一环，症状都是「我配好了但用不上」**——那句话作者今天说过三次，
 * 每次背后是不同的一环。所以这一条不拆：它验的就是「整条」。
 *
 * 顺带证明：**自建的 vLLM / Ollama / 任何 OpenAI 兼容端点**走的是同一条路。
 */
import { test, expect, CANNED_REPLY, 开一段临时会话, 等进了对话 , 进设置 } from "./fixtures.js"
import { readFileSync, renameSync } from "node:fs"
import { join } from "node:path"

test("**填完就能用**：自定义端点 → 模型选择器 → 真的连上了", async ({ dawn }) => {
  const { page, dir, mockUrl, requests } = dawn

  await 进设置(page, "模型服务")
  await page.getByRole("button", { name: /添加模型服务/ }).click()
  await page.getByRole("radio", { name: "自定义端点" }).click()

  await page.getByLabel("新服务的名字").fill("mine")
  await page.getByLabel("新服务的端点地址").fill(mockUrl)
  await page.getByLabel("新服务的模型清单").fill("my-7b")
  /**
   * **key 也得填，哪怕这个假端点根本不看它。**
   *
   * 这条约束是**在真实产物上验出来的**：留空之后 pi 直接拒绝调用，
   * 报 `No API key found for mine`。界面上那句「本地端点常常不需要，留空即可」
   * 是我想当然写的——现在它写的是实情，并告诉人随便填一个值即可。
   */
  await page.getByLabel("新服务的 API key").fill("local")
  await page.getByRole("button", { name: "加进来" }).click()

  // 一行摘要立刻报出三件事
  const 行 = page.locator(".svc").filter({ hasText: "mine" })
  await expect(行.locator(".svc-sum")).toContainText("1 个模型")
  await expect(行.locator(".svc-sum")).toContainText("已填 key")

  // 真的落到配置文件里了
  const yaml = readFileSync(join(dir, "providers.yaml"), "utf8")
  expect(yaml).toContain("mine:")
  expect(yaml).toContain("my-7b")

  /**
   * **建一个用它的会话。**
   *
   * 新建会话默认用列表里的第一个 agent（夹具补的 `ds-chat`），
   * 所以要从 agent 菜单里显式挑 `mine`——**它出现在那个菜单里本身就是要验的东西**：
   * 我们从来没点过任何「建 agent」，填完表它自己就在了。
   */
  await page.getByRole("button", { name: "返回" }).click()
  await 开一段临时会话(page)
  await 等进了对话(page)

  /**
   * **选择器现在是那颗合并的模型 pill**（2026-08-12）。
   *
   * 两颗并成一颗之后，「填完就能选到它」在模型清单里看——
   * 新配好的那一家作为一个**分组**出现在里面。
   * 这条用例的验收没变：**填完表它自己就在了，我们从没点过「建 agent」**。
   */
  await page.locator(".model-pill .model-trigger").click()
  // 新那一家自己成一组，点它的模型就换过去了
  await page
    .getByRole("menu", { name: "切换模型" })
    .getByRole("menuitem", { name: /my-7b/ })
    .click()
  // 模型格上是我们声明的那个 id——不是某个内置 provider 顶了包
  await expect(page.locator(".composer")).toContainText("my-7b")

  await page.getByPlaceholder(/输入问题/).fill("你好")
  await page.getByRole("button", { name: "发送", exact: true }).click()
  await expect(page.locator(".turns")).toContainText(CANNED_REPLY, { timeout: 60_000 })

  // **反空转**：请求真的用了我填的那个模型 id，不是某个内置 provider 顶了包
  expect(JSON.stringify(requests)).toContain("my-7b")
})

test("新增服务可直接按 Esc 退出，不能用同名服务覆盖已有配置", async ({ dawn }) => {
  const { page, dir, mockUrl } = dawn
  await dawn.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(860, 620))
  await 进设置(page, "模型服务")
  const launcher = page.getByRole("button", { name: "＋ 添加模型服务", exact: true })
  const dialog = page.getByRole("dialog", { name: "添加模型服务" })
  await launcher.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(launcher).toBeFocused()
  const file = join(dir, "providers.yaml")
  const before = readFileSync(file, "utf8")
  const name = await page.locator(".svc-name").first().innerText()
  await launcher.click()
  await dialog.getByRole("radio", { name: "自定义端点" }).click()
  await dialog.getByLabel("新服务的名字").fill(name)
  await dialog.getByLabel("新服务的端点地址").fill(mockUrl)
  await dialog.getByLabel("新服务的模型清单").fill("replacement")
  await dialog.getByLabel("新服务的 API key").fill("local")
  await dialog.getByRole("button", { name: "加进来" }).click()
  await expect(dialog.getByRole("alert")).toContainText("服务名已存在")
  await expect(dialog.getByRole("alert")).toBeInViewport({ ratio: 1, timeout: 3000 })
  expect(readFileSync(file, "utf8")).toBe(before)
  await page.mouse.click(10, 10)
  await expect(dialog).toHaveCount(0)
  await expect(launcher).toBeFocused()
})

test("添加服务失败可原地重试，在连接保存前不写入密钥", async ({ dawn }) => {
  const { page, mockUrl, dir } = dawn
  const file = join(dir, "providers.yaml")
  const configured = () => page.evaluate(async () => {
    const r = await window.dawn!.invoke("listCredentials", {})
    if (!r.ok) throw new Error("无法检查测试凭证")
    return (r.data as { configured: string[] }).configured
  })
  await 进设置(page, "模型服务")
  await page.getByRole("button", { name: /添加模型服务/ }).click()
  await page.getByRole("radio", { name: "自定义端点" }).click()
  const dialog = page.getByRole("dialog", { name: "添加模型服务" })
  const models = dialog.getByLabel("新服务的模型清单")
  const add = dialog.getByRole("button", { name: "加进来" })
  await dialog.getByLabel("新服务的名字").fill("retry-local")
  await dialog.getByLabel("新服务的端点地址").fill(mockUrl)
  await dialog.getByLabel("新服务的 API key").fill("local")
  await models.fill(Array.from({ length: 201 }, (_, i) => `model-${i}`).join(","))
  await add.click()
  await expect(dialog).toContainText("最多填写 200 个模型")
  expect(await configured()).not.toContain("retry-local")
  await models.fill("demo")
  renameSync(file, file + ".backup")
  try {
    await add.click()
    await expect(dialog.getByRole("alert")).toContainText("找不到配置文件")
    expect(await configured()).not.toContain("retry-local")
    await expect(models).toHaveValue("demo")
  } finally {
    renameSync(file + ".backup", file)
  }
  await add.click()
  await expect(dialog).toHaveCount(0)
  expect(await configured()).toContain("retry-local")
  expect(readFileSync(file, "utf8")).toContain("retry-local:")
})

test("**名字不合法当场就说** —— 而不是写进 yaml 之后炸", async ({ dawn }) => {
  const { page } = dawn
  await 进设置(page, "模型服务")
  await page.getByRole("button", { name: /添加模型服务/ }).click()
  await page.getByRole("radio", { name: "自定义端点" }).click()

  await page.getByLabel("新服务的名字").fill("我的 端点")
  await page.getByRole("button", { name: "加进来" }).click()
  await expect(page.locator(".svc-add")).toContainText("只能用小写字母")
})

test("**移除一个服务：配置里那一段真的没了**", async ({ dawn }) => {
  const { page, dir } = dawn
  await 进设置(page, "模型服务")
  await page.getByRole("button", { name: /添加模型服务/ }).click()
  await page.getByRole("radio", { name: "自定义端点" }).click()
  await page.getByLabel("新服务的名字").fill("tmp")
  await page.getByLabel("新服务的端点地址").fill("http://127.0.0.1:9/v1")
  await page.getByLabel("新服务的模型清单").fill("x")
  await page.getByLabel("新服务的 API key").fill("local")
  await page.getByRole("button", { name: "加进来" }).click()

  const 行 = page.locator(".svc").filter({ hasText: "tmp" })
  await expect(行).toHaveCount(1)
  expect(readFileSync(join(dir, "providers.yaml"), "utf8")).toContain("tmp:")

  await 行.getByRole("button", { name: "移除这个服务" }).click()
  await expect(page.locator(".svc").filter({ hasText: "tmp" })).toHaveCount(0)
  expect(readFileSync(join(dir, "providers.yaml"), "utf8")).not.toContain("tmp:")
})
