/**
 * 对话里的本轮生成文件清单（spec 2026-08-26-产物 §4）。
 *
 * **按提问分段，不按模型消息**：一段 = 上一条 user turn（不含）到下一条 user turn（不含）
 * 或转录末尾。一次提问往往是「想→写→跑命令→回话→再改→再回话」好几条模型消息——转录里
 * 一条模型消息就是一条 agent turn item。产物条只挂在**这一段里最后一条 agent turn**底下，
 * 段内其余 agent 消息一律 `{kind:"none"}`：中间那条消息不画。
 * 最后一条 agent turn 名下要认领的，是**整段**里的所有工具调用（在它之前的、也包括在它
 * 之后的——工具在后面出现，是模型调完工具就出错、再没开口，这些工具仍然属于这次提问）。
 * 产物按 `bornToolCallId` 对到这些工具调用（转录里 tool item 的 id 就是 pi 的 toolCallId）。
 * 三态分得开：正常 / 未知 / 混合；确认没新建也没修改**不画**。
 *
 * 2026-08-26 首用踩过：按「轮」（上一条 turn 到这条 agent turn 之间）分反而会把 chips
 * 画在一段问答中间那条消息上，最后一条回复空着——「聊天窗口里面没有」。
 *
 * **老 run 没有 `toolCallId`**（v16 之前，账本还没记这一列）：这类产物既对不到任何
 * 一次工具调用，也就没法挂到某一条 agent 回复上——本组件对它们保持沉默，
 * 是设计如此，不是遗漏。它们只在坞「产物」格的会话级清单里露面（Task 11/12）。
 */
import type { OpenArtifact } from "./artifact-list.js"
import { useChatResultFile } from "./chat-result-files.js"
import { ResultPreviews, ResultThumbnail, type ChatResultFile, type LoadThumb } from "./result-previews.js"
import { fileRef, representativeFigures, type ResultFileRef } from "./result-model.js"
import { useContext, useState } from "react"
import type { TranscriptItem } from "../protocol/index.js"
import type { ArtifactList } from "./state/catalog.js"
import type { TurnChange } from "../protocol/entities.js"
import { ChangedFile, ChangeTotals, type TurnReview } from "./turn-changes.js"
import { ResultFile } from "./result-file.js"
import { 下拉图标, 文件夹图标 } from "./icons.js"
import { Button } from "./primitives.js"
import { t, tf } from "./i18n/index.js"

export type 轮产物 =
  | { kind: "none" }
  /** `load_failed`：清单没取到（网络 / 后端错），与「探针没跑」是两回事——不能落成 none（审查 B） */
  | { kind: "unknown"; reason: "invisible_agent" | "not_observed" | "load_failed"; error?: string }
  | { kind: "some"; artifacts: ResultFileRef[]; unknownCount: number; changes?: TurnChange[] }

