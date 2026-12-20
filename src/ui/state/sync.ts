import { $botSession, resyncBot } from "./bots.js"
import { 标记待回答 } from "./catalog.js"
/**
 * 把后端的真相同步进缓存。
 *
 * **这一层存在的理由**：搬变量不等于搬职责。
 * 状态挪进 atom 之后，`App.tsx` 里仍然坐着七个 effect，每一个都知道
 * 「该调哪个协议操作、把结果塞进哪个 atom、失败了怎么办」——
 * 那些知识属于状态层，不属于一个负责布局的组件。
 *
 * Hermes 的说法是：*"**Colocated action modules over god hooks.** A hook owns
 * one narrow job."* 这里每个导出都只干一件事，且都自带世代守卫与出声。
 *
 * 组件那边于是只剩「什么时候调」，不再关心「怎么调」。
 */
import type {
  ProjectSummary,
  ProvenanceLink,
  RemoteConnection,
  TaskSummary,
  RunSummary,
  SessionSnapshot,
  SessionSummary,
} from "../../protocol/index.js"
import { 是子转录id } from "../../protocol/index.js"
import { WorkbenchClientError, type WorkbenchClient } from "../client.js"
import { note } from "./connection.js"
import { guard } from "./guard.js"
import { applySnapshot } from "./transcript.js"
import {
  setArtifacts,
  setConnections,
  setTasks,
  setCredentials,
  setProjects,
  setProvenance,
  setRunDetail,
  setRuns,
  setSessions,
  sessionTitleSnapshotMerger,
  setTempSessions,
  setProviders,
  sessionModelSnapshotWriter,
  setContextUsage,
  标记待批准,
  type ArtifactList,
  type CredentialState,
  type Providers,
  type RunDetail,
} from "./catalog.js"
import { $activeSessionId } from "./view.js"
import { $侧边会话id, $侧边团队, 侧槽 } from "./side-chat.js"
import { 子槽, $子agent信息, $子转录id } from "./subagent-view.js"
import { beginSessionRecovery } from "./session-recovery.js"
import { sessionStateSnapshotWriter } from "./catalog.js"

/**
 * 失败一律出声（规格 7.5）。
 *
 * **宁可多一条提示，也不要让界面默默停在旧数据上**——
 * 停在旧数据上的界面看起来完全正常，那才是最难查的一种坏。
 */
export function fail(e: unknown): void {
  note(e instanceof WorkbenchClientError ? e.message : String(e))
}

// Push notifications and the mutation's own refresh can overlap. Let a caller
// use its result unless a newer snapshot has already been applied.
function orderedSnapshots<T>(apply: (value: T) => void) {
  let issued = 0, applied = 0
  return (pending: Promise<T>, merge?: (snapshot: T) => T): Promise<void> => {
    const id = ++issued
    return pending.then(value => {
      if (id < applied) return
      applied = id
      // Merge in the same callback as the write. A second promise hop lets
      // tasks render a temporary row before their session summary arrives.
      apply(merge ? merge(value) : value)
    }).catch(error => { if (id >= applied) fail(error) })
  }
}
const refreshTempSessions = orderedSnapshots<SessionSummary[]>(setTempSessions)
const refreshConnections = orderedSnapshots<RemoteConnection[]>(setConnections)

/** 临时会话：**跨项目的一问**，见 `listTemporarySessions` 的说明 */
export const loadTempSessions = (c: WorkbenchClient): Promise<void> => {
  const merge = sessionTitleSnapshotMerger<SessionSummary>()
  return refreshTempSessions(c.get<SessionSummary[]>("listTemporarySessions"), merge)
}

/**
 * 远端连接名单（②-B · R3）。
 *
 * **失败要出声**：一份取不回来的名单与一份空名单在界面上长得一样，
 * 而后者会被读成「你还没加过服务器」。
 */
export const loadConnections = (c: WorkbenchClient): Promise<void> =>
  refreshConnections(c.get<RemoteConnection[]>("listConnections"))

/**
 * 任务列表（T2）。**失败要出声**：取不回来的列表与空列表在界面上长得一样，
 * 而后者会被读成「你还没建过任务」。
 */
