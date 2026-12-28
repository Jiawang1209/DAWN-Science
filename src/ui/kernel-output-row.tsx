import { useState } from "react"
import type { KernelState, TranscriptItem } from "../protocol/index.js"
import { t, tf } from "./i18n/index.js"
import { 三角图标 } from "./icons.js"
import { Button } from "./primitives.js"
import { AgentMarkdown } from "./markdown.js"
import { AnsiText } from "./ansi-text.js"
import { stripAnsi } from "./ansi.js"
import { KernelPlotImage } from "./kernel-plot-image.js"
import { isKernelPlotMediaType } from "./kernel-plot-model.js"

/** Only the standalone library notice is informational. A mixed stderr
 * chunk may also contain actionable diagnostics and must stay visible. */
export function isFontCacheNotice(item: Extract<TranscriptItem, { type: "kernelOutput" }>) {
  const o = item.output
  return item.language === "python" && o.kind === "stream" && o.stream === "stderr" &&
    !o.truncated && o.text.length < 256 &&
    stripAnsi(o.text).trim() === "Matplotlib is building the font cache; this may take a moment."
}

/**
 * 内核的一条输出（②-A · K4 · S11）。
 *
 * **一张图、一段报错、一行 stdout 是三种不同的东西**，所以这里是三个分支，
 * 而不是一段带样式的文本。这正是「结构化 Console 而不是终端模拟器」
 * 在渲染层的样子——Rho 明令禁止后者，理由是
 * **ANSI 字节流里的输出不可查询、不可溯源、不可审计**。
 */
export function KernelOutputRow({
  item,
  currentKernel,
  currentKernels,
  showSource = false,
  reveal = false,
  interrupted,
}: {
  item: Extract<TranscriptItem, { type: "kernelOutput" }>
  showSource?: boolean
  reveal?: boolean
  currentKernel?: string | undefined
  currentKernels?: readonly KernelState[] | undefined
  /**
   * 这条输出所在的那一格是被停下的（笔记本知道：`cell.interrupted`）。
   * 对话里拿不到 cell，靠 `ename === "KeyboardInterrupt"` 认——那正是中断在 Python 里的样子。
   */
  interrupted?: boolean | undefined
}) {
  const o = item.output
  /**
   * **陈旧 = 这条输出是上一个内核算出来的**（S13）。
   *
   * 内核重启之后，它描述的状态已经不存在了——而 notebook 最经典的谎言
   * 正是让那样一条结果继续躺在那里，看起来像当前状态。
   *
   * 对话输出按 language 查对应实例；独立内核会话沿用单实例身份。
   * 对应身份未知时不做判断，不用另一门语言的身份代替。
   */
  const instance = item.language
    ? currentKernels?.find(k => k.language === item.language)?.kernelInstanceId
    : currentKernel
  const stale = instance !== undefined && item.kernelInstanceId !== instance
  // Language identifies the execution environment, never the author of the prose.
  // Editors and notebook cells already identify their own execution context.
  const 来源 = showSource && item.language ? (
    <div className="kout-lang" title={item.language === "R" ? t("R 内核") : t("Python 内核")}>
      {tf("{0} 内核输出", item.language === "R" ? "R" : "Python")}
    </div>
  ) : null

  const 陈旧记号 = stale ? (
    <p className="kout-stale">
      {/* 纯文本里不写 markdown 记号——它不会被渲染，只会显示成星号 */}
      ⚠ 这条结果来自上一个内核实例，它描述的状态已经不存在了
    </p>
  ) : null
  const mark = (
    <>
      {来源}
      {陈旧记号}
    </>
  )

  if (o.kind === "stream") {
    if (!reveal && isFontCacheNotice(item)) {
      return <div className={`kout${stale ? " kout-is-stale" : ""}`}>
        {mark}
        <details className="kout-font-cache">
          <summary>{t("Matplotlib 字体缓存 · 首次绘图可能需要几十秒")}</summary>
          <pre className="kout-text"><AnsiText text={o.text} /></pre>
        </details>
      </div>
    }
    return (
      <div className={`kout kout-${o.stream}${stale ? " kout-is-stale" : ""}`}>
        {mark}
        {/* stdout / stderr 里也会有颜色码（tqdm、warnings、R 的 message）——同一个解析器 */}
        <pre className="kout-text">
          <AnsiText text={o.text} />
        </pre>
        {/* **截断要说清省了多少**（规格 7.5），不是「已截断」三个字 */}
        {o.truncated ? (
          <p className="kout-note">
            输出过长，只显示了前 {formatBytes(o.truncated.keptBytes)}（共{" "}
            {formatBytes(o.truncated.originalBytes)}）
          </p>
        ) : null}
      </div>
    )
  }

  if (o.kind === "error") {
    return <KernelErrorBlock o={o} stale={stale} mark={mark} interrupted={interrupted === true} />
  }

  // result / display：按 mime 画
  return (
    <div className={`kout kout-rich${stale ? " kout-is-stale" : ""}`}>
      {mark}
      {o.tooLarge ? (
        /* **不渲染，但要说清它有多大**——界面卡死比「这张图没显示」难查得多 */
        <p className="kout-note">
          这份 {o.mediaType} 输出有 {formatBytes(o.bytes)}，超过上限没有显示。
        </p>
      ) : (
        <RichOutput mediaType={o.mediaType} data={o.data} imageId={item.id} />
      )}
      {o.truncated ? (
        <p className="kout-note">
          内容过长，只显示了前 {formatBytes(o.truncated.keptBytes)}（共{" "}
          {formatBytes(o.truncated.originalBytes)}）
        </p>
      ) : null}
      {o.alsoAvailable.length > 0 && !o.mediaType.startsWith("image/") ? (
        <p className="kout-note">另有 {o.alsoAvailable.join(" / ")} 形态</p>
      ) : null}
    </div>
  )
}