/** `endIndex`：调用方在 `items.map` 里已经知道下标时传进来，省一次 `findIndex`；给错了（那一格不是这条 turn）就回退去找 */
export function 本轮产物(items: readonly TranscriptItem[], agentTurnId: string, list: ArtifactList, sessionKind: string, endIndex?: number): 轮产物 {
  // pty / cli 的工具不经我们的包装器，看不见；acp 借手时走我们的工具，按账本算
  if (sessionKind === "pty" || sessionKind === "cli") return { kind: "unknown", reason: "invisible_agent" }
  // 清单取失败时 `sync.ts` 落的是空清单 + error：空清单是「确认没有」，这里不能照它算成 none
  if (list.error !== undefined) return { kind: "unknown", reason: "load_failed", error: list.error }
  // `endIndex` 只用来省一次 findIndex 定位这条 agent turn；段的扫描本来就是线性的，没有对应的优化可省
  const idx = endIndex !== undefined && items[endIndex]?.id === agentTurnId ? endIndex : items.findIndex((i) => i.id === agentTurnId)
  if (idx < 0) return { kind: "none" }

  // 段边界：上一条 user turn（不含）到下一条 user turn（不含）或数组末尾
  let segStart = -1
  for (let i = idx - 1; i >= 0; i--) {
    const it = items[i]!
    if (it.type === "turn" && it.who === "user") {
      segStart = i
      break
    }
  }
  let segEnd = items.length
  for (let i = idx + 1; i < items.length; i++) {
    const it = items[i]!
    if (it.type === "turn" && it.who === "user") {
      segEnd = i
      break
    }
  }

  // 段内只有最后一条 agent turn 挂产物条；其余 agent 消息（哪怕自己也叫了工具）一律 none，工具算给最后一条
  let lastAgentIdx = -1
  for (let i = segEnd - 1; i > segStart; i--) {
    const it = items[i]!
    if (it.type === "turn" && it.who === "agent") {
      lastAgentIdx = i
      break
    }
  }
  if (lastAgentIdx !== idx) return { kind: "none" }

  const 本轮工具 = new Set<string>()
  for (let i = segStart + 1; i < segEnd; i++) {
    const it = items[i]!
    if (it.type === "tool") 本轮工具.add(it.id)
  }
  if (本轮工具.size === 0) return { kind: "none" }
  const artifacts = list.artifacts.filter((a) => a.bornToolCallId && 本轮工具.has(a.bornToolCallId))
  // Only link verified step outputs to the tool which produced them. A route
  // entry or a Markdown reference alone is not evidence of a new file.
  const known = new Set(artifacts.map(a=>a.path))
  const outputs = list.analysisSteps?.flatMap(step => {
    // The anchor preserves a step's position, but only the latest call owns its outputs.
    const producer = step.latestTool ?? step.tool
    return producer && 本轮工具.has(producer) ? step.outputs : []
  }) ?? []
  const files: ResultFileRef[] = [...artifacts]
  for (const path of outputs) if (!known.has(path)) {
    files.push(list.observedArtifacts?.find(o=>o.path===path) ?? fileRef(path))
    known.add(path)
  }
  const unknownCount = list.unknown.filter((u) => u.toolCallId && 本轮工具.has(u.toolCallId)).length
  const changes = list.changes?.filter(file => 本轮工具.has(file.toolCallId))
  if (changes?.length) {
    // 同一轮先删再建也可能记成新建。若开头和结尾都有版本，按修改展示一次。
    const modified = new Set(changes.map(file => file.path))
    return { kind: "some", artifacts: files.filter(a => !modified.has(a.path)), changes, unknownCount }
  }
  if (files.length === 0 && unknownCount === 0) return { kind: "none" }
  /**
   * **没有产物但有「不知道」，就是 unknown**——不再要求 `unknownCount === 本轮工具.size`。
   * `list.unknown` 只收账本上 `filesCreated` 缺省的那几次；不在内置白名单、也没套溯源的
   * 工具（子 agent 等）本来就对不上任何 unknown 条目，于是 `本轮工具.size` 与匹配上的
   * unknownCount 凑不齐是正常的——用旧判据会漏判，把「其实不知道」误判成 `some` 里的
   * `unknownCount`，最坏还会画出 `GENERATED · 0`。
   */
  if (files.length === 0) return { kind: "unknown", reason: "not_observed" }
  return { kind: "some", artifacts:files, unknownCount }
}

const 折叠阈值 = 4