export const loadTasks = (c: WorkbenchClient): Promise<void> => {
  const merge = sessionTitleSnapshotMerger<TaskSummary>()
  return c.get<TaskSummary[]>("listTasks").then(v => { setTasks(merge(v)) }).catch(fail)
}

export const loadProjects = (c: WorkbenchClient): Promise<void> =>
  c.get<ProjectSummary[]>("listProjects").then((v) => {
      setProjects(v)
    })
    .catch(fail)

/**
 * **`verified: false` 就过几秒再问。** 有加密文件时，后端在钥匙串预热（首帧后 5 秒）之前答不出哪些 key 解得开——
 * 那时 `configured` 是按文件里有没有键答的，`broken` 是空的。预热完没有人来推（凭证没有事件流），所以这边追问；
 * 有界：最多追 10 次（30 秒），之后就当它核验不了了，别无限打 IPC。
 *
 * **预算按轮算，不按整个进程算**（审查 2026-09-01）。四处调用点（启动、存 key、删 key、打开设置）各自是新的一轮：
 * 之前的计数器是进程级一份，启动那轮把 10 次用光之后，用户再打开设置看到的永远是预热前的答案——
 * 界面看着完全正常，那是最难查的一种坏。同一个理由下的另外两条：
 * - **同时只留一条链**：两问同时在飞时各排各的定时器，两条链分一份预算，30 秒窗口塌成 15 秒。
 *   新的一轮开始就把旧轮的定时器清掉，旧轮迟到的答案也不再排追问（世代比对）。
 * - **追问途中抖一次不死**：`.catch(fail)` 一句就把整轮杀了，而屏上还是预热前的答案。失败照样出声，
 *   但吃着这一轮的预算接着追。**第一问就失败的不重试**——屏上没有临时答案要换，出声就够了，再试就是反复报错。
 */
const 核验追问 = { 上限: 10, 间隔ms: 3_000 }
const 追问状态: { 世代: number; 次数: number; 定时器: ReturnType<typeof setTimeout> | undefined } = {
  世代: 0,
  次数: 0,
  定时器: undefined,
}
export const loadCredentials = (c: WorkbenchClient): Promise<void> => {
  停掉核验追问()
  return 问一次凭证(c, ++追问状态.世代)
}
/** 测试与 `resetAllState` 用：清掉挂着的定时器，让在飞的答案作废，下一问从零起算 */
export function 停掉核验追问(): void {
  clearTimeout(追问状态.定时器)
  追问状态.定时器 = undefined
  追问状态.次数 = 0
  追问状态.世代 += 1
}
function 问一次凭证(c: WorkbenchClient, 世代: number): Promise<void> {
  return c
    .get<CredentialState>("listCredentials")
    .then((v) => {
      // 旧轮迟到的答案整个作废，不只是不排追问（2026-09-01 终审抓的）：启动那轮（预热前）还在飞、用户打开设置，
      // 新轮先答回核验过的并画对了，旧轮慢半拍的 `verified:false` 落地一盖，而它排追问时世代对不上直接返回——
      // 屏上就永远停在预热前的答案。`resetAllState` 里的 `停掉核验追问()` 也靠这一句才真的停得住
      if (世代 !== 追问状态.世代) return
      setCredentials(v)
      if (v.verified === false) 再问凭证(c, 世代)
    })
    .catch((e: unknown) => {
      // 作废的一轮失败了也不出声：新的一轮在飞，它会自己说
      if (世代 !== 追问状态.世代) return
      fail(e)
      if (追问状态.次数 > 0) 再问凭证(c, 世代)
    })
}
function 再问凭证(c: WorkbenchClient, 世代: number): void {
  // 更新的一轮已经开始：旧轮的答案用着，但追问由新轮排
  if (世代 !== 追问状态.世代) return
  if (追问状态.次数 >= 核验追问.上限) return
  追问状态.次数 += 1
  clearTimeout(追问状态.定时器)
  追问状态.定时器 = setTimeout(() => {
    追问状态.定时器 = undefined
    void 问一次凭证(c, 世代)
  }, 核验追问.间隔ms)
}

