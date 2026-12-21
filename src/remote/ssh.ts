import { Readable, Writable } from 'node:stream'
/**
 * 远端执行器（②-B · R1）。
 *
 * 作者：*「我的本地是一个 dawn agent，我想通过 ssh 连接远端的服务器，
 * 然后使用 agent 在远程服务器里面帮我编程，处理数据，写代码，分析数据。」*
 *
 * 这一层只回答一件事：**在那台机器上跑一条命令、读一个文件、写一个文件**。
 * 它不知道 agent、不知道会话、不知道 Run——那些是上面的事。
 *
 * ## 一条长连接，多路复用
 *
 * 每次工具调用新开一条 SSH 连接的代价是一次完整握手（几百毫秒起步），
 * 而 agent 一轮可能调几十次工具。所以连接**建一次、用到底**，
 * 每条命令是它上面的一个 channel。
 *
 * ## 环境捕获与命令执行**分开**——这是 Spike F 换来的
 *
 * 两个都想要、但互相打架：
 *
 *   - **要你的 PATH**：ssh2 的 `exec` 起的是非登录非交互 shell，不读
 *     `~/.bashrc` / `~/.bash_profile`。于是 conda、`~/.local/bin` 统统看不见——
 *     spike 里作者装好的 `ipykernel` 就是这么"消失"的：
 *     它看到的是 `/usr/bin/python3`，那个连 pip 都没有。
 *   - **不要欢迎横幅**：`bash -lc` 会读 profile，而很多服务器的 profile
 *     打一段 MOTD（作者那台是一排星号 + 课程链接）。**它会混进 stdout**——
 *     spike 里因此把横幅解析成了 Python 版本号，而**退出码是 0，
 *     所以它看起来像通过了**。让 agent 每跑一条命令都收到这堆噪声，
 *     后果不是难看，是模型会照着噪声推理。
 *
 * **所以：连上时用登录 shell 捕获一次环境，之后每条命令用干净的非登录 shell
 * 加上那份环境。** 横幅只在捕获那一次出现，而那一次我们只认 `键=值`。
 *
 * ## 断线不静默重连
 *
 * 一条命令断在半路，**它可能跑完了、也可能没跑完**——我们不知道。
 * 所以：如实进 `disconnected`，**绝不自动重跑**（重跑一条可能已经执行过的
 * 命令，比不跑危险得多），由上层决定怎么办。
 */
import { createReadStream, createWriteStream } from "node:fs"
import { rename as 改名, rm as 删掉, stat as 本地stat, link } from "node:fs/promises"
import { deadline, transferStream, missingFile } from "./transfer-io.js"
import { createHash, randomUUID } from "node:crypto"
import { StringDecoder } from "node:string_decoder"
import type { Client, ClientChannel, ConnectConfig, SFTPWrapper } from "ssh2"

/** 一台远端机器怎么连。**密码不在这里**——它由上层从钥匙串取了再传进来 */
export interface RemoteHostConfig {
  host: string
  port?: number
  username: string
  /** 私钥内容（不是路径）。**读盘是上层的事**，这一层不碰文件系统 */
  privateKey?: string | Buffer
  passphrase?: string
  password?: string
  /** ssh-agent 的 socket。给了就试 */
  agentSock?: string
}

export type RemoteState =
  | { kind: "idle" }
  | { kind: "connecting" }
  | { kind: "ready" }
  /** **断了就是断了**：原因如实带着，不自动重连 */
  | { kind: "disconnected"; reason: string }

export interface ExecResult {
  /** 退出码。**信号杀死时是 undefined**，那时看 `signal` */
  code: number | undefined
  signal?: string | undefined
  stdout: string
  stderr: string
}

export interface ExecOptions {
  /** A complete input document. Keep user bytes out of the shell's command line. */
  stdin?: Buffer
  /** Optional bound per stream for interactive script output. */
  streamLimit?: number
  /** 在哪个目录下跑。**必须是绝对路径**——相对路径的含义取决于登录目录 */
  cwd?: string
  /** 上层给的取消信号 */
  signal?: AbortSignal
  /**
   * 秒。**不给就没有超时**（作者定的）。
   *
   * 远端跑一条 `bwa index` 可能要二十分钟，**它和「卡死了」在协议上长得一模一样**。
   * 与其猜一个上限把正常的长任务砍掉，不如把「已经跑了多久」显示出来、
   * 中止交给人按。
   */
  timeoutSec?: number
}

export interface RemoteShellExit {
  code?: number
  signal?: string
  reason?: string
}

/** 已连接 SSH 上的交互 PTY。关闭它只关闭 channel，不影响 SSH 或其他终端。 */
export interface RemoteShell {
  write(data: string): void
  resize(cols: number, rows: number): void
  close(): void
  onData(listener: (data: string) => void): () => void
  onExit(listener: (event: RemoteShellExit) => void): () => void
}

