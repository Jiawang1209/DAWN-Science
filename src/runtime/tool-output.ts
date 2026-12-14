/**
 * 工具输出的预算与溢出（①-B″ · R2）。
 *
 * **这是修一个正在生效的缺陷。**
 *
 * ```ts
 * // 修复前的 native.ts
 * text: content.map(c => c.text ?? "").join("").slice(0, 2000)
 * ```
 *
 * runtime 层硬砍 2000 字符，**不出声、不留路径**。它违反规格 7.5，
 * 而且与 Task 3.1 自相矛盾——界面层认真做了「还有 N 行」的出声，
 * 而更早的 runtime 层已经把内容砍掉了。**界面折叠里那个「全文」本身就是残缺品。**
 *
 * ## 双份的含义
 *
 * ```
 * 完整输出  →  写盘（<sessionDir>/tool-output/），用户可取回
 * 摘要      →  头 + 尾，进事件流
 * 字节数    →  真数，供界面说「还有多少」
 * ```
 *
 * **模型侧的上下文预算不归我们管**——
 * 那是 pi 的职责（它对 bash 已有 `fullOutputPath`），我们不越界重做一套。
 */
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

/**
 * 进事件流的字节上界。
 *
 * 16 KiB：够看清一次 `ls` 或一段编译错误，又不至于让一次 `cat` 大文件
 * 把整条事件流撑爆。**它是传输预算，不是显示偏好**——界面自己还会再折叠。
 */
export const TOOL_OUTPUT_BUDGET = 16 * 1024

export interface BudgetedOutput {
  /** 进事件流的正文。截断时是「头 + 说明 + 尾」 */
  text: string
  truncated: boolean
  /** **原始**字节数，不是截断后的。界面靠它说真话 */
  bytes: number
  /** 全文落盘位置。写盘失败时缺省——**那时更要在正文里说清楚** */
  fullOutputPath?: string
}

export interface BudgetOptions {
  /** 每会话隔离目录。沿用 pi 的 sessionDir，不新造顶层目录 */
  sessionDir: string
  toolName: string
  /** 覆盖上界，测试用 */
  budget?: number
  /** 可注入的时间戳，让文件名可预测。生产走 `Date.now()` */
  now?: () => number
}

/** 文件名里不能有路径分隔符。**MCP 工具名可能长成 `mcp/fs/read`** */
const safeName = (name: string) => name.replace(/[/\\:]/g, "_")

/**
 * 按字节预算截断，并把全文写盘。
 *
 * **写盘失败不连累主流程**：拿不到全文时返回没有路径的结果，
 * 但正文里仍然说明省略了多少——**丢内容而不出声是最坏的一种**。
 */
export function budgetToolResult(text: string, opts: BudgetOptions): BudgetedOutput {
  const bytes = Buffer.byteLength(text, "utf8")
  const budget = opts.budget ?? TOOL_OUTPUT_BUDGET
  if (bytes <= budget) return { text, truncated: false, bytes }

  const fullOutputPath = spill(text, opts)
  const omitted = bytes - budget

  // 头尾各一半。**尾巴必须留**——错误信息、退出码、最后一行的结论都在那里，
  // 只留头等于把最有用的部分砍掉
  const half = Math.floor(budget / 2)
  const head = edgeBytes(text, "head", half)
  const tail = edgeBytes(text, "tail", half)

  const marker = fullOutputPath
    ? `\n\n[… 省略约 ${omitted} 字节。完整输出已保存：${fullOutputPath} —— 用 read/grep 取窄范围，不要整份读回 …]\n\n`
    : `\n\n[… 省略约 ${omitted} 字节，且**未能写盘保存**。完整内容已丢失——请缩小范围或加过滤条件重跑 …]\n\n`

  return { text: head + marker + tail, truncated: true, bytes, ...(fullOutputPath ? { fullOutputPath } : {}) }
}

/**
 * **给模型看的那一份**按字节截（2026-09-27，上下文用量与压缩 spec §1 g / D6）。
 *
 * 与 `budgetToolResult` 不是一回事：那个管进事件流的一份、全文写盘；这个管**模型读的**一份，**不写盘**——
 * `run_code` 的输出来自内核，变量还在内核里，想看全的办法是在内核里取窄（`df.head()`、切片），
 * 而不是去读一个本机文件（远端会话的模型读不到本机路径）。头尾各一半，中间一行说省了多少、怎么取窄。
 */
export function 截给模型(text: string, budget: number, 怎么取窄: string): { text: string; truncated: boolean; bytes: number } {
  const bytes = Buffer.byteLength(text, "utf8")
  if (bytes <= budget) return { text, truncated: false, bytes }
  const half = Math.floor(budget / 2)
  const head = edgeBytes(text, "head", half)
  const tail = edgeBytes(text, "tail", half)
  return {
    text: `${head}\n\n[… 省略约 ${bytes - budget} 字节（共 ${bytes} 字节）。${怎么取窄} …]\n\n${tail}`,
    truncated: true,
    bytes,
  }
}

/** 写全文。失败返回 undefined —— 调用方负责在正文里说明 */
function spill(text: string, opts: BudgetOptions): string | undefined {
  try {
    const dir = join(opts.sessionDir, "tool-output")
    mkdirSync(dir, { recursive: true })
    const stamp = (opts.now ?? Date.now)()
    const path = join(dir, `${safeName(opts.toolName)}-${stamp}.txt`)
    writeFileSync(path, text, "utf8")
    return path
  } catch {
    return undefined
  }
}

/**
 * 按**字节**取一段，且不切断多字节字符。
 *
 * 直接用 `String.slice` 是按 UTF-16 码元切的，对中文会算错长度；
 * 直接切 Buffer 又会把一个汉字劈成两半、渲染成乱码。
 */
function edgeBytes(text: string, edge: "head" | "tail", limit: number): string {
  if (limit <= 0) return ""
  // 每个 UTF-16 码元至少对应一个字节，多取一个码元保护代理对。
  const tail = edge === "tail"
  const buf = Buffer.from(tail ? text.slice(-(limit + 1)) : text.slice(0, limit + 1), "utf8")
  let start = tail ? Math.max(0, buf.length - limit) : 0
  let end = tail ? buf.length : Math.min(limit, buf.length)
  while (start < end && (buf[start]! & 0xc0) === 0x80) start++
  while (end > start && end < buf.length && (buf[end]! & 0xc0) === 0x80) end--
  return buf.toString("utf8", start, end)
}