export const loadContextUsage = async (
  c: WorkbenchClient,
  sessionId: string | undefined,
): Promise<void> => {
  // 没有会话就把它清掉。**留着上一个会话的数字是最坏的一种**——
  // 它看起来是真的
  if (!sessionId) return setContextUsage(undefined)
  const applyModel = sessionModelSnapshotWriter(sessionId)
  await c
    .get<import("../panels.js").ContextUsage>("getContextUsage", { sessionId })
    // 身份守卫(审查 debug I3):快点两会话时,A 的用量回来晚了不许写进 B 的面板。
    // 与 resyncSession 同一道防线——比对这条响应属于的会话是否还是当前活跃的那个。
    .then((v) => {
      if (sessionId !== $activeSessionId.get()) return
      if (applyModel(v)) setContextUsage(v)
    })
    .catch(fail)
}

let providerCatalogGeneration = 0
export const loadProviders = (c: WorkbenchClient): Promise<void> => {
  const generation = ++providerCatalogGeneration
  return c.get<Providers>("getProviders")
    .then(value => { if (generation === providerCatalogGeneration) setProviders(value) })
    .catch(error => { if (generation === providerCatalogGeneration) fail(error) })
}

export const loadSessions = (c: WorkbenchClient, projectId: string): Promise<void> => {
  const merge = sessionTitleSnapshotMerger<SessionSummary>()
  return c.get<SessionSummary[]>("listSessions", { projectId }).then(v => { setSessions(merge(v)) }).catch(fail)
}

/**
 * @param sessionId 给了就只取**这段会话**的 Run（2026-08-20，作者定的：
 *   概览「应该是针对单一一个会话的，而不是全部的概览」）。协议与后端
 *   一直支持这个参数，只是界面从没传过。不给 = 项目全量（没选会话时
 *   审阅那一格还要用）。
 */
export const loadRuns = (c: WorkbenchClient, projectId: string, sessionId?: string): Promise<void> =>
  c.get<RunSummary[]>("listRuns", { projectId, ...(sessionId ? { sessionId } : {}) }).then((v) => {
      // 身份守卫(I3):按会话取的账本,回来晚了不许覆盖已切走的会话。
      // sessionId 缺省 = 项目全量(审阅那格用),没有会话可比,照旧应用。
      if (sessionId && sessionId !== $activeSessionId.get()) return
      setRuns(v)
    })
    .catch(fail)

/**
 * 当前会话的产物（spec 2026-08-26-产物）。没有会话就清空，不发请求。
 */
let artifactLoadGeneration=0
export const loadArtifacts = (c: WorkbenchClient, sessionId: string | undefined): Promise<void> => {
  const generation=++artifactLoadGeneration
  if (!sessionId) {
    setArtifacts(undefined)
    return Promise.resolve()
  }
  return c
    .get<ArtifactList>("listArtifacts", { sessionId })
    .then((v) => {
      // 身份守卫：回来晚了不许覆盖已切走的会话
      if (generation!==artifactLoadGeneration||sessionId !== $activeSessionId.get()) return
      setArtifacts(v)
    })
    .catch((e: unknown) => {
      fail(e)
      // **失败也要落成一个状态**：留着 undefined 面板会一直转圈，那是把「取不到」说成「还在取」
      if (generation!==artifactLoadGeneration||sessionId !== $activeSessionId.get()) return
      setArtifacts({ artifacts: [], unknown: [], error: e instanceof Error ? e.message : String(e) })
    })
}

/**
 * 取一次全量快照并同步 revision。跳号自愈与切会话都走这里。
 *
 * **两道防线**：世代守卫挡住「用户已经切走了」，会话 id 比对挡住
 * 「这条响应属于另一个会话」。少任何一道都会让旧内容倒灌进新会话。
 */