/** 按协议里的文件种类汇总。行尾单独显示实际后缀，避免把 XLSX、TSV 等都写成 CSV。 */
function 分类摘要(artifacts: ResultFileRef[]) {
  const counts = new Map<string, number>()
  for (const { kind } of artifacts) {
    const label = kind === "image" ? t("图片")
      : kind === "table" ? t("表格")
      : kind === "code" || kind === "shell" || kind === "notebook" ? t("代码")
      : kind === "markdown" || kind === "pdf" || kind === "text" ? t("文档")
      : t("其他文件")
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return counts.size > 1 ? Array.from(counts, ([label, count]) => `${label} ${count}`).join(" · ") : null
}

function GeneratedFigure({ file, load, onOpen, listed }: {
  file: ChatResultFile; load: LoadThumb; onOpen: (path: string) => void; listed: boolean
}) {
  const actions = useChatResultFile(file.path)
  return <div className="generated-figure">
    <Button variant="ghost" size="inline" {...actions?.handlers}
      aria-label={tf("预览图片 {0}", file.path)} onClick={() => onOpen(file.recordedPath ?? file.path)}>
      <ResultThumbnail path={file.path} load={load} />
      <span className="name" title={file.path}>{file.path.split("/").pop()}</span>
    </Button>
    {!listed && actions?.controls}
  </div>
}

function GeneratedChip({ a, onOpen }: { a: ChatResultFile; onOpen: (path: string) => void }) {
  const name = a.path.split(/[\\/]/).pop() ?? a.path
  const format = name.match(/^.+\.([a-z0-9]{1,10})$/i)?.[1]?.toUpperCase()
  return (
    <ResultFile path={a.path} kind={a.kind} label={tf("打开产物 {0}", a.path)}
      disabled={a.exists === false} onOpen={() => onOpen(a.recordedPath ?? a.path)}>
      {a.exists === false ? <span className="caveat">{t("已不存在")}</span>
        : format ? <span className="generated-format">{format}</span> : null}
    </ResultFile>
  )
}

export function GeneratedStrip({ 产物, onOpen, review }: { review?: TurnReview | undefined; 产物: 轮产物; onOpen: OpenArtifact }) {
  const previews = useContext(ResultPreviews)
  const [expanded, setExpanded] = useState(false)
  if (产物.kind === "none") return null
  if (产物.kind === "unknown") {
    return (
      <p className="generated-strip unknown" role="note">
        <span className="label">{t("本轮产出未知")}</span>
        <span className="caveat">
          {产物.reason === "invisible_agent"
            ? t("外部 CLI 的文件操作不可见")
            : 产物.reason === "load_failed"
              ? `${t("产物清单没取到")}${产物.error ? `：${产物.error}` : ""}`
              : t("远端会话或非 git 工作区，探针没跑")}
        </span>
      </p>
    )
  }
  const { unknownCount } = 产物
  const artifacts: ChatResultFile[] = previews?.display ? 产物.artifacts.map(previews.display) : 产物.artifacts
  const edits = review ? 产物.changes ?? [] : []
  const count = artifacts.length + edits.length
  if (!count) return null
  const mixed = artifacts.length > 0 && edits.length > 0
  const label = mixed ? t("本轮文件") : edits.length ? t("本轮修改的文件") : t("本轮生成的文件")
  const title = mixed ? tf("本轮 {0} 个文件", count)
    : edits.length ? (count === 1 ? t("已修改 1 个文件") : tf("已修改 {0} 个文件", count))
    : count === 1 ? t("已生成 1 个文件") : tf("已生成 {0} 个文件", count)
  const figures = previews ? representativeFigures<ChatResultFile>([...artifacts, ...edits.filter(e=>e.stats.kind==="image").map(e=>fileRef(e.path))]) : []
  const compact = figures.length > 0 && edits.length === 0 && !previews?.open
  const summary = !edits.length && 分类摘要(artifacts)
  // 两类都有时，前四行给修改留两个位置。展开后前面几行保持原位。
  const first = 折叠阈值 - Math.min(2, edits.length)
  const rows = mixed ? [...artifacts.slice(0, first), ...edits, ...artifacts.slice(first)] : edits.length ? edits : artifacts
  // The header opens the entire turn, including rows hidden by the four-file limit.
  const openTurn = (path = "") => onOpen(path, {
    paths: rows.map(file => "stats" in file ? file.path : file.recordedPath ?? file.path),
    unknownCount,
  })
  const visibleRows = expanded ? rows : compact ? [] : rows.slice(0, 折叠阈值)
  const listed = new Set(visibleRows.map(file => file.path))
  return (
    <div className="generated-strip generated-card" role="group" aria-label={label}>
      <div className="generated-head">
        <文件夹图标 />
        <div className="generated-overview">
          <strong>{title}</strong>
          {summary ? <span className="generated-summary">{summary}</span> : null}
          {edits.length > 0 ? <div className="generated-changes">
            {mixed ? <span>{tf("新建 {0} · 修改 {1}", artifacts.length, edits.length)}</span> : null}
            <ChangeTotals files={edits} />
          </div> : null}
          {unknownCount > 0 ? <span className="caveat">{tf("另有 {0} 次运行产出未知", unknownCount)}</span> : null}
        </div>
        {artifacts.some(a => a.exists !== false) &&
          <Button variant="text" size="inline" onClick={() => openTurn()}>{t("查看产物")}</Button>}
      </div>
      {previews && !previews.open && figures.length>0 && <div className="result-strip" data-count={figures.length}>
        {figures.map(file => <GeneratedFigure key={file.path} file={file} load={previews.load} onOpen={openTurn} listed={listed.has(file.path)} />)}
      </div>}
      {visibleRows.length > 0 && <ul className="generated-chips">
        {visibleRows.map(file => {
          if ("stats" in file) return review && <ChangedFile key={file.path} file={file} review={review} />
          return <GeneratedChip key={file.path} a={file} onOpen={openTurn} />
        })}
      </ul>}
      {(compact ? count > 1 : count > 折叠阈值) ? (
        <Button variant="ghost" size="default" className="generated-toggle"
          aria-label={expanded ? t("收起文件列表") : t("展开文件列表")}
          aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
          {expanded ? t("收起") : tf("全部 {0} 个文件", count)}
          <下拉图标 />
        </Button>
      ) : null}
    </div>
  )
}
