import type { Page, TestInfo } from "@playwright/test"
import { expect, 进坞 } from "./fixtures.js"

export const progressCalls = [
  "samples = [2, 3, 5, 8]\nprint(len(samples))",
  `groups = [samples[:2], samples[2:]]
print(groups)
try:
    import matplotlib.pyplot as plt
except ImportError:
    from IPython.display import display, SVG
    display(SVG('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><rect x="40" y="60" width="40" height="60" fill="teal"/><rect x="140" y="10" width="40" height="110" fill="teal"/></svg>'))
else:
    get_ipython().run_line_magic("matplotlib", "inline")
    fig, ax = plt.subplots(figsize=(4, 1.65))
    ax.bar(["A", "B"], [sum(g) for g in groups], color=["#238775","#72b6a2"], width=.55)
    ax.set_ylabel("Sum")
    ax.spines[["top", "right"]].set_visible(False)
    plt.show()`,
  "import time\ntime.sleep(6)\nprint(sum(samples))",
  'assert sum(samples) == 18\nprint("OK")',
].map((code, i) => ({
  toolName: "run_code",
  args: {
    language: "python",
    code,
    analysisStep: i ? { number: i + 1 } : { number: 1, plan: ["整理样本", "划分样本组", "汇总统计", "核对结果"] },
  },
}))

export async function checkProgress(page: Page, info: TestInfo, env: string) {
  await page.setViewportSize({ width: 1480, height: 960 })
  await 进坞(page, "分析结果")
  const input = page.locator("main.main textarea.composer-field")
  await input.fill("用 Python 算一下样本总和")
  await input.press("Enter")
  const head = page.locator(".result-progress-head")
  await expect(head).toContainText("已完成 2 / 4", { timeout: 18000 })
  await expect(head).toContainText(env)
  await expect(page.locator(".result-step[data-state=running]")).toContainText("汇总统计")
  await expect(page.locator(".result-step[data-state=waiting]")).toContainText("核对结果")
  await expect(page.locator(".result-clock")).toHaveText(/00:0[1-5]/)
  await expect(page.locator(".result-step[data-state=done] img.kout-img")).toBeVisible()
  await page.mouse.move(30, 30)
  await page.screenshot({
    path: info.outputPath("progress.png"),
    scale: "css",
    animations: "disabled",
    caret: "hide",
  })
  const views = page.locator(".result-views")
  await views.getByRole("button", { name: "分析报告" }).click()
  await expect(page.locator(".result-progress")).toContainText("阶段性报告")
  await expect(page.locator(".result-report")).not.toContainText("核对结果")
  await page.locator(".result-report").getByRole("button", { name: "下一章" }).click()
  await expect(page.locator(".result-report img.kout-img")).toBeVisible()
  await page.screenshot({
    path: info.outputPath("interim.png"),
    scale: "css",
    animations: "disabled",
    caret: "hide",
  })
  await views.getByRole("button", { name: "按文件类型" }).click()
  await expect(page.locator(".artifacts-pane img.kout-img")).toBeVisible()
  await expect(head).toContainText("已完成 2 / 4")
  await views.getByRole("button", { name: "按分析步骤" }).click()
  await expect(head).toContainText("已完成 4 / 4", { timeout: 20000 })
  await expect(page.locator(".result-step[data-state=done]")).toHaveCount(4)
  await expect(page.locator(".result-clock")).toHaveCount(0)
}