export function resyncSession(c: WorkbenchClient, sessionId: string): Promise<void> {
  if (sessionId === $botSession.get()?.sessionId) return resyncBot(c, sessionId)
  // 子转录跳了号（2026-09-27）：它不是一段会话，走自己的那条
  if (是子转录id(sessionId)) return resyncSubagent(c, sessionId)
  // 坞里那段跳了号（侧边对话，2026-09-24）：快照灌进侧槽，**不领 `guard()` 的号**——理由见 `resyncSide`
  if (sessionId === $侧边会话id.get() && sessionId !== $activeSessionId.get()) return resyncSide(c, sessionId)
  const g = guard()
  const finishRecovery = beginSessionRecovery(sessionId)
  const applyState = sessionStateSnapshotWriter(sessionId)
  return c
    .get<SessionSnapshot>("subscribeSession", { sessionId })
    .then((snap) => {
      finishRecovery()
      if (g.stale() || snap.sessionId !== sessionId || snap.sessionId !== $activeSessionId.get()) return
      if (snap.state) applyState(snap.state)
      /**
       * **初次订阅这一路也要带上「当前是什么」**（A3，2026-08-16 补）。
       *
       * 会话开关与待答的权限是在**开会话那一刻**就有的，
       * 而实时更新那一路只送「后来发生了什么」。只改那一路的话，
       * 症状是**界面上那颗按钮根本不出现**，而运行时与中枢的判据全绿。
       *
       * 同一个缺口今天在三处各犯了一次（运行时的 attach、中枢的推送、这里）——
       * **凡是「当前是什么」的东西，每一条路都要补一次**。
       */
      applySnapshot({
        items: snap.items,
        terminal: snap.terminal,
        trimmed: snap.terminalTrimmed,
        kernelInstanceId: snap.kernelInstanceId,
        configOptions: snap.configOptions,
        pendingPermission: snap.pendingPermission,
        team: snap.team,
        // 内核状态（笔记本，2026-08-26）：重连也要带上「当前是什么」，同一条缝——
        // 与上面 kernelInstanceId 那条注释是同一个洞：只在实时更新那一路灌的话，
        // 跳号自愈 / 切会话重订阅回来的这一刻，坞会先说「没有内核」，等下一条 kernels 更新才补上
        kernels: snap.kernels,
        // 待发单（2026-09-23）：切回来 / 跳号自愈时，还排着的那几句也要在
        progress: snap.progress,
        queued: snap.queued,
      })
      标记待批准(sessionId, Boolean(snap.pendingPermission))
      标记待回答(sessionId, snap.items.some((x) => x.type === "question" && x.state === "pending"))
      c.expectRevision(sessionId, snap.revision)
    })
    .catch((e: unknown) => {
      finishRecovery(e instanceof Error ? e.message : String(e))
      if (!g.stale() && sessionId === $activeSessionId.get()) fail(e)
    })
}

/**
 * 坞里那段（侧边对话，2026-09-24）取一次全量快照灌进侧槽，并同步 revision。挂上与跳号自愈都走这里。
 *
 * **自己的世代，不借 `guard()` 那个**——与 `loadRunDetail` 同一个理由：`guard()` 是全局一份，
 * 这里领一个号就把主区正在飞的 `resyncSession` 判成了过时，主区那整份快照会被静静丢掉。
 *
 * **两道防线**，与主区那条同构：世代挡住「后来又问过一次」，id 比对挡住「坞里已经换了一段 / 拿下了 /
 * 它已经成了主区那段」——换过之后上一段的快照晚到，灌进侧槽就是一段对话顶着另一段的位置。
 */
