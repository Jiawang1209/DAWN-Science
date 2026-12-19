import { memo, useMemo } from "react"
import { useStore } from "@nanostores/react"
import type { TranscriptItem } from "../protocol/index.js"
import { sessionActivity } from "../shared/session-activity.js"
import { useComposerUsageSpace } from "./composer-usage-space.js"
import { formatTokens } from "./format.js"
import { t, tf, $lang } from "./i18n/index.js"

/**
 * 这一整段对话的用量（2026-08-12）。
 *
 * 数据就在手上——每一轮的 `usage` 都在 transcript 里，**不必另外去问后端**。
 * 少一次请求，也少一处会与对话对不上的数。
 */
/**
 * **这条账只在「有新条目 / 用量落定」时变**（2026-09-22，`perf-render`）：
 * 轮数、工具次数与耗时、token 三项——一个字都不看正文，而正文正是流式时唯一在变的东西。
 * 比较器比这几样，别的不管。
 */
const SessionUsage = memo(SessionUsageImpl, (a, b) => 同账(a.items, b.items))

function 同账(a: readonly TranscriptItem[], b: readonly TranscriptItem[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  return a.every((it, i) => {
    const o = b[i]!
    if (it.type !== o.type || it.id !== o.id) return false
    if (it.type === "turn" && o.type === "turn") return it.who === o.who && it.usage === o.usage
    if (it.type === "tool" && o.type === "tool") return it.startedAt === o.startedAt && it.endedAt === o.endedAt
    return true
  })
}

export function ComposerSessionUsage({ items }: { items: readonly TranscriptItem[] }) {
  const { ref, height } = useComposerUsageSpace()
  return <div className="composer-session-usage" style={{ minHeight: height }} data-reserved={height > 0}>
    <div className="composer-session-usage-content" ref={ref}><SessionUsage items={items} /></div>
  </div>
}

function SessionUsageImpl({ items }: { items: readonly TranscriptItem[] }) {
  useStore($lang)
  /**
   * **整段会话的账**（codex-polish ③，2026-08-22，学自 dsh-codex-ui 底部那条）：
   * 轮数、工具调用次数与耗时、token 三项、缓存命中率。此前只有 token 三项。
   * 数全来自转录条目：轮 = 你说的那几条；工具耗时 = 每条工具的 endedAt − startedAt。
   */
  const 合 = useMemo(() => {
    const totals: {input?:number; output?:number; cacheRead?:number} = {}
    let complete = true
    for (const it of items) {
      if (it.type !== "turn" || !it.usage) continue
      for (const field of ["input","output","cacheRead"] as const) {
        const value = it.usage[field]
        if (value !== undefined) totals[field] = (totals[field] ?? 0) + value
        else if (field !== "output") complete = false
      }
    }
    const {input,output,cacheRead:cache} = totals
    if (input === undefined && output === undefined && cache === undefined) return undefined
    const activity = sessionActivity(items)
    const hit = complete && input !== undefined && cache !== undefined && input + cache > 0
      ? Math.round((cache / (input + cache)) * 100) : undefined
    return { input, output, cache, 轮: activity.turns, 工具: activity.tools, 工具毫秒: activity.toolMs ?? 0, 命中: hit }
  }, [items])

  // **一轮都还没说过话时什么都不显示**：一排 0 会被读成「不花钱」
  if (!合) return null
  const count = (n: number | undefined) => n === undefined ? "—" : formatTokens(n)
  const 时长 = (ms: number) => (ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} m ${Math.round((ms % 60_000) / 1000)} s`)
  return (
    <span className="session-usage" aria-label={t("这一整段对话累计")}>
      {tf("{0} 轮", 合.轮)}
      {合.工具 > 0 ? ` · ${tf("工具 {0} 次", 合.工具)}${合.工具毫秒 > 0 ? ` ${时长(合.工具毫秒)}` : ""}` : ""}
      {" · "}
      {tf("输入 {0} · 输出 {1} · 缓存 {2}", count(合.input), count(合.output), count(合.cache))}
      {合.命中 !== undefined ? ` · ${tf("命中 {0}%", 合.命中)}` : ""}
    </span>
  )
}


export function TurnUsage({
  usage,
}: {
  usage: { input?: number | undefined; output?: number | undefined; cacheRead?: number | undefined }
}) {
  const 段: string[] = []
  // **k tokens**（作者 2026-08-11）：一屏里挤着三个宽度不一的数最难扫。
  // 规则见 `formatTokens`——1000 以下仍然原样，不把已知的精度扔掉
  if (usage.input !== undefined) 段.push(tf("输入 {0}", formatTokens(usage.input)))
  if (usage.output !== undefined) 段.push(tf("输出 {0}", formatTokens(usage.output)))
  // **缓存命中单独说**：它与输入 token 计费不同，混进去会让账对不上
  if (usage.cacheRead !== undefined) 段.push(tf("缓存 {0}", formatTokens(usage.cacheRead)))
  if (段.length === 0) return null

  return <p className="turn-usage">{段.join(" · ")} token</p>
}
