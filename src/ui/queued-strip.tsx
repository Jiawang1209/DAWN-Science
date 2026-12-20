/**
 * **待发条**（2026-09-23，学自 Codex；spec `2026-09-23-待发消息-design.md`；2026-09-25 调整方向改，spec `2026-09-25-调整方向-design.md` §2）。
 *
 * 回复还在跑时发的话先排着，排着的就摆在输入框上方：一条一行，标「排队中」（这一轮做完才送），
 * 后面的操作常驻可见：
 *   - 调整方向：不等了——停掉当前这一步，这句起新的一轮，其余排着的照排；
 *   - 到坞里问：这句拿去坞里另开一段问，主区不动（只有主区给；坞里那段本来就在坞里，不画）；
 *   - 新增会话：另开会话，这句留在原队列；
 *   - 取回：从单子上拿下来，原文与原图放回输入框，人改完可以再发。
 *
 * 真送到模型的那一刻它从这里消失，同时作为一条用户发言出现在转录里——位置就是模型读到它的位置。
 */
import { useId, useState } from "react"
import type { QueuedMessage } from "../protocol/index.js"
import { goalInput } from "../protocol/session-progress.js"
import { 时钟描边图标, 调整方向图标, 对话描边图标, 新建会话图标, 取回图标 } from "./icons.js"
import { Button } from "./primitives.js"
import { t, tf } from "./i18n/index.js"

export function 待发条({
  items,
  onEdit,
  onToDock,
  onNewSession,
  onError,
  disabled,
}: {
  items: readonly QueuedMessage[]
  /** 取回 / 调整方向。失败要出声：那条多半刚好已经送出去了 */
  onEdit: (id: string, action: "remove" | "redirect") => Promise<void>
  /** 到坞里问。**不给 = 不画那颗**（坞里那段） */
  onToDock?: ((id: string) => Promise<void>) | undefined
  /** 在当前项目或服务器下另开一段会话，不移动这条待发消息 */
  onNewSession?: (() => Promise<void> | void) | undefined
  onError: (message: string) => void
  /**
   * 从外面把整条置灰（复审 m-C，2026-09-25）：Cmd/Ctrl+回车的调整方向走的是 `writeToSession`，这条不知道它在进行——
   * 那次请求回来之前，其余几条不在运行时的镜像里，点取回 / 调整方向只会得「不在待发单上」。「停止」不在这条上，不受影响。
   */
  disabled?: boolean | undefined
}) {
  // 一次只动一条：按下之后到回执之间再按，会拿一个已经不在单上的 id 去动
  const [忙着的, 设忙着的] = useState<string | undefined>(undefined)
  /**
   * 每条按钮的名字各条一样（调整方向 ×N、取回 ×N）：读屏只听得见「调整方向」，不知道是哪句（复审 M-7）。
   * 按钮用描述关系指到这一条的原文。前缀用 `useId`：主区与坞里各一条待发条，id 不许撞。
   */
  const 前缀 = useId()
  if (items.length === 0) return null
  const 灰 = disabled === true || 忙着的 !== undefined
  const 动 = (id: string, 做: () => Promise<void>) => {
    设忙着的(id)
    做()
      .catch((e: unknown) => onError(e instanceof Error ? e.message : String(e)))
      .finally(() => 设忙着的(undefined))
  }
  return (
    <section className="queued-strip" aria-label={t("待发")}>
      <ul>
        {items.map((q, index) => (
          <li key={q.id} className="queued-one">
            <span className="queued-preview">
              <span className="queued-tag">
                <时钟描边图标 />
                <span>{t("排队中")}</span>
                {items.length > 1 && <span>{index + 1}/{items.length}</span>}
              </span>
              <span className="queued-text" id={`${前缀}-${q.id}`} title={q.text}>
                {q.text || tf("{0} 张图", q.images?.length ?? 0)}
              </span>
              {q.text && q.images?.length ? <span className="queued-imgs">{tf("{0} 张图", q.images.length)}</span> : null}
            </span>
            <div className="queued-actions">
              <Button size="icon" variant="ghost" aria-label={t("调整方向")} data-tooltip={t("调整方向")} disabled={灰} aria-describedby={`${前缀}-${q.id}`} onClick={() => 动(q.id, () => onEdit(q.id, "redirect"))}>
                <调整方向图标 />
              </Button>
              {onToDock && goalInput(q.text) === undefined ? (
                <Button size="icon" variant="ghost" aria-label={t("到坞里问")} data-tooltip={t("到坞里问")} disabled={灰} aria-describedby={`${前缀}-${q.id}`} onClick={() => 动(q.id, () => onToDock(q.id))}>
                  <对话描边图标 />
                </Button>
              ) : null}
              {onNewSession ? (
                <Button size="icon" variant="ghost" aria-label={t("新增会话")} data-tooltip={t("新增会话")} disabled={灰} aria-describedby={`${前缀}-${q.id}`} onClick={() => 动(q.id, async () => { await onNewSession() })}>
                  <新建会话图标 />
                </Button>
              ) : null}
              <Button size="icon" variant="ghost" aria-label={t("取回")} data-tooltip={t("取回")} disabled={灰} aria-describedby={`${前缀}-${q.id}`} onClick={() => 动(q.id, () => onEdit(q.id, "remove"))}>
                <取回图标 />
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