export function resyncSide(c: WorkbenchClient, sessionId: string): Promise<void> {
  const 我的 = ++侧边世代
  const 作废 = () => 我的 !== 侧边世代 || sessionId !== $侧边会话id.get() || sessionId === $activeSessionId.get()
  const finishRecovery = beginSessionRecovery(sessionId)
  const applyState = sessionStateSnapshotWriter(sessionId)
  return c
    .get<SessionSnapshot>("subscribeSession", { sessionId })
    .then((snap) => {
      finishRecovery()
      if (作废() || snap.sessionId !== sessionId) return
      if (snap.state) applyState(snap.state)
      // 「当前是什么」的那几样（权限卡、开关、待发单）同样要带上——理由见 `resyncSession` 里 A3 那段
      侧槽.applySnapshot({
        items: snap.items,
        pendingPermission: snap.pendingPermission,
        configOptions: snap.configOptions,
        progress: snap.progress,
        queued: snap.queued,
      })
      标记待批准(sessionId, Boolean(snap.pendingPermission))
      标记待回答(sessionId, snap.items.some((x) => x.type === "question" && x.state === "pending"))
      // 它的团队（2026-09-29）：坞里点团队 chip 要看的是这一份，不是主区那段的
      $侧边团队.set(snap.team)
      c.expectRevision(sessionId, snap.revision)
    })
    .catch((e: unknown) => {
      finishRecovery(e instanceof Error ? e.message : String(e))
      // 已经不是坞里那段了（例如后端答了 `sideGone`、界面刚把它拿下）：那是一次作废的请求，不出声——
      // 拿下那边已经说过一句了，这里再报一条「没有这个会话」只是噪音
      if (sessionId !== $侧边会话id.get()) return
      if (真没了(e)) return
      fail(e)
    })
}
/**
 * 坞里那段订阅失败时，**只有「这段会话真的没了」才不出声**（Task 6 审查 I1）——那是 `sideGone` 的形状：
 * 配对那一发（`setSideSession`）会回 `sideGone`，由它拿下并说一句，这里再报就是同一件事说两遍。
 *
 * **不能凭 `not_found` 一个码就不出声**：后端把**续接失败**（服务器连不上、这类会话续不了）也报成
 * `not_found`，消息里写真原因——而那时会话记录还在，`setSideSession` 不会回 `sideGone`。
 * 上一版在这里把两者一起吞了，坞里就是一段头在、转录空白、一句话都没有；同一段放到主区会照实报。
 *
 * 判据是后端挂的结构化信号 `details.gone === true`（Task 6 复审 F1）：`subscribeSession` 只在**压根没有这段记录**时挂它，
 * 与 `setSideSession` 判 `sideGone` 用同一个判据（`!sessions.get(id)`）。此前认的是错误文本「没有记录可订阅」
 * 加界面会话单——措辞一改就悄悄失效，会话单在启动时又可能还是空的。
 */
function 真没了(e: unknown): boolean {
  if (!(e instanceof WorkbenchClientError) || e.code !== "not_found") return false
  const d = e.details
  return typeof d === "object" && d !== null && (d as { gone?: unknown }).gone === true
}
let 侧边世代 = 0

/** 子转录那一世代（2026-09-27）：换看另一个子 agent 时，上一个飞在路上的快照作废 */
let 子世代 = 0

/**
 * 取一段子转录的快照灌进子槽（2026-09-27）。首次打开与跳号重取都走它。**不领 `guard()` 的号**——
 * 与 `resyncSide` 同一个理由：那是主区切会话的作废机制，坞里这一格换人不该作废主区的请求。
 */
export function resyncSubagent(c: WorkbenchClient, id: string): Promise<void> {
  const 我的 = ++子世代
  return c
    .get<SessionSnapshot>("openSubagent", { transcriptId: id })
    .then((snap) => {
      if (我的 !== 子世代 || id !== $子转录id.get()) return
      子槽.applySnapshot({ items: snap.items })
      $子agent信息.set(snap.subagent)
      c.expectRevision(id, snap.revision)
    })
    .catch((e: unknown) => {
      // 已经换看别的了：作废的请求不出声
      if (id !== $子转录id.get()) return
      fail(e)
    })
}

/**
 * 最新 Run 的详情与溯源。**产出与成本只有 `getRun` 带得来**——`listRuns` 只给摘要。
 *
 * 溯源取不到**不是错误**，是「不知道」：静静留空即可，面板自己会说「无溯源记录」。
 * 这与「取数失败」是两件事，混为一谈会让用户以为系统坏了。
 */
export function loadRunDetail(c: WorkbenchClient, runId: string | undefined): void {
  setRunDetail(undefined)
  setProvenance(undefined)
  if (!runId) return
  /**
   * **自己的世代，不借 `guard()` 那个**（2026-08-22 抓的）。
   * `guard()` 的计数器是全局一份：这里领一个新号，就把正在飞的 `resyncSession` 判成了过时——
   * 切会话时恰好有一条 Run 详情在取，整份快照（含会话开关）就被静静丢掉。
   * 症状是「同一段会话，第一次点开没有权限那颗，切走再回来就有」。
   * 两个互不相干的请求不该共用一个「谁更新」的判据。
   */
  const 我的 = ++运行详情世代
  const 过时 = () => 我的 !== 运行详情世代
  c.get<RunDetail>("getRun", { runId })
    .then((r) => {
      if (!过时()) setRunDetail(r)
    })
    .catch(fail)
  c.get<ProvenanceLink>("getProvenance", { resourceId: runId })
    .then((p) => {
      if (!过时()) setProvenance(p)
    })
    .catch(() => {})
}
let 运行详情世代 = 0