/**
 * 内核报错（2026-09-25，作者：「中断了之后，会出现报错，这个报错能否折叠起来」）。
 *
 * - **默认收起**：一行 `ename: evalue` 就够判断发生了什么；traceback 往往几十行，
 *   摊开会把对话推走一整屏。点这一行（或键盘）展开。
 * - **展开入口一直在**，带字（「展开 traceback」），不是悬停才出现的小三角。
 * - **ANSI 颜色照着画**（`AnsiText`），不再把 `[0;31m` 当文字显示。
 * - **中断不是失败**（对错固定红绿）：`KeyboardInterrupt` 或所在那格被停下的，
 *   画成与「■ 已中断」同一套中性灰，摘要写「KeyboardInterrupt · 已中断」；
 *   真报错照旧红。
 */
function KernelErrorBlock({
  o,
  stale,
  mark,
  interrupted,
}: {
  o: Extract<Extract<TranscriptItem, { type: "kernelOutput" }>["output"], { kind: "error" }>
  stale: boolean
  mark: React.ReactNode
  interrupted: boolean
}) {
  const [open, setOpen] = useState(false)
  const ename = stripAnsi(o.ename)
  const evalue = stripAnsi(o.evalue)
  const 停下的 = interrupted || ename === "KeyboardInterrupt"
  const 摘要 = 停下的 ? tf("{0} · 已中断", ename || "KeyboardInterrupt") : `${ename}${evalue ? `: ${evalue}` : ""}`
  const 有细节 = o.traceback.length > 0
  const 类 = `kout kout-error${停下的 ? " kout-interrupted" : ""}${open ? " open" : ""}${stale ? " kout-is-stale" : ""}`
  return (
    <div className={类} data-interrupted={停下的 ? "true" : undefined}>
      {mark}
      {有细节 ? (
        <Button
          variant="ghost"
          size="inline"
          className="kout-err-head"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <三角图标 className={`caret${open ? " open" : ""}`} />
          <span className="kout-ename">{摘要}</span>
          <span className="kout-err-toggle">{open ? t("折叠 traceback") : t("展开 traceback")}</span>
        </Button>
      ) : (
        <p className="kout-ename">{摘要}</p>
      )}
      {open && 有细节 ? (
        <pre className="kout-trace">
          <AnsiText text={o.traceback.join("\n")} />
        </pre>
      ) : null}
    </div>
  )
}

/**
 * 按 mime 画一份富输出。
 *
 * **认不出的 mime 原样当文本显示，并说清它是什么**——
 * 不猜一个渲染方式，猜错了画出来是乱码。
 */
function RichOutput({ mediaType, data, imageId }: { mediaType: string; data: string; imageId: string }) {
  if (isKernelPlotMediaType(mediaType) && data) return <KernelPlotImage mediaType={mediaType} data={data} imageId={imageId} />
  if (mediaType.startsWith("image/")) {
    // Jupyter 给的是 base64。**不写 alt=""**——读屏用户要知道这里有一张图
    return <img className="kout-img" src={`data:${mediaType};base64,${data}`} alt={t("内核输出的图")} />
  }
  if (mediaType === "text/markdown") return <AgentMarkdown text={data} streaming={false} />
  if (mediaType === "text/html") {
    /**
     * **HTML 不注入，按纯文本显示。**
     *
     * `dangerouslySetInnerHTML` 会让内核输出直接进 DOM——而内核跑的是
     * 用户与 agent 的代码，那等于给它一条改写整个界面的通路。
     * 富输出的价值不值这个风险；真要渲染 HTML 得先有沙箱（阶段 ④ 的授权门）。
     */
    return (
      <>
        <p className="kout-note">{t("HTML 输出按纯文本显示（渲染它需要沙箱，见阶段 ④）")}</p>
        <pre className="kout-text">{data}</pre>
      </>
    )
  }
  return (
    <>
      {mediaType === "text/plain" ? null : <p className="kout-note">{mediaType}</p>}
      <pre className="kout-text">{data}</pre>
    </>
  )
}

/** 字节数的人类可读形式。**不四舍五入到 0**——「0 KB」会让人以为什么都没有 */
export function formatBytes(n: number): string {
  if (n < 1024) return tf("{0} 字节", n)
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