function checkShellSize(cols: number, rows: number): void {
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1) {
    throw new Error("终端尺寸必须是正整数")
  }
}

/**
 * 从登录环境里带过去的变量。
 *
 * **不是全带**：一个登录环境有上百个变量，其中不少（`SSH_*`、`XDG_*`）
 * 与「在哪跑代码」无关，带过去只会让命令行变长、也更难查。
 * 这几个是真正决定「你的命令能不能找到东西」的：
 */
const 要带的环境 = [
  "PATH",
  "HOME",
  "LANG",
  "LC_ALL",
  "CONDA_PREFIX",
  "CONDA_DEFAULT_ENV",
  "VIRTUAL_ENV",
  "R_LIBS_USER",
  "LD_LIBRARY_PATH",
  "PYTHONPATH",
] as const

/** 单引号安全包裹。**shell 里唯一不会再解释任何东西的引法** */
export function 单引号(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`
}

/**
 * 从一段输出里取 `键=值`。
 *
 * **不靠行号、不靠位置**：远端的 stdout 里可能混着 MOTD，
 * 而且它与我们自己的输出**是交错到达的**（Spike F 实测——
 * 横幅出现在两个分隔标记*中间*）。**顺序不能假设，但一个自造的键名可以。**
 */
export function 取值(out: string, 键: string): string | undefined {
  const m = new RegExp(`${键}=(.*)`).exec(out)
  return m?.[1]?.trim()
}

/** ssh2 的 `Client` 我们只用这几样。**收窄成接口是为了能注入假的去测** */
export interface SshClientLike {
  on(event: "ready" | "error" | "close" | "end", cb: (...a: never[]) => void): unknown
  connect(cfg: ConnectConfig): unknown
  exec(cmd: string, cb: (err: Error | undefined, ch: ClientChannel) => void): unknown
  shell?(
    window: { term: string; cols: number; rows: number },
    cb: (err: Error | undefined, ch: ClientChannel) => void,
  ): unknown
  forwardOut(
    srcIP: string, srcPort: number, dstIP: string, dstPort: number,
    cb: (err: Error | undefined, ch: ClientChannel) => void,
  ): unknown
  sftp(cb: (err: Error | undefined, sftp: SFTPWrapper) => void): unknown
  end(): unknown
}

/**
 * 主机公钥的记事本（审查 debug A6）。**TOFU（首次自动信任）**:第一次连一台机器就把它的
 * 公钥指纹记下,以后每次比对——变了就拒,那多半是中间人。存哪由上层决定(这一层不碰文件系统)。
 * 不注入 = 退回旧行为(不校验),给测试与不需要的场景留口子。
 */
export interface KnownHosts {
  /** `host:port` → 记过的公钥指纹(sha256 base64);没记过返回 undefined */
  get(hostKey: string): string | undefined
  set(hostKey: string, fingerprint: string): void
}

export interface RemoteExecutorOptions {
  metadataTimeoutMs?: number
  idleTimeoutMs?: number
  config: RemoteHostConfig
  /** 造一个客户端。**测试注入假的**——真机那条走 `ssh2` 的 `Client` */
  createClient: () => SshClientLike
  /** 状态变了就喊一声。**断线要能被上层看见**，不是等下一次调用才发现 */
  onState?: (s: RemoteState) => void
  /** 主机公钥记事本(A6)。给了才校验;不给退回旧行为 */
  knownHosts?: KnownHosts
}

export class RemoteExecutor {
  private client: SshClientLike | undefined
  private sftpHandle: SFTPWrapper | undefined
  private 环境: Record<string, string> = {}
  private state: RemoteState = { kind: "idle" }
  /**
   * 这次断开是**我们自己按的**。
   *
   * 「人主动断开」与「被对端掐掉」在 socket 层长得一模一样，
   * 但在界面上必须分开说：前者是「未连」，后者是「断了 + 原因」。
   * 混成一个，人点了断开会看到一条故障提示。
   */
  private 自己关的 = false
  private 取消连接: ((reason: Error) => void) | undefined
  /** 也包括正在申请的 shell，SSH 断开时不能让 openShell 永远等待。 */
  private readonly shellStops = new Set<(reason: string) => void>()

  constructor(private readonly opts: RemoteExecutorOptions) {}

  current(): RemoteState {
    return this.state
  }

  /** 捕获到的登录环境。**空的表示还没连上**，不是「那台机器没有环境」 */
  loginEnv(): Readonly<Record<string, string>> {
    return this.环境
  }

  private 设状态(s: RemoteState): void {
    this.state = s
    this.opts.onState?.(s)
  }

  async connect(): Promise<void> {
    if (this.state.kind === "ready") return
    // 重连时把旗放下，否则上一次主动断开会让这一次的真断线被咽掉
    this.自己关的 = false
    const c = this.opts.createClient()
    this.client = c
    const 当前 = () => this.client === c
    let 取消!: (reason: Error) => void
    const 已取消 = new Promise<never>((_resolve, reject) => { 取消 = reject })
    this.取消连接 = 取消
    const { config } = this.opts

    /**
     * **主机公钥校验(TOFU)**（审查 debug A6）。第一次见到一台机器就记下它的公钥指纹,
     * 之后每次比对:一致放行,变了就拒——公钥变了几乎必然是中间人(或服务器重装,那也该由人确认)。
     * `公钥不符` 记一笔,好在下面的 error 处理里把「握手失败」换成一句人话,而不是笼统的连不上。
     */
    const 主机键 = `${config.host}:${config.port ?? 22}`
    const known = this.opts.knownHosts
    let 公钥不符 = false
    const hostVerifier = known
      ? (key: Buffer): boolean => {
          const fp = createHash("sha256").update(key).digest("base64")
          const 记的 = known.get(主机键)
          if (记的 === undefined) {
            known.set(主机键, fp) // TOFU:首次见,记下,放行
            return true
          }
          if (记的 === fp) return true
          公钥不符 = true
          return false
        }
      : undefined

    const 启动 = async () => {
      await new Promise<void>((resolve, reject) => {
        const 失联 = (error: Error, end: boolean) => {
          if (!当前()) return
          this.client = undefined
          this.sftpHandle = undefined
          this.环境 = {}
          this.stopShells(error.message)
          取消(error)
          reject(error)
          this.设状态({ kind: "disconnected", reason: error.message })
          if (end) { try { c.end() } catch {} }
        }
        c.on("ready", (() => {
          if (当前()) resolve()
        }) as never)
        c.on("error", ((e: Error) => {
          if (!当前()) return
          // 公钥对不上时把底层那句笼统的握手错误换成一句说得清风险的话(A6)
          const reason = 公钥不符
            ? `这台机器的 SSH 主机公钥与上次记下的不一样了——可能是中间人,也可能是服务器重装/换了密钥。` +
              `确认安全后,把这台服务器删掉再重新添加即可重新信任(${主机键})。`
            : e.message
          失联(公钥不符 ? new Error(reason) : e, true)
        }) as never)
        /**
         * **断线要立刻喊出来。** 不喊的话，下一次工具调用会挂在那里等超时，
         * 而屏幕上什么都不说——那正是「点了没反应」的另一种形状。
         */
        c.on("close", (() => {
          /**
           * **我们自己关的那次不算断线。**
           *
           * `end()` 之后 socket 的 `close` 也会来一趟，而它长得跟对端把我们
           * 掐掉一模一样。不分开的话，人点了「断开」，界面显示的是
           * **「断了 · 连接被对端关闭」**——一次主动操作被报成一次故障。
           *
           * 这个缺陷单元测试没抓到（那里的断言是同步的，赶在 close 回调之前），
           * **是 e2e 在真实产物上撞出来的**。又一次「测试绿了 ≠ 能用了」。
           */
          if (!当前() || this.自己关的) return
          失联(new Error("连接被对端关闭"), false)
        }) as never)
        c.on("end", (() => {
          if (!当前() || this.自己关的) return
          失联(new Error("SSH 连接已结束"), false)
        }) as never)
        // 先挂 error/close，再向外报告 connecting；状态回调可能立即要求取消。
        this.设状态({ kind: "connecting" })
        if (!当前()) { reject(new Error("SSH 连接已取消")); return }
        c.connect({
          host: config.host,
          port: config.port ?? 22,
          username: config.username,
          ...(config.privateKey ? { privateKey: config.privateKey } : {}),
          ...(config.passphrase ? { passphrase: config.passphrase } : {}),
          ...(config.password ? { password: config.password } : {}),
          ...(config.agentSock ? { agent: config.agentSock } : {}),
          ...(hostVerifier ? { hostVerifier } : {}),
          // 很多服务器的「密码」实际走 keyboard-interactive
          tryKeyboard: Boolean(config.password),
          readyTimeout: 20_000,
          keepaliveInterval: 20_000,
          keepaliveCountMax: 3,
        })
      })
      if (!当前()) throw new Error("SSH 连接已取消")
      this.设状态({ kind: "ready" })
      if (!当前()) throw new Error("SSH 连接已取消")
      const 环境 = await this.捕获环境()
      if (!当前()) throw new Error("SSH 连接已取消")
      this.环境 = 环境
    }
    try {
      await Promise.race([启动(), 已取消])
    } catch (error) {
      if (当前()) {
        this.client = undefined
        this.sftpHandle = undefined
        this.环境 = {}
        this.stopShells(error instanceof Error ? error.message : String(error))
        this.设状态({ kind: "disconnected", reason: error instanceof Error ? error.message : String(error) })
        try { c.end() } catch {}
      }
      throw error
    } finally {
      if (this.取消连接 === 取消) this.取消连接 = undefined
    }
  }

  /**
   * 用**登录 shell**问一次环境，之后再也不用它。
   *
   * 只认 `键=值`——横幅爱怎么打怎么打，它不会有我们的键名。
   */
  private async 捕获环境(): Promise<Record<string, string>> {
    const 行 = 要带的环境.map((k) => `echo "DAWNENV_${k}=\${${k}}"`).join("; ")
    const r = await this.原始执行(`bash -lc ${单引号(行)}`)
    const out: Record<string, string> = {}
    for (const k of 要带的环境) {
      const v = 取值(r.stdout, `DAWNENV_${k}`)
      // **空值不记**：`CONDA_PREFIX=` 与「没有 CONDA_PREFIX」是一回事
      if (v) out[k] = v
    }
    return out
  }

  /**
   * 跑一条命令。
   *
   * **非登录 shell + 捕获来的环境**：既拿得到你的 PATH，又不会收到欢迎横幅。
   */
  async exec(command: string, options: ExecOptions = {}): Promise<ExecResult> {
    if (this.state.kind !== "ready") {
      throw new Error(`远端不可用（${this.state.kind}）：${this.说明()}`)
    }
    options.signal?.throwIfAborted()
    const 前缀 = Object.entries(this.环境)
      .map(([k, v]) => `export ${k}=${单引号(v)}`)
      .join("; ")
    const cd = options.cwd ? `cd ${单引号(options.cwd)} || exit 127; ` : ""

    /**
     * **把 PID 写到一个临时文件里，中止时才真的杀得掉。**
     *
     * SSH 的 channel 关掉**不保证**远端进程会死——它可能继续跑到底，
     * 而我们已经不看了：那正是「中止了但机器还在烧 CPU」。
     * OpenSSH 又不实现 `signal` 请求，所以只能自己记 PID。
     *
     * **不写进 stdout**：这个模块的全部要害就是输出必须干净
     * （见文件头）。所以它落在 `/tmp` 的一个文件里，只有中止时才去读。
     */
    const pid文件 = `/tmp/dawn-run-${Math.random().toString(36).slice(2, 10)}.pid`
    const 脚本 = `echo $$ > ${pid文件}; ${前缀 ? `${前缀}; ` : ""}${cd}${command}`
    const 整条 = `bash -c ${单引号(脚本)}`

    const 超时 =
      options.timeoutSec === undefined
        ? undefined
        : setTimeout(() => void this.杀掉(pid文件), options.timeoutSec * 1000)
    const 中止 = () => void this.杀掉(pid文件)
    options.signal?.addEventListener("abort", 中止, { once: true })
    try {
      return await this.原始执行(整条, options.signal, options.streamLimit, options.stdin)
    } finally {
      if (超时) clearTimeout(超时)
      options.signal?.removeEventListener("abort", 中止)
      // 清掉那个 pid 文件。**失败不出声**：它只是块草稿纸
      void this.原始执行(`rm -f ${pid文件}`).catch(() => {})
    }
  }

  /** 打开独立交互 channel。没有默认超时，也不重连或退回本地执行。 */
  async openShell({ cols, rows }: { cols: number; rows: number }): Promise<RemoteShell> {
    const c = this.client
    if (this.state.kind !== "ready" || !c) {
      throw new Error(`远端不可用（${this.state.kind}）：${this.说明() || "还没连上"}`)
    }
    checkShellSize(cols, rows)
    if (!c.shell) throw new Error("此 SSH 客户端不支持交互 shell")

    return new Promise<RemoteShell>((resolve, reject) => {
      let cancelled = false
      const pendingStop = (reason: string) => {
        cancelled = true
        this.shellStops.delete(pendingStop)
        reject(new Error(reason))
      }
      this.shellStops.add(pendingStop)
      try {
        c.shell!({ term: "xterm-256color", cols, rows }, (err, ch) => {
          this.shellStops.delete(pendingStop)
          if (cancelled || this.client !== c) {
            try { ch?.close() } catch {}
            reject(new Error("SSH 连接已关闭"))
            return
          }
          if (err) { reject(err); return }

          const dataListeners = new Set<(data: string) => void>()
          const exitListeners = new Set<(event: RemoteShellExit) => void>()
          const stdout = new StringDecoder("utf8"), stderr = new StringDecoder("utf8")
          let result: RemoteShellExit = {}
          let ended = false
          // SSH 的首屏可能与 shell 成功响应同批到达，早于 await 后的 onData。
          // 仅保留订阅前的有限首屏，避免无人订阅的长任务无限占用内存。
          let initialData: string | undefined = ""
          const emitData = (data: string) => {
            if (!data) return
            if (initialData !== undefined) initialData = (initialData + data).slice(-64 * 1024)
            for (const listener of [...dataListeners]) {
              try { listener(data) } catch { /* 观察者失败不能中断通道收尾。 */ }
            }
          }
          const finish = (event: RemoteShellExit) => {
            if (ended) return
            ended = true
            result = event
            this.shellStops.delete(stop)
            emitData(stdout.end())
            emitData(stderr.end())
            dataListeners.clear()
            for (const listener of [...exitListeners]) {
              try { listener(result) } catch { /* 每个终端都必须收到结束并关闭。 */ }
            }
            exitListeners.clear()
          }
          const stop = (reason: string) => {
            if (ended) return
            finish({ ...result, reason })
            try { ch.close() } catch {}
          }
          this.shellStops.add(stop)
          ch.on("data", (data: Buffer) => { if (!ended) emitData(stdout.write(data)) })
          ch.stderr.on("data", (data: Buffer) => { if (!ended) emitData(stderr.write(data)) })
          ch.on("exit", (code: number | null, signal: string | null) => {
            if (!ended) result = {
              ...(code == null ? {} : { code }),
              ...(signal ? { signal } : {}),
            }
          })
          ch.on("close", () => finish(result))
          ch.on("error", (error: Error) => stop(error.message))
          resolve({
            write(data) { if (!ended) ch.write(data) },
            resize(nextCols, nextRows) {
              if (ended) return
              checkShellSize(nextCols, nextRows)
              ch.setWindow(nextRows, nextCols, 0, 0)
            },
            close() { stop("终端已关闭") },
            onData(listener) {
              if (!ended) dataListeners.add(listener)
              const initial = initialData
              initialData = undefined
              if (initial) { try { listener(initial) } catch {} }
              return () => { dataListeners.delete(listener) }
            },
            onExit(listener) {
              if (ended) { try { listener(result) } catch {} }
              else exitListeners.add(listener)
              return () => { exitListeners.delete(listener) }
            },
          })
        })
      } catch (error) {
        this.shellStops.delete(pendingStop)
        reject(error)
      }
    })
  }

  private stopShells(reason: string): void {
    for (const stop of [...this.shellStops]) stop(reason)
  }

  /**
   * 到远端 `127.0.0.1:<端口>` 的一条通道（远程内核，2026-09-03）。
   * 隧道那一层拿它对接本地 socket；zeromq 在上面跑的是原样 TCP。
   * 没连着就抛——与 `exec` 同一口径，不在这里顺手连。
   */
  forwardOut(远端端口: number): Promise<import("node:stream").Duplex> {
    const c = this.client
    if (this.state.kind !== "ready" || !c) {
      return Promise.reject(new Error(`远端不可用（${this.state.kind}）：${this.说明() || "还没连上"}`))
    }
    return new Promise((resolve, reject) => {
      c.forwardOut("127.0.0.1", 0, "127.0.0.1", 远端端口, (err, ch) => {
        if (err) return reject(err)
        resolve(ch as unknown as import("node:stream").Duplex)
      })
    })
  }

  /**
   * 按 PID 文件杀掉远端那条命令。
   *
   * **先 TERM 后 KILL**：给它一个收尾的机会（写完的文件不该半截）。
   * `kill -- -PID` 打的是**进程组**——一条 `bwa | sort` 是好几个进程，
   * 只杀那个 shell 会留下一堆孤儿继续烧 CPU。
   * 进程组不存在时退回杀单个 PID。
   */
  private async 杀掉(pid文件: string): Promise<void> {
    if (this.state.kind !== "ready") return
    const 脚本 =
      `p=$(cat ${pid文件} 2>/dev/null) || exit 0; [ -n "$p" ] || exit 0; ` +
      `kill -TERM -"$p" 2>/dev/null || kill -TERM "$p" 2>/dev/null; ` +
      `sleep 2; kill -KILL -"$p" 2>/dev/null || kill -KILL "$p" 2>/dev/null; true`
    await this.原始执行(`bash -c ${单引号(脚本)}`).catch(() => {
      // 杀不掉也不抛：**中止本身不该因为清理失败而看起来像失败了**
    })
  }

  private 说明(): string {
    return this.state.kind === "disconnected" ? this.state.reason : ""
  }

  /** 不加任何包装地跑一条。**只有本文件内部用**——外面一律走 `exec` */
  private 原始执行(cmd: string, signal?: AbortSignal, limit?:number, input?:Buffer): Promise<ExecResult> {
    const c = this.client
    if (!c) throw new Error("还没连上")
    return new Promise<ExecResult>((resolve, reject) => {
      c.exec(cmd, (err, ch) => {
        if (err) return reject(err)
        const capture = () => {
          const chunks:Buffer[] = []
          let kept=0, total=0
          return {
            add(data:Buffer) {
              total += data.length
              const chunk = limit===undefined ? data : data.subarray(0,limit-kept)
              if (chunk.length) { chunks.push(chunk); kept+=chunk.length }
            },
            text:()=>Buffer.concat(chunks).toString()+(kept<total ? "\n[已省略 "+(total-kept)+" 字节]" : ""),
          }
        }
        const out = capture(), errout = capture()
        let code: number | undefined
        let sig: string | undefined
        const 停 = () => {
          try {
            ch.close()
          } catch {
            // 已经关了就算了
          }
        }
        signal?.addEventListener("abort", 停, { once: true })
        ch.on("data",out.add)
        ch.stderr.on("data",errout.add)
        ch.on("exit", (c2: number | null, s: string | null) => {
          code = c2 ?? undefined
          sig = s ?? undefined
        })
        ch.on("close", () => {
          signal?.removeEventListener("abort", 停)
          resolve({ code, ...(sig ? { signal: sig } : {}), stdout:out.text(), stderr:errout.text() })
        })
        if (signal?.aborted) 停()
        else if (input !== undefined) {
          ch.on("error", reject)
          try { ch.end(input) } catch (error) { 停(); reject(error) }
        }
      })
    })
  }

  private sftpPending: Promise<SFTPWrapper> | undefined
  private sftp(): Promise<SFTPWrapper> {
    if (this.sftpHandle) return Promise.resolve(this.sftpHandle)
    if (this.sftpPending) return this.sftpPending
    const c = this.client
    if (!c) return Promise.reject(new Error("还没连上"))
    this.sftpPending = this.io<SFTPWrapper>(cb => c.sftp(cb)).then(s => {
      if (this.client !== c) throw new Error("SSH 连接已更换")
      this.sftpHandle = s
      return s
    }).finally(() => { this.sftpPending = undefined })
    return this.sftpPending
  }
  private io<T>(run: (cb: (error: Error | null | undefined, value?: T) => void) => unknown): Promise<T> {
    return deadline(new Promise<T>((resolve, reject) => run((error, value) => error ? reject(error) : resolve(value as T))), this.opts.metadataTimeoutMs ?? 15_000, "SFTP 请求")
  }

  /**
   * 下载一个文件。**流式，可取消，不留半截文件。**
   *
   * ## 为什么不用 `fastGet`
   *
   * `fastGet` 带 `step` 进度、还并发拉块（高延迟链路上更快），
   * 但它是回调式的，**没有中止口——取消不掉**。
   * 而一颗按不动的「取消」比没有这颗按钮更糟。
   * 我们拿速度换可取消，因为作者明确要取消。
   *
   * ## 「半截文件必须消失」这条保证在这儿，不在调用方
   *
   * 先落到每次传输独立的 `<目标>.dawn-part-<id>`，传完才改名过去（同目录内提交；批次不覆盖使用排他硬链接）；
   * 出错或取消就把 part 删掉。
   *
   * **放在调用方的话，每多一个调用方就多一次忘记的机会**——
   * 而忘记的表现是：下载目录里躺着一个半截文件，
   * 它跟完整的那个长得一模一样，你拿它去跑分析都不会发现。
   *
   * @param 进度 只报**字节**。速度由上层算——这一层不认识时钟，
   *   那样它才能在测试里不依赖真实时间。
   */
  async download(
    远端: string,
    本地: string,
    opts: { 进度?: (已传: number, 总共?: number) => void; signal?: AbortSignal; noReplace?: boolean; beforeCommit?: () => Promise<void> } = {},
  ): Promise<void> {
    const s = await this.sftp()
    const before = await this.stat(远端)
    if (before.directory) throw new Error("请使用文件夹下载")
    opts.signal?.throwIfAborted()
    const part = `${本地}.dawn-part-${randomUUID()}`
    try {
      const bytes = await transferStream(s.createReadStream(远端), createWriteStream(part, { flags: "wx" }), {
        idleMs: this.opts.idleTimeoutMs ?? 60_000, ...(opts.signal ? { signal: opts.signal } : {}),
        progress: n => opts.进度?.(n, before.size),
      })
      const after = await this.stat(远端)
      if (bytes !== before.size || after.size !== before.size || after.modifiedAt?.getTime() !== before.modifiedAt?.getTime()) throw new Error("文件大小或修改时间发生变化，未提交下载字节")
      opts.signal?.throwIfAborted()
      await opts.beforeCommit?.()
      opts.signal?.throwIfAborted()
      if (opts.noReplace) { await link(part, 本地); await 删掉(part) }
      else await 改名(part, 本地)
    } catch (error) {
      try { await 删掉(part, { force: true }) } catch (cleanup) { throw new Error(`${String(error)}；半成品清理失败：${part}：${String(cleanup)}`) }
      throw error
    }
  }

  /** Stream to a sibling temporary file; never unlink the previous dataset to commit. */
  async upload(
    本地: string,
    远端: string,
    opts: { 进度?: (已传: number, 总共?: number) => void; signal?: AbortSignal; 覆盖?: boolean; beforeCommit?: () => Promise<void> } = {},
  ): Promise<void> {
    const s = await this.sftp()
    const before = await 本地stat(本地)
    if (!before.isFile()) throw new Error("请使用文件夹上传")
    opts.signal?.throwIfAborted()
    const part = `${远端}.dawn-part-${randomUUID()}`
    try {
      const bytes = await transferStream(createReadStream(本地), s.createWriteStream(part, { flags: "wx" }), {
        idleMs: this.opts.idleTimeoutMs ?? 60_000, ...(opts.signal ? { signal: opts.signal } : {}),
        progress: n => opts.进度?.(n, before.size),
      })
      const after = await 本地stat(本地)
      const uploaded = await this.stat(part)
      if (bytes !== before.size || uploaded.size !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs) throw new Error("文件大小或修改时间发生变化，未提交上传字节")
      opts.signal?.throwIfAborted()
      await opts.beforeCommit?.()
      opts.signal?.throwIfAborted()
      if (opts.覆盖) {
        try { await this.io<void>(cb => s.ext_openssh_rename(part, 远端, cb)) }
        catch (error) { throw new Error(`无法安全覆盖，未删除目标文件，请另存一份：${String(error)}`) }
      } else await this.rename(part, 远端)
    } catch (error) {
      try { await this.unlink(part) } catch (cleanup) {
        if (!missingFile(cleanup)) throw new Error(`${String(error)}；半成品清理失败：${part}：${String(cleanup)}`)
      }
      throw error
    }
  }

  async readFile(path: string): Promise<Buffer> {
    const s = await this.sftp()
    return new Promise((resolve, reject) => {
      s.readFile(path, (err, data) => (err ? reject(err) : resolve(data)))
    })
  }

  /** Bounded full-document read: the extra byte detects growth/oversize without downloading the rest. */
  async readFileBounded(path: string, maxBytes: number): Promise<Buffer> {
    const s = await this.sftp()
    const stream = s.createReadStream(path, { start: 0, end: maxBytes })
    const chunks: Buffer[] = []
    await transferStream(stream, new Writable({
      write(chunk: Buffer, _encoding, callback) { chunks.push(Buffer.from(chunk)); callback() },
    }), { idleMs: this.opts.idleTimeoutMs ?? 60_000, progress: () => {}, settleOnAbort: true })
    return Buffer.concat(chunks)
  }

  /** Exclusive creation succeeds only after restoring the exact requested permission bits. */
  async writeFileExclusive(path: string, data: Buffer, mode = 0o600): Promise<void> {
    const s = await this.sftp()
    // Own the handle before chmod: ssh2's automatic stream chmod silently ignores failures.
    let openAbandoned = false
    const handle = await this.io<Buffer>(cb => s.open(path, 'wx', 0o600, (error, opened) => {
      if (error || !openAbandoned) { cb(error, opened); return }
      // A deadline cannot cancel the SFTP OPEN. Only its late success owns this path;
      // close/unlink through the same captured connection, even if the executor reconnects.
      void this.io<void>(done => s.close(opened, done)).finally(async () => {
        try { await this.io<void>(done => s.unlink(path, done)) }
        catch (cleanup) { if (!missingFile(cleanup)) throw cleanup }
      }).catch(cleanup => console.error(`远端超时临时文件清理失败：${path}：${String(cleanup)}`))
    })).catch(error => { openAbandoned = true; throw error })
    let streamOwnsHandle = false
    try {
      await this.io<void>(cb => s.fchmod(handle, mode, cb))
      const stat = await this.io<import("ssh2").Stats>(cb => s.fstat(handle, cb))
      if (!stat.isFile() || (stat.mode & 0o777) !== (mode & 0o777)) throw new Error('远端临时文件权限与原文件不一致，未提交')
      // Passing the owned handle skips ssh2's unchecked path-based chmod fallback.
      const stream = s.createWriteStream(path, { handle, autoClose: true })
      streamOwnsHandle = true
      await transferStream(Readable.from([data]), stream, { idleMs: this.opts.idleTimeoutMs ?? 60_000, progress: () => {} })
    } catch (error) {
      let failure = error
      if (!streamOwnsHandle) {
        try { await this.io<void>(cb => s.close(handle, cb)) }
        catch (cleanup) { failure = new Error(`${String(error)}；临时文件句柄关闭失败：${String(cleanup)}`) }
      }
      try { await this.unlink(path) } catch (cleanup) {
        if (!missingFile(cleanup)) throw new Error(`${String(failure)}；临时文件清理失败：${path}：${String(cleanup)}`)
      }
      throw failure
    }
  }

  /** Standard SFTP rename cannot replace safely; fail visibly when the extension is unavailable. */
  async replaceFileAtomic(from: string, to: string): Promise<void> {
    const s = await this.sftp()
    try { await this.io<void>(cb => s.ext_openssh_rename(from, to, cb)) }
    catch (error) { throw new Error(`远端安全覆盖需要 posix-rename@openssh.com，目标文件未删除：${String(error)}`) }
  }

  async writeFile(path: string, data: string | Buffer): Promise<void> {
    const s = await this.sftp()
    return new Promise((resolve, reject) => {
      s.writeFile(path, data, (err) => (err ? reject(err) : resolve()))
    })
  }

  /**
   * 一个条目的元信息。**目录与文件必须分得开**——
   * 界面上「点进去」与「预览」是两件事，混了就是点一个目录去解码图片。
   */
  async stat(path: string): Promise<{ directory: boolean; size: number; modifiedAt?: Date }> {
    const s = await this.sftp()
    const st = await this.io<import("ssh2").Stats>(cb => s.stat(path, cb))
    return { directory: st.isDirectory(), size: st.size, ...(st.mtime ? { modifiedAt: new Date(st.mtime * 1000) } : {}) }
  }
  async lstat(path: string): Promise<{ kind: "directory" | "file" | "other"; size: number; mtime: number; mode: number }> {
    const s = await this.sftp()
    const st = await this.io<import("ssh2").Stats>(cb => s.lstat(path, cb))
    return { kind: st.isDirectory() ? "directory" : st.isFile() ? "file" : "other", size: st.size, mtime: st.mtime, mode: st.mode }
  }
  async realpath(path: string): Promise<string> {
    const s = await this.sftp(); return this.io<string>(cb => s.realpath(path, cb))
  }
  async mkdir(path: string): Promise<void> {
    const s = await this.sftp(); await this.io<void>(cb => s.mkdir(path, {}, cb))
  }
  async unlink(path: string): Promise<void> {
    const s = await this.sftp(); await this.io<void>(cb => s.unlink(path, cb))
  }
  async rmdir(path: string): Promise<void> {
    const s = await this.sftp(); await this.io<void>(cb => s.rmdir(path, cb))
  }
  /** Stream a same-server copy without loading the file into renderer memory. */
  async copyFileExclusive(source: string, target: string): Promise<void> {
    const s = await this.sftp()
    const part = target + ".dawn-part-" + randomUUID()
    const before = await this.lstat(source)
    if (before.kind !== "file") throw new Error("需要普通文件")
    try {
      const bytes = await transferStream(s.createReadStream(source), s.createWriteStream(part, { flags:"wx", mode:before.mode & 0o777 }), {
        idleMs: this.opts.idleTimeoutMs ?? 60_000, progress: () => {},
      })
      const after = await this.lstat(source)
      if (bytes !== before.size || after.size !== before.size || after.mtime !== before.mtime)
        throw new Error("复制期间源文件已变化")
      await this.rename(part, target)
    } catch (error) {
      await this.unlink(part).catch(() => {})
      throw error
    }
  }

  async rename(from: string, to: string): Promise<void> {
    const s = await this.sftp(); await this.io<void>(cb => s.rename(from, to, cb))
  }

  /**
   * 列一层目录。
   *
   * **`mtime` 也一起取**（2026-08-19）。此前这里只拿了名字/类型/大小，
   * 后端于是给文件树填了个 1970 占位，注释还写着「SFTP 不给修改时间」——
   * 可它就在旁边的 `attrs.mtime` 里（SFTP 协议的 `ATTRS` 本来就带时间）。
   * 又一次「东西到手了，最后一步没往下传」。
   *
   * 作者要它的理由：*「我只需要在文件树里看到生成了什么数据就好，
   * 有时间戳我就知道哪个是新生成的。」*——服务器上的目录多半不是 git 仓库，
   * 时间戳是那儿唯一现成的「什么是新的」。
   *
   * SFTP 给的是**秒**；这里换成毫秒，与 `Date` 同一口径。
   */
  async readdir(path: string): Promise<{ name: string; directory: boolean; size: number; mtimeMs: number }[]> {
    const s = await this.sftp()
    const list = await this.io<import("ssh2").FileEntryWithStats[]>(cb => s.readdir(path, cb))
    return list.map(e => ({ name: e.filename, directory: e.attrs.isDirectory(), size: e.attrs.size, mtimeMs: e.attrs.mtime * 1000 }))
  }

  close(): void {
    const c = this.client
    this.client = undefined
    this.sftpHandle = undefined
    this.环境 = {}
    this.stopShells("SSH 连接已关闭")
    // **先立起这面旗再关**：`end()` 可能同步就把 `close` 事件发出来
    this.自己关的 = true
    const 取消 = this.取消连接
    this.取消连接 = undefined
    取消?.(new Error("SSH 连接已取消"))
    try {
      c?.end()
    } catch {
      // 关不掉就算了：进程退出会带走它
    }
    this.设状态({ kind: "idle" })
  }
}
