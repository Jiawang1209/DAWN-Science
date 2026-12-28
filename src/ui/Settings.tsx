/**
 * 设置：凭证（作者反馈后新增）。
 *
 * **凭证在 app 里填，不写进配置文件。** 这是作者首次启动桌面版时指出的——
 * 桌面应用不该因为一个要手写的文件缺了变量就起不来。
 *
 * 两条显示纪律：
 *   1. **绝不回显已存的凭证**——界面只知道「配没配」，不知道「是什么」
 *   2. **加密状态如实告知**——系统没有 keychain 时明说是明文存的，
 *      不能让人以为加了密
 */
/**
 * ## 排版：Section > Row > Control（2026-08-10）
 *
 * 作者：*「我们的设置里面太不规范了，我们要学习 codex app 设置里面的排版和布局。」*
 *
 * 此前设置**复用了项目概览的三栏仪表盘网格**——那是问题的根：
 * 三节并排铺满整个宽度，控件宽度随列宽变，同一个「保存」按钮在三列里
 * 落在三个位置。**仪表盘要的是一眼看全，设置要的是一件一件读。**
 *
 * 从 Codex 的设置页取的是**结构**（`settings.css` 的 Section > Row > Control）：
 *   - 内容**单栏**，有最大宽度（它取 600px）
 *   - 每一节：标题 + 一行说明 + 若干行
 *   - **每一行：左边「名字 + 说明」，右边控件**，行间一条 hairline，最后一行不带
 *
 * **没取的**：它左边那条 220px 的分节导航。我们只有三节，
 * 而左边已经有一条应用侧栏了——**再叠一条会让人不知道自己在哪一层**。
 * 颜色与类名同样不取（那是它的表达，不是事实）。
 */
import { useEffect, useLayoutEffect, useRef, useState, Fragment } from "react"
import { 在组词 } from "./ime.js"
import { useStore } from "@nanostores/react"
import { Button } from "./primitives.js"
import { InterpreterPicker } from "./interpreter-picker.js"
import { useSettingsTransition } from "./use-settings-transition.js"
import type { FaultI18n, InterpreterCandidate } from "../protocol/index.js"
import { providerLimits } from "../protocol/provider-limits.js"
import { 下拉图标, 关闭图标, 复制图标 } from "./icons.js"
import { ServiceMark } from "./service-mark.js"
import { $theme, resolveTheme, setTheme, type ThemeChoice } from "./state/theme.js"
import { note } from "./state/connection.js"
import { $accent, setAccent } from "./state/accent.js"
import { $background, DEFAULT_BACKGROUND, DEFAULT_CONTENT_BACKGROUND, setBackground, chatBackground, settingsBackground } from "./state/background.js"
import { AppearanceColorControl } from "./appearance-color-control.js"
import { $workStepMode, setWorkStepMode } from "./state/work-steps.js"
import { $chatSize, setChatSize } from "./state/chat-size.js"

import { t, tf, msgid, setLang, $lang } from "./i18n/index.js"
/**
 * 外观：明暗主题。
 *
 * **在这之前主题归操作系统管，应用自己没有话语权。** 桌面应用不该是这样——
 * 同一台机器上，人完全可能希望系统是亮的而这个工作台是暗的。
 *
 * 三个选项而不是两个：「跟随系统」**不是**亮色的同义词，
 * 它是一条会随系统变化的规则。少了它，选过一次之后就再也回不到自动了。
 */
const THEME_OPTIONS: readonly { value: ThemeChoice; label: string }[] = [
  { value: "system", label: msgid("跟随系统") },
  { value: "light", label: msgid("亮色") },
  { value: "dark", label: msgid("暗色") },
]

/**
 * 一节设置。**标题 + 一行说明 + 若干行**——说明这一行不是装饰，
 * 它回答「这一节是干什么的」，少了它每一节都要靠标题猜。
 */
export function Section({
  title,
  desc,
  children,
  className,
}: {
  /** `set-section-bare`：里面自己带卡的（模型服务那一列），外面就不再套一层 */
  className?: string | undefined
  /**
   * **不给就不画标题**（2026-08-12）。
   *
   * 设置改成「左分类 / 右内容」之后，外壳已经在右边顶上写了这一块叫什么——
   * 里面再写一遍就是同一个词上下各一个。**同一句话说两遍不是层次，是噪声。**
   */
  title?: string | undefined
  desc?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className={`set-section${className ? ` ${className}` : ""}`}>
      {title ? <h3 className="set-section-title">{title}</h3> : null}
      {desc ? <div className="set-section-desc">{desc}</div> : null}
      <div className="set-rows">{children}</div>
    </section>
  )
}

/**
 * 一行设置：**左边「名字 + 说明」，右边控件**。
 *
 * 说明写在名字下面而不是控件下面——**读的顺序是先知道这是什么，再决定填什么**。
 */
export function Row({
  name,
  desc,
  htmlFor,
  children,
}: {
  name: string
  desc?: React.ReactNode
  htmlFor?: string
  children: React.ReactNode
}) {
  return (
    <div className="set-row">
      <div className="set-label">
        {htmlFor ? (
          <label className="set-name" htmlFor={htmlFor}>
            {name}
          </label>
        ) : (
          <span className="set-name">{name}</span>
        )}
        {desc ? <p className="set-desc">{desc}</p> : null}
      </div>
      <div className="set-control">{children}</div>
    </div>
  )
}

/** `listKernels` 回来的一条 */
export interface KernelRow {
  name: string
  displayName: string
  language?: string
  executable?: string
  dir: string
}

/**
 * 内核：**列表里必须带解释器路径**（②-A · K2，作者 2026-08-10 提）。
 *
 * > *「我觉得有必要在 app 的设置里面，让用户配置一下 R 和 Python 的路径，
 * > 否则很盲目。」*
 *
 * 实测印证了这句话：作者机器上五个 kernelspec 里三个是 conda 环境
 * （`d2l` / `datascience` / `python_learn`），**光看名字完全分不出哪个是哪个**。
 * 挑错的后果不是报错，是**跑在了另一个环境里而不自知**——
 * 那比报错坏，因为它不出声。
 *
 * 三样都要显示，且都不是装饰：
 *   - **解释器路径**：回答「这个内核到底是哪个 Python」
 *   - **坏掉的注册项**：一条读不出来的 kernel.json 要能被看见，不是悄悄少一个
 *   - **被同名挡住的**：「我明明改了配置为什么没生效」的唯一答案
 */
type LocalKernelSettings = {
  autoProbe?: boolean
  kernels: readonly KernelRow[]
  problems: readonly { dir: string; reason: string }[]
  shadowed: readonly { name: string; dir: string }[]
  onRefresh: () => void
}

export function KernelsPanel({
  interpreters,
  onSetInterpreter,
  onProbe,
  ...target
}: {
  /** 当前配置。**没配的那个是 undefined**，不是空串 */
  interpreters: { python?: string | undefined; r?: string | undefined }
  onSetInterpreter: (language: "python" | "R", path: string) => void
  /** 不给探测能力时仍保留手动路径配置。 */
  onProbe?: (() => Promise<{ python: readonly InterpreterCandidate[]; r: readonly InterpreterCandidate[] }>) | undefined
} & (LocalKernelSettings | { remoteLabel: string })) {
  // 远端探测可能会建立 SSH 连接，只在用户点击检测时发起。
  const remote = "remoteLabel" in target
  const remoteLabel = remote ? target.remoteLabel : undefined
  const autoProbe = !remote && target.autoProbe
  const [探到, 设探到] = useState<{ python: readonly InterpreterCandidate[]; r: readonly InterpreterCandidate[] } | undefined>(undefined)
  const [探测中, 设探测中] = useState(false)
  const [探测错, 设探测错] = useState<string | undefined>(undefined)
  const probeGeneration = useRef(0)
  const probeCallback = useRef(onProbe); probeCallback.current = onProbe
  useEffect(() => {
    if (autoProbe && probeCallback.current) 探()
    return () => { ++probeGeneration.current }
  }, [autoProbe])
  const 探 = () => {
    const run = probeCallback.current
    if (!run) return
    const turn = ++probeGeneration.current
    设探测中(true)
    设探测错(undefined)
    run()
      .then(found => { if (turn === probeGeneration.current) 设探到(found) })
      .catch((e: unknown) => { if (turn === probeGeneration.current) 设探测错(e instanceof Error ? e.message : String(e)) })
      .finally(() => { if (turn === probeGeneration.current) 设探测中(false) })
  }
  return (
    <Section
      className="kernel-settings"
      title={remoteLabel ? tf("远程解释器 · {0}", remoteLabel) : undefined}
      desc={remoteLabel
        ? t("使用此服务器连接的所有项目共用以下路径。")
        : t("解释器可稍后配置，不影响 AI 对话和 Agent。运行 R/Python 代码时，再连接对应解释器。")}
    >
      {探测错 ? <p className="field-error" role="alert">{tf("检测失败：{0}", 探测错)}</p> : null}
      <InterpreterPicker layout="setting" language="R" where={remoteLabel} candidates={探到?.r} probing={探测中} current={interpreters.r} onPick={(p) => onSetInterpreter("R", p)} onProbe={onProbe ? 探 : undefined} />
      <InterpreterPicker layout="setting" language="python" where={remoteLabel} candidates={探到?.python} probing={探测中} current={interpreters.python} onPick={(p) => onSetInterpreter("python", p)} onProbe={onProbe ? 探 : undefined} />

      {/* 参考：本机注册过的 kernelspec。**它只是帮你填上面那两个框**，不是机制 */}
      {!remote && target.kernels.length > 0 ? (
        <details className="kernel-ref">
          <summary>{tf("参考：本机注册过的 Jupyter 内核（{0}）", target.kernels.length)}</summary>
          <ul className="kernel-list">
            {target.kernels.map((k) => (
              <li key={k.dir} className="kernel">
                <span className="name">{k.displayName}</span>
                <span className="sub">{k.language ?? t("语言未声明")}</span>
                <p className="kernel-exe">{k.executable ?? t("（kernel.json 里没有 argv[0]）")}</p>
              </li>
            ))}
          </ul>
          {target.shadowed.length > 0 ? (
            <p className="caveat">
              {tf(
                "⚠ 有 {0} 个同名内核被前面的挡住了：{1}",
                target.shadowed.length,
                target.shadowed.map((x) => ` ${x.name}（${x.dir}）`).join("；"),
              )}
            </p>
          ) : null}
          {target.problems.length > 0 ? (
            <p className="caveat">
              {tf(
                "⚠ 有 {0} 条注册项读不出来：{1}",
                target.problems.length,
                target.problems.map((x) => ` ${x.dir}——${x.reason}`).join("；"),
              )}
            </p>
          ) : null}
          <div className="state-action">
            <Button variant="primary" size="sm" onClick={target.onRefresh}>
              {t("重新扫描")}
            </Button>
          </div>
        </details>
      ) : null}
    </Section>
  )
}

export function AppearancePanel() {
  const theme = useStore($theme)
  const workStepMode = useStore($workStepMode)
  const chatSize = useStore($chatSize)
  const lang = useStore($lang)
  const accent = useStore($accent)
  const background = useStore($background)
  const chatColor = useStore(chatBackground.store)
  const settingsColor = useStore(settingsBackground.store)
  return (
    <Section>
      {/**
        * **双语**（2026-08-13，作者：*「设置里面，其实可以增加一个双语模式，
        * 我们其实可以默认是英语模式，然后有中英双语的一个按钮。」*）。
        *
        * 与主题同一副形状（`radiogroup` + 两颗），因为它们是同一类东西：
        * **这一台机器上这个人怎么看这个应用**。
        *
        * **两个选项都写自己的母语**（`中文` / `English`），不写
        * 「Chinese / English」——一个看不懂当前语言的人，正是最需要这颗按钮的人。
        * 这是本地化里最老的一条：语言选择器**永远不跟着界面语言走**。
        */}
      <Row
        name={t("语言")}
        desc={t("界面语言。")}
      >
        <div className="theme-choices" role="radiogroup" aria-label={t("语言")}>
          {(["zh", "en"] as const).map((v) => (
            <Button
              key={v}
              variant={lang === v ? "primary" : "secondary"}
              size="sm"
              role="radio"
              aria-checked={lang === v}
              onClick={() => setLang(v)}
              /**
               * **这两个字永远不翻**，所以在 DOM 上说清楚。
               *
               * 语言选择器写自己的母语是本地化最老的一条：一个看不懂当前语言的人，
               * 正是最需要这颗按钮的人。写成「Chinese」，中文用户在英文界面上
               * 就找不着回去的路。
               *
               * 标记出来是为了让「英文界面上不许有汉字」那条扫描
               * **有一个说得出理由的例外**，而不是在测试里硬编一个「中文」白名单——
               * 例外写在被例外的那个东西上，才不会随着文案改动而失效。
               */
              data-native-name
            >
              {v === "zh" ? "中文" : "English"}
            </Button>
          ))}
        </div>
      </Row>
      <Row
        name={t("主题")}
        desc={
          theme === "system"
            ? /* 「跟随系统」四个字不回答「所以现在到底是哪个」。**说出来，别让人猜。** */
              tf(
                "跟随系统——系统当前是{0}",
                resolveTheme("system") === "dark" ? t("暗色") : t("亮色"),
              )
            : t("跟随系统：随系统外观自动切换。")
        }
      >
        <div className="theme-choices" role="radiogroup" aria-label={t("主题")}>
          {THEME_OPTIONS.map((o) => (
            <Button
              key={o.value}
              variant={theme === o.value ? "primary" : "secondary"}
              size="sm"
              role="radio"
              aria-checked={theme === o.value}
              onClick={() => setTheme(o.value)}
            >
              {t(o.label)}
            </Button>
          ))}
        </div>
      </Row>
      <Row name={t("主题色")} desc={t("主动作、选中态与正在运行的标记都用它。")}>
        <AppearanceColorControl kind="accent" value={accent} onChange={setAccent} />
      </Row>
      <Row name={t("背景色")} desc={t("侧边栏与顶部栏的底色，随明暗主题调整深浅。")}>
        <AppearanceColorControl kind="background" value={background ?? DEFAULT_BACKGROUND} onChange={setBackground} selected={background !== null} onReset={() => setBackground(null)} />
      </Row>
      <Row name={t("对话内容背景色")} desc={t("对话区域的底色。")}>
        <AppearanceColorControl kind="chat" value={chatColor ?? DEFAULT_CONTENT_BACKGROUND} onChange={chatBackground.set} selected={chatColor !== null} onReset={() => chatBackground.set(null)} />
      </Row>
      <Row name={t("设置页背景色")} desc={t("设置内容区域的底色。")}>
        <AppearanceColorControl kind="settings" value={settingsColor ?? DEFAULT_CONTENT_BACKGROUND} onChange={settingsBackground.set} selected={settingsColor !== null} onReset={() => settingsBackground.set(null)} />
      </Row>
      <Row name={t("工作步骤展示")} desc={workStepMode === "simple" ? t("简洁：过程默认收起，按需展开") : t("标准：过程默认展开")}>
        <div className="theme-choices" role="radiogroup" aria-label={t("工作步骤展示")}>
          {(["simple", "standard"] as const).map((mode) => (
            <Button
              key={mode}
              variant={workStepMode === mode ? "primary" : "secondary"}
              size="sm"
              role="radio"
              aria-checked={workStepMode === mode}
              onClick={() => setWorkStepMode(mode)}
            >
              {mode === "simple" ? t("简洁") : t("标准")}
            </Button>
          ))}
        </div>
      </Row>
      <Row name={t("对话字号")} desc={t("调整对话正文、行高与图标大小。")}>
        <div className="chat-size-control">
          <input
            id="chat-font-size"
            className="control chat-size-slider"
            type="range"
            min={13}
            max={19}
            step={1}
            value={chatSize}
            aria-label={t("对话字号")}
            onChange={(event) => setChatSize(Number(event.currentTarget.value))}
          />
          <output htmlFor="chat-font-size">{chatSize}px</output>
        </div>
      </Row>
    </Section>
  )
}

/**
 * **App 的默认工作目录**（2026-08-12，作者要的）。
 *
 * 作者：*「设置里面，其实要增加一个就是 App 默认设置的工作目录，
 * 也就是初始化的目录，windows 的话就默认设置在桌面吧，
 * mac 默认家目录下设置一个 `DAWN` 的目录就行。」*
 *
 * **两处用它**：没给工作目录的那些对话落在这儿（此前落在应用数据目录里——
 * 一个用户永远找不到的地方），以及选文件夹时从这儿起步。
 */
export function WorkspacePanel({
  path,
  isDefault,
  onPick,
  onReset,
  download,
}: {
  path: string
  /** 是不是系统给的默认值。**「我没配过」与「我配的就是它」是两回事** */
  isDefault: boolean
  onPick: () => void
  onReset: () => void
  /**
   * 下载目录（2026-08-18，作者定的②）。**读不到就不画这一格**——
   * 摆一个猜出来的路径比不摆更坏，它会指错地方。
   */
  download?:
    | { path: string; isDefault: boolean; onPick: () => void; onReset: () => void }
    | undefined
}) {
  return (
    <Section>
      <Row
        name={t("默认工作目录")}
        desc={
          isDefault
            ? t("未设置，使用系统默认。新对话的默认目录。")
            : t("新对话的默认目录。")
        }
      >
        <div className="ws-setting">
          <code className="ws-setting-path">{path}</code>
          <Button variant="primary" size="sm" onClick={onPick}>
            {t("换一个")}
          </Button>
          {/* **配过才给「恢复默认」**：没配过时它点了什么都不会变 */}
          {isDefault ? null : (
            <Button variant="text" size="sm" onClick={onReset}>
              {t("恢复默认")}
            </Button>
          )}
        </div>
      </Row>

      {/**
        * **下载目录**（作者 2026-08-18 定的②：*「在设置里面，有一个工作目录，
        * 其实这里面可以设置一个下载目录」*）。
        *
        * 后端从批 4a 起就有 `getDownloadDir` / `setDownloadDir`，
        * **但界面上一个入口都没有**——于是从服务器拉下来的文件落到哪儿，
        * 只能靠猜。「看不见的能力等于不存在」，这个项目为它栽过两次。
        *
        * ## 两颗按钮的文案为什么跟上面那一格不一样
        *
        * 上面那颗叫「换一个」。**同一屏上出现两颗「换一个」，按名字就找不准了**
        * ——读屏的「按标签跳转」、Playwright 的 `getByRole(name)`、
        * 以及人脑里的「点那个写着 X 的」，三者都是子串匹配。
        *
        * **「下载」与「文件」这两个词都不许出现在这两颗按钮上**，
        * 两条都是扫描当场抓出来的、我自己撞的：
        *   - 文件面板上那颗按钮就叫「下载」，而坞不随左半的屏切换而收起
        *     （Q3，作者选的乙）——**它和这一屏真的会同时在场**，
        *     于是「换个下载目录」把那颗按钮整个包在里面了；
        *   - 侧栏那个去处叫「文件」，于是退而求其次的「换个文件夹」又撞了一次。
        *
        * 而「恢复默认」这一颗改叫「恢复系统默认」也不只是为了躲开撞名：
        * **两个默认值的性质不同**。工作目录的默认是 DAWN 自己挑的（`~/DAWN`），
        * 下载目录的默认是**系统那个**（`app.getPath("downloads")`，
        * mac 上是 `~/Downloads`，Windows 上是它自己的下载文件夹，
        * 而且跟得上你改过的系统设置）。这件事由上面那句 `desc` 说全——
        * **说明文字里说得清的，就不要挤进按钮文案**。
        */}
      {download ? (
        <Row
          name={t("下载目录")}
          desc={
            download.isDefault
              ? t("未设置，使用系统下载文件夹。")
              : t("从服务器拉下来的文件落在这儿。")
          }
        >
          <div className="ws-setting">
            <code className="ws-setting-path">{download.path}</code>
            <Button variant="primary" size="sm" onClick={download.onPick}>
              {t("另选一处")}
            </Button>
            {download.isDefault ? null : (
              <Button variant="text" size="sm" onClick={download.onReset}>
                {t("恢复系统默认")}
              </Button>
            )}
          </div>
        </Row>
      ) : null}
    </Section>
  )
}

/**
 * 设置的两栏外壳（2026-08-12，作者要的）。
 *
 * 作者：*「我们自己的设置，比较枯燥乏味，每一项的设置，以及设置的内容，
 * 都比较乏味，看不出太大的层次。」*
 *
 * 他指的是**层次**，而不是配色——上一版是一长条平铺的 section，
 * 从「外观」一路滚到「模型服务」，**没有任何东西告诉你这里一共有几块、
 * 你现在在哪一块**。左边一列分类就是那个东西。
 *
 * ## 只放我们真有的
 *
 * 截图里那份有十一项（账户管理 / 记忆 / 安全中心 …）。
 * **我们没有那些**，照抄一个点进去是空的列表比没有更坏——
 * 这里只列真的能配的四块。
 */
export interface SettingsSection {
  id: string
  title: string
  icon: React.ReactNode
  body: React.ReactNode
  /** 分组标题（2026-08-23，「扩展」那一组）：同一组连着写，组名只在第一项前画一次 */
  group?: string | undefined
  /** 行尾的计数（技能 / 子 agent 那两个数从侧栏搬过来的） */
  count?: number | undefined
}

export function SettingsShell({
  sections,
  selected,
  onSelect,
  onCollapse,
}: {
  sections: SettingsSection[]
  /** 受控：外面（命令面板、侧栏）要能直接指到某一类 */
  selected?: string | undefined
  onSelect?: ((id: string) => void) | undefined
  /**
   * 收回那一栏（2026-09-16）。**可选**——整页在「连不上」那条路上也会出现，
   * 那时没有栏可以收回去，就不画这颗。
   * 「看不见的能力等于不存在」的反面同样成立：**没有的能力不许画一颗按钮**。
   */
  onCollapse?: (() => void) | undefined
}) {
  const [自己的, 设自己的] = useState(sections[0]?.id)
  const 选中 = selected ?? 自己的
  const 当前 = sections.find((s) => s.id === 选中) ?? sections[0]
  const transitionRef = useSettingsTransition(当前?.id ?? "empty", "page")
  if (!当前) return null
  const 选 = (id: string) => {
    设自己的(id)
    onSelect?.(id)
  }
  return (
    <div className="settings-shell">
      <nav className="settings-nav" aria-label={t("设置分类")}>
        {sections.map((s, i) => (
          <Fragment key={s.id}>
            {s.group && sections[i - 1]?.group !== s.group ? <p className="settings-nav-group">{s.group}</p> : null}
            <Button
              variant="ghost"
              size="sm"
              className={`row settings-nav-item${s.id === 当前.id ? " current" : ""}`}
              aria-current={s.id === 当前.id ? "page" : undefined}
              onClick={() => 选(s.id)}
            >
              {s.icon}
              <span className="name">{s.title}</span>
              {s.count !== undefined ? <span className="side-count" aria-hidden="true">{s.count}</span> : null}
            </Button>
          </Fragment>
        ))}
      </nav>
      {/**
        * **右边只画选中那一块**，不是全都画出来再滚动到位——
        * 后者会让「我在哪一块」这件事重新变得说不清。
        */}
      <div className="settings-body" ref={transitionRef}>
        <div className="settings-body-head">
          <h1 className="settings-body-title">
            <span className="settings-title-icon" aria-hidden="true">{当前.icon}</span>
            {当前.title}
          </h1>
          {/**
            * **文案是「收回」不是「收起」**（2026-09-16，`design-contract` 当场抓的）：
            * 「收起」是「收起面板」（底部终端那颗）与「收起添加模型服务」的子串，
            * 而 `getByRole(name)` 按名字找是子串匹配——一个名字指向三个按钮。
            * 那两处都在用各自最准的说法，该让的是这个新来的。
            */}
          {onCollapse ? (
            <Button variant="ghost" size="sm" className="settings-collapse" onClick={onCollapse}>
              {t("收回")}
            </Button>
          ) : null}
        </div>
        {当前.body}
      </div>
    </div>
  )
}

import type { CredentialState } from "./state/catalog.js"
export type { CredentialState }

/** 一个 provider 的连接设置。**密钥不在里面**——它在钥匙串里 */
export interface Connection {
  baseUrl?: string
  api?: string
  models?: string[]
}

/**
 * **Anthropic 协议的地址多带了 `/v1`**（2026-09-21）。有就回去掉之后的地址，没有回 `undefined`。
 *
 * pi 0.86 起这条协议交给 `@anthropic-ai/sdk`，它自己拼 `/v1/messages`：
 * 按 OpenAI 的老习惯填成 `https://x/v1`，请求就打到 `/v1/v1/messages`、404。
 * 作者定的是**提醒，不替他削**——削掉等于替人猜他的网关长什么样。
 *
 * 协议以**填了的为准**；没填（留空＝自动）才看 pi 的目录说这家是不是整家都走它。
 */
export function anthropic地址多了v1(
  baseUrl: string | undefined,
  api: string | undefined,
  整家走Anthropic: boolean,
): string | undefined {
  const 地址 = baseUrl?.trim()
  if (!地址) return undefined
  const 走 = api?.trim() ? api.trim() === "anthropic-messages" : 整家走Anthropic
  if (!走) return undefined
  return /^(.*?)\/v1\/?$/.exec(地址)?.[1]
}

/** 上面那条的一句话。**收起的摘要下、编辑器里、自定义端点里说的是同一句** */
function V1提醒({ 改成 }: { 改成: string }) {
  return (
    <p className="caveat">
      ⚠ {tf("这个服务走 Anthropic 协议，地址末尾不要带 /v1——请求会打到 /v1/v1/messages、报 404。改成 {0}", 改成)}
    </p>
  )
}

/**
 * 模型服务（2026-08-10 重做）。
 *
 * ## 上一版乱在哪
 *
 * 作者：*「pi 里面自己识别的一大堆，我感觉格式有点儿乱乱的。我觉得可以在设置里面，
 * 通过 baseUrl、api、models 分别留出可以填写的地方，然后自行填写。」*
 *
 * 上一版是**一张 39 行的表**：每一行一个 key 输入框、一个「改地址」折叠，
 * 而其中 38 行是你根本没用、也不打算用的。**「我配过谁」和「我能配谁」
 * 挤在同一张表里**，于是两个问题都答得含糊。
 *
 * 现在分成两件事：
 *   - **上面是你配过的**，一条一行摘要（地址 · 几个模型 · key 配没配），
 *     点开能改**任何一项**
 *   - **下面是一个「添加」入口**，二选一：从 pi 认识的列表里挑（只问 key），
 *     或者填一个自定义端点（名字 / 地址 / 协议 / 模型 / key）
 *
 * ## 为什么每一个的地址都能改
 *
 * 作者在 platform.kimi.com 买了按量 API，填进 `kimi-coding` 之后 401——
 * **pi 自带的那个地址是 Kimi For Coding 订阅线**，与他买的不是一条路。
 * **「pi 自带地址」不等于「这个地址对你也对」。**
 */
export function SettingsPanel({
  providers,
  known,
  knownProblem,
  modelsOf,
  needsBaseUrl,
  anthropicProtocol,
  connections,
  onSaveConnection,
  onTest,
  credentials,
  onSet,
  onDelete,
  unusable,
}: {
  /** 本配置实际用到的 provider id（pi 的 provider，如 deepseek / anthropic） */
  providers: string[]
  /**
   * pi 认识的全部 provider。**`providers` 是「我配过谁」，这个是「我能配谁」**——
   * 作者机器上前者是 1，后者是 39。
   */
  known: string[]
  /** 目录取不到时的原因。**不返回一个短清单**——缺失不等于不支持 */
  knownProblem?: string | undefined
  /** 该 provider 在模型目录里有哪些模型。一行摘要上那个「几个模型」就是它 */
  modelsOf: (providerId: string) => string[]
  /**
   * **地址 pi 不自带的那几个**（Bedrock / Azure / Vertex / Cloudflare×2 /
   * opencode×2 / radius）。它们跟账号、区域、项目走，只能由人填——
   * 摘要上因此要显眼地写「还没填地址」，而不是装作一切正常。
   */
  needsBaseUrl?: readonly string[] | undefined
  /** 整家都走 Anthropic 协议的那几个（7.35）。地址带 `/v1` 时据此提醒 */
  anthropicProtocol?: readonly string[] | undefined
  /** 已经写下的连接设置。**只装写过的**，没写过的没有键 */
  connections?: Record<string, Connection> | undefined
  /** 全量替换一个 provider 的连接设置。**三样全空 = 取消覆盖** */
  /** 回传 promise 的话，「添加自定义端点」会等它落地再存 key（B9：存 key 当场去端点验一句，端点得先写下） */
  onSaveConnection: (providerId: string, conn: Connection) => void | Promise<unknown>
  /** 「测试连通」：用填着、还没保存的 key 问一句（协议 8.7）。不给就不画那颗按钮 */
  onTest?: 测试 | undefined
  credentials: CredentialState
  onSet: (providerId: string, secret: string) => void | Promise<unknown>
  onDelete: (providerId: string) => void | Promise<unknown>
  /** 配了却建不出 agent 的那些及其理由（`getProviders.unusable`，B8）——摘要上的「⚠ 没有模型」只说了现象 */
  unusable?: readonly { providerId: string; reason: string; soft?: boolean | undefined; kind?: "catalog" | "key" | undefined; i18n?: FaultI18n | undefined }[] | undefined
}) {
  /**
   * **这台机器上「配过」的服务。** 三个来源合一：
   * 配置里被 agent 用着的、填过 key 的、写过连接设置的。
   *
   * 少任何一个来源都会漏掉一类：只看配置漏掉「填了 key 就能用」的那些，
   * 只看凭证漏掉不要 key 的自建端点。
   */
  const broken = credentials.broken ?? []
  // 解不开的也要有一行——不然那句「需要重新填写」指着一个不存在的地方，也没处按「移除」
  const 已配置 = [
    ...new Set([...providers, ...credentials.configured, ...broken, ...Object.keys(connections ?? {})]),
  ].sort()
  const [展开的, set展开] = useState<string | undefined>(undefined)

  return (
    <Section
      className="set-section-bare"
      desc={
        credentials.encrypted !== false ? (
          t("密钥保存在系统安全存储中，不回显。")
        ) : (
          /* **加密状态如实告知。** 没有 keychain 时它是明文，这必须是警告而不是说明 */
          <span className="caveat">{t("⚠ 系统未提供安全存储，凭证将以明文保存在用户数据目录")}</span>
        )
      }
    >
      {broken.length ? (
        <p className="caveat">{tf("这些服务的 key 解不开了，需要重新填写：{0}（应用更新后系统钥匙串换了身份，上一版存的 key 就读不出来了——签名发布后不会再有）", broken.join("、"))}</p>
      ) : null}
      {已配置.length === 0 ? (
        /**
         * **空的时候要说清下一步在哪。**
         *
         * 2026-08-10 起默认配置不再摆 deepseek（那会给「只能配 deepseek」的
         * 错觉），所以第一次打开这里就是空的——那一刻更要有一句话。
         */
        <p className="empty">
          {known.length > 0
            ? tf("还没有配置任何模型服务。可从 {0} 家内置服务中选择，也可以添加自定义端点。", known.length)
            : t("还没有配置任何模型服务。点击「添加模型服务」配置自定义端点。")}
        </p>
      ) : (
        已配置.map((id) => (
          <服务
            key={id}
            id={id}
            展开={展开的 === id}
            onToggle={() => set展开((x) => (x === id ? undefined : id))}
            isSet={credentials.configured.includes(id)}
            models={modelsOf(id)}
            conn={connections?.[id] ?? {}}
            必须填地址={Boolean(needsBaseUrl?.includes(id))}
            整家走Anthropic={Boolean(anthropicProtocol?.includes(id))}
            pi认识={known.includes(id)}
            problem={(() => {
              // 理由按当前语言（B15）：带 msgid 的翻一遍；老后端只给 reason 的照旧显示
              const u = unusable?.find((x) => x.providerId === id)
              return u ? { 话: u.i18n ? tf(u.i18n.msgid, ...u.i18n.args) : u.reason, soft: Boolean(u.soft) } : undefined
            })()}
            onSaveKey={(secret) => onSet(id, secret)}
            onDeleteKey={() => onDelete(id)}
            onSaveConn={(c) => onSaveConnection(id, c)}
            onRemove={async () => {
              // **两处都要清**：钥匙串里的 key（解不开的那份密文也是 key，不删它就永远列在「解不开」里），和配置里的那一段
              if (credentials.configured.includes(id) || broken.includes(id)) await onDelete(id)
              if (connections?.[id]) await onSaveConnection(id, {})
              set展开(current => current === id ? undefined : current)
            }}
          />
        ))
      )}

      {knownProblem ? (
        <p className="caveat">{tf("无法加载内置模型服务。{0}", knownProblem)}</p>
      ) : null}

      <添加模型服务
        可挑={known.filter((id) => !已配置.includes(id))}
        needsBaseUrl={needsBaseUrl}
        onTest={onTest}
        configured={已配置}
        onSaveConnection={onSaveConnection}
        onAddKey={async (id, secret) => {
          await onSet(id, secret)
          set展开(id)
        }}
      />
    </Section>
  )
}

/**
 * 一条已配置的服务：**一行摘要 + 点开就能改任何一项**。
 *
 * 折叠用**条件渲染**而不是 `<details>`：`<details>` 收起时子元素仍在 DOM 里，
 * 于是「看不见」和「不存在」在测试里长得一模一样——2026-08-10 已经为此
 * 改过一次断言。这里干脆让它们真的不同。
 */
function 服务({
  id,
  展开,
  onToggle,
  isSet,
  models,
  conn,
  必须填地址,
  整家走Anthropic,
  pi认识,
  problem,
  onSaveKey,
  onDeleteKey,
  onSaveConn,
  onRemove,
}: {
  id: string
  展开: boolean
  onToggle: () => void
  isSet: boolean
  models: readonly string[]
  conn: Connection
  必须填地址: boolean
  整家走Anthropic: boolean
  pi认识: boolean
  /**
   * 后端说的「为什么建不出 agent」。**收起时也要在**——点开才看见等于没有。
   * `soft` = 「没能判定」（B9：超时、连不上），不是错误。
   */
  problem?: { 话: string; soft: boolean } | undefined
  onSaveKey: (secret: string) => void | Promise<unknown>
  onDeleteKey: () => void | Promise<unknown>
  onSaveConn: (conn: Connection) => void | Promise<unknown>
  onRemove: () => Promise<void>
}) {
  return (
    <div className={`svc${展开 ? " open" : ""}`}>
      {/**
        * **整行可点，且写着「设置」两个字。**
        * 今天已经为「看不见的能力等于不存在」栽过三次——
        * 一个光秃秃的三角不算入口。
        */}
      <Button
        variant="ghost"
        size="inline"
        className="svc-head svc-provider"
        aria-expanded={展开}
        onClick={onToggle}
      >
        <span className="svc-brand"><ServiceMark provider={id} /></span>
        <span className="svc-name">{id}</span>
        <span className="svc-sum">{摘要({ conn, models, isSet, 必须填地址 })}</span>
        <span className="svc-toggle">{展开 ? t("收起") : t("配置它")}<下拉图标 /></span>
      </Button>
      {/* hard 是红的 `.caveat`；soft 是中性的 `.hint`、不带 ⚠（2026-09-01 终审 F7）——「没能判定」说成错误，人会去改一把好 key */}
      {problem ? (problem.soft ? <p className="hint">{problem.话}</p> : <p className="caveat">⚠ {problem.话}</p>) : null}
      {/**
        * **收起时也要在**：升级前存下的 `…/v1` 不会自己跳出来，人只会看见对话里一个 404。
        * 点开之后换编辑器里那句（跟着输入框走），这里不再重复——两句一样的话等于没有判据。
        */}
      {(() => {
        const 改成 = 展开 ? undefined : anthropic地址多了v1(conn.baseUrl, conn.api, 整家走Anthropic)
        return 改成 === undefined ? null : <V1提醒 改成={改成} />
      })()}
      {展开 ? (
        <服务编辑器
          id={id}
          isSet={isSet}
          conn={conn}
          必须填地址={必须填地址}
          整家走Anthropic={整家走Anthropic}
          pi认识={pi认识}
          onSaveKey={onSaveKey}
          onDeleteKey={onDeleteKey}
          onSaveConn={onSaveConn}
          onRemove={onRemove}
        />
      ) : null}
    </div>
  )
}

/**
 * 那一行摘要。**三件事，各自都是能出错的那一件**：
 * 打到哪个地址、有几个模型可选、key 填没填。
 *
 * 用 `·` 隔开而不是三个标签：这一行是**扫**的，不是读的。
 */
function 摘要({
  conn,
  models,
  isSet,
  必须填地址,
}: {
  conn: Connection
  models: readonly string[]
  isSet: boolean
  必须填地址: boolean
}): string {
  const 地址 = conn.baseUrl
    ? conn.baseUrl.replace(/^https?:\/\//, "")
    : 必须填地址
      ? t("⚠ 还没填地址")
      : t("pi 自带地址")
  /**
   * **「0 个模型」要显眼。** 它意味着这个服务在对话里选不到任何东西，
   * 而那正是「我明明配了却用不上」的第一现场。
   */
  const 模型 = models.length > 0 ? tf("{0} 个模型", models.length) : t("⚠ 没有模型")
  return [地址, 模型, isSet ? t("已填 key") : t("没填 key")].join(" · ")
}

/** 编辑器里的一格：**名字 + 一句为什么 + 控件**，与 `Row` 同一个读法 */
function 字段({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string
  hint: React.ReactNode
  htmlFor?: string
  children: React.ReactNode
}) {
  return (
    <div className="svc-field">
      {htmlFor ? (
        <label className="svc-field-name" htmlFor={htmlFor}>
          {label}
        </label>
      ) : (
        <span className="svc-field-name">{label}</span>
      )}
      <p className="hint">{hint}</p>
      {children}
    </div>
  )
}

function connectionProblem(conn: Connection): string | undefined {
  if ((conn.baseUrl?.length ?? 0) > providerLimits.baseUrl) return tf("端点地址最多 {0} 个字符", providerLimits.baseUrl)
  if ((conn.api?.length ?? 0) > providerLimits.api) return tf("协议名称最多 {0} 个字符", providerLimits.api)
  if ((conn.models?.length ?? 0) > providerLimits.models) return tf("最多填写 {0} 个模型", providerLimits.models)
}

function ProviderError({ message }: { message: string }) {
  const alert = useRef<HTMLParagraphElement>(null)
  // A long form can put a new error below the bottom of a small window.
  useLayoutEffect(() => { alert.current?.scrollIntoView?.({ block: "nearest" }) }, [message])
  return <p ref={alert} role="alert" className="caveat">{message}</p>
}

function useProviderChange(open = true) {
  const [pending, setPending] = useState<"save" | "remove">()
  const [error, setError] = useState<string>()
  const visible = useRef(open)
  useLayoutEffect(() => {
    visible.current = open
    return () => { visible.current = false }
  }, [open])
  async function run(change: () => void | Promise<unknown>, action: "save" | "remove" = "save") {
    if (pending) return
    setPending(action)
    setError(undefined)
    try {
      await change()
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      // The dialog or editor may have been closed during a slow write.
      if (visible.current) setError(message)
      else note(message)
    } finally {
      setPending(undefined)
    }
  }
  return { busy: !!pending, saving: pending === "save", error, run, setError }
}

/**
 * 点开之后的编辑器：**四样都能改**。
 *
 * key 与另外三样存在两个地方（钥匙串 / `providers.yaml`），但**只有一个保存按钮**——
 * 「存在哪」是我们的实现细节，不该变成用户要按两次的理由。
 */
function 服务编辑器({
  id,
  isSet,
  conn,
  必须填地址,
  整家走Anthropic,
  pi认识,
  onSaveKey,
  onDeleteKey,
  onSaveConn,
  onRemove,
}: {
  id: string
  isSet: boolean
  conn: Connection
  必须填地址: boolean
  整家走Anthropic: boolean
  pi认识: boolean
  onSaveKey: (secret: string) => void | Promise<unknown>
  onDeleteKey: () => void | Promise<unknown>
  onSaveConn: (conn: Connection) => void | Promise<unknown>
  onRemove: () => Promise<void>
}) {
  const [key, setKey] = useState("")
  const [baseUrl, setBaseUrl] = useState(conn.baseUrl ?? "")
  const [api, setApi] = useState(conn.api ?? "")
  const [models, setModels] = useState((conn.models ?? []).join(", "))
  const { busy, saving, error, run, setError } = useProviderChange()
  // 跟着输入框走：改掉 `/v1` 的那一下它就消失，不用先保存才知道改对了没
  const 改成 = anthropic地址多了v1(baseUrl, api, 整家走Anthropic)

  return (
    <form
      className="svc-body"
      onSubmit={(e) => {
        e.preventDefault()
        if (busy) return
        /**
         * key 与连接设置分两处存，但**一次保存两处都落地**。
         *
         * **先落连接，落完再存 key**（2026-09-01 终审 F1，与「添加自定义端点」同一条理由）：存 key 会当场
         * 往端点问一句（B9），连接还没写下就问到 pi 自带的那个地址上——kimi 换按量线那次，
         * 好 key 会被订阅线的 401 说成「验证失败」，向导里还会把人拦住。
         *
         * 存 key 要等对方回一句（最多 8 秒），这几秒按钮灰着、框里的字留着（F3）：
         * 字一清空就等于在说「好了」，而那时什么都还没好。
         */
        const k = key.trim()
        const conn = 连接({ baseUrl, api, models })
        const problem = connectionProblem(conn)
        if (problem) return setError(problem)
        void run(async () => {
          await onSaveConn(conn)
          if (k) {
            await onSaveKey(k)
            setKey("")
          }
        })
      }}
    >
      <字段
        label="API key"
        htmlFor={`cred-${id}`}
        hint={t("保存在系统安全存储中，不回显。")}
      >
        <div className="svc-line">
          <input
            id={`cred-${id}`}
            className="control"
            type="password"
            aria-label={tf("{0} 的 API key", id)}
            disabled={busy}
            value={key}
            placeholder={isSet ? t("已配置（输入新值可替换）") : t("粘贴 API key")}
            onChange={(e) => setKey(e.target.value)}
          />
          {isSet ? (
            <Button variant="text" size="sm" disabled={busy} onClick={() => void run(onDeleteKey, "remove")}>
              {t("删掉 key")}
            </Button>
          ) : null}
        </div>
      </字段>

      <字段
        label={t("端点地址")}
        htmlFor={`base-${id}`}
        hint={
          /**
           * **两种情况说两种话。**
           *
           * 「必须填」是 pi 压根不带地址；而「可以改」是**它带的那个未必对你**——
           * 2026-08-10 作者就撞上后者：`kimi-coding` 自带的是 Kimi For Coding
           * 订阅线，而他在 platform.kimi.com 买的是按量 API，两条路，结果 401。
           */
          必须填地址 ? (
            <>
              <em className="set-emph">{t("这个 provider 的地址要你自己填")}</em>
              {t("——它跟你的账号／区域／项目走，pi 没法替你填。不填就连不上。")}
            </>
          ) : (
            <>
              {t("留空就用 pi 自带的地址。")}<em className="set-emph">{t("如果你买的是另一条线")}</em>
              {t("（订阅版与按量版常常是两个端点），在这里改成你平台文档里的 base_url。")}
            </>
          )
        }
      >
        <input
          id={`base-${id}`}
          disabled={busy}
          className="control mono"
          aria-label={tf("{0} 的端点地址", id)}
          value={baseUrl}
          placeholder={t("例如 https://api.example.com/v1")}
          onChange={(e) => setBaseUrl(e.target.value)}
        />
        {改成 === undefined ? null : <V1提醒 改成={改成} />}
      </字段>

      <字段
        label={t("协议")}
        htmlFor={`api-${id}`}
        hint={t("留空自动判断；自建 OpenAI 兼容端点通常为 openai-completions。")}
      >
        <input
          id={`api-${id}`}
          disabled={busy}
          className="control mono"
          aria-label={tf("{0} 的协议", id)}
          value={api}
          placeholder="openai-completions"
          onChange={(e) => setApi(e.target.value)}
        />
      </字段>

      <字段
        label={t("模型清单")}
        htmlFor={`models-${id}`}
        hint={
          pi认识 ? (
            <>{t("逗号分隔；留空使用内置目录。")}</>
          ) : (
            <>
              {t("用逗号隔开。")}<em className="set-emph">{t("自建端点必须写")}</em>
              {t("——pi 猜不出你的端点上跑着什么，不写的话模型选择器会是空的。")}
            </>
          )
        }
      >
        <input
          id={`models-${id}`}
          disabled={busy}
          className="control mono"
          aria-label={tf("{0} 的模型清单", id)}
          value={models}
          placeholder="local-7b, local-70b"
          onChange={(e) => setModels(e.target.value)}
        />
      </字段>

      {error && <ProviderError message={error} />}
      <div className="svc-actions">
        <Button type="submit" variant="primary" size="sm" disabled={busy}>
          {/* 与向导同一句：只写「正在保存」看着像卡死 */}
          {saving ? t("正在保存并验证 key…") : t("保存")}
        </Button>
        <Button variant="text" size="sm" disabled={busy} onClick={() => void run(onRemove, "remove")}>
          {t("移除这个服务")}
        </Button>
      </div>
    </form>
  )
}

/** 三个输入框 → 一份连接设置。**空的不给字段**：空串与「没写」是两回事 */
function 连接({
  baseUrl,
  api,
  models,
}: {
  baseUrl: string
  api: string
  models: string
}): Connection {
  const list = models
    .split(/[,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
  return {
    ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
    ...(api.trim() ? { api: api.trim() } : {}),
    ...(list.length > 0 ? { models: list } : {}),
  }
}

/** 自定义端点的名字：与 `config/writer.ts` 的 `ID` 同一条规则 */
const 名字规则 = /^[a-z0-9][a-z0-9-]{0,31}$/

/**
 * 添加一个模型服务（2026-08-10）。
 *
 * 作者要的形态：*「一个「添加」入口，二选一。」*
 *
 * 两条路的差别不是排版，是**你知道多少**：
 *   - pi 认识它 → 地址、协议、模型目录它都有，**只缺一把钥匙**
 *   - pi 不认识 → 四样都得你说，尤其是模型清单：**pi 猜不出你的端点上跑着什么**
 */
/**
 * 保存 key 之后那次自动验证（B9）**确定是 key 不对**时的那句话；否则 `undefined`（2026-09-28，作者要它弹出来）。
 * 只认 `kind: "key"` 且不是 `soft`：「没能判定」（超时、连不上）弹成报错，人会去改一把好 key——那一种照旧只在行下写中性的一句。
 */
export function key没通过(
  unusable: readonly { providerId: string; reason: string; soft?: boolean | undefined; kind?: string | undefined; i18n?: { msgid: string; args: (string | number)[] } | undefined }[] | undefined,
  providerId: string,
): string | undefined {
  const u = unusable?.find((x) => x.providerId === providerId && x.kind === "key" && !x.soft)
  return u ? (u.i18n ? tf(u.i18n.msgid, ...u.i18n.args) : u.reason) : undefined
}

/** 「测试连通」那一问的请求与回话（协议 8.7 `testProviderKey`，2026-09-28） */
export type 测试请求 = { providerId: string; secret: string; baseUrl?: string; api?: string; model?: string }
export type 测试回话 =
  | { ok: true; model: string; ms: number }
  | { ok: false; soft: boolean; message: string; i18n?: { msgid: string; args: (string | number)[] } | undefined }
export type 测试 = (req: 测试请求) => Promise<测试回话>

/**
 * **「测试连通」**（2026-09-28 作者要的：*「添加模型的时候，应该有一个测试按钮，测试 API 是否是通的」*）。
 *
 * 用填着、还没保存的 key 真发一次 1 token——与保存后那次自动验证同一句话、同一套归类，只是不落盘。
 * 结果就写在按钮旁边：通了带模型名与耗时；key 不对是红的 `.caveat`；没能判定（超时、连不上）是中性的 `.hint`——
 * 「没能判定」说成错误，人会去改一把好 key（2026-09-01 终审 F7 同一个理由）。
 *
 * `指纹` 是这一问依赖的输入拼起来的：**输入一改，旧结论就撤掉**——不然屏幕上那句「通了」说的是上一把 key。
 * 名字不叫「测试」：它是「测试视觉模型」的子串，按名字找按钮会指向两个东西（设计契约）。
 */
export function 测试连通({ 取请求, 指纹, onTest }: { 取请求: () => 测试请求 | string; 指纹: string; onTest: 测试 }) {
  const [在测, set在测] = useState(false)
  const [结果, set结果] = useState<测试回话 | { 缺: string } | undefined>(undefined)
  // 第几问：输入改了或又点了一次，上一问迟到的回话不许盖掉新的
  const 这一问 = useRef(0)
  useEffect(() => {
    这一问.current += 1
    set结果(undefined)
    set在测(false)
  }, [指纹])
  return (
    <div className="svc-test">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={在测}
        onClick={() => {
          const req = 取请求()
          if (typeof req === "string") return set结果({ 缺: req })
          const 第几问 = ++这一问.current
          set在测(true)
          set结果(undefined)
          onTest(req)
            .then((r) => {
              if (第几问 === 这一问.current) set结果(r)
            })
            .catch((e: unknown) => {
              if (第几问 === 这一问.current) set结果({ ok: false, soft: true, message: e instanceof Error ? e.message : String(e) })
            })
            .finally(() => {
              if (第几问 === 这一问.current) set在测(false)
            })
        }}
      >
        {在测 ? t("正在测…") : t("测试连通")}
      </Button>
      {结果 === undefined ? null : "缺" in 结果 ? (
        <span className="caveat" role="status">⚠ {结果.缺}</span>
      ) : 结果.ok ? (
        <span className="svc-test-ok" role="status">
          {tf("✓ 通了 · {0} · {1} 秒", 结果.model, (结果.ms / 1000).toFixed(1))}
        </span>
      ) : (
        <span className={结果.soft ? "hint" : "caveat"} role="status">
          {结果.soft ? "" : "⚠ "}
          {结果.i18n ? tf(结果.i18n.msgid, ...结果.i18n.args) : 结果.message}
        </span>
      )}
    </div>
  )
}

function 添加模型服务({
  可挑,
  configured,
  needsBaseUrl,
  onAddKey,
  onSaveConnection,
  onTest,
}: {
  可挑: string[]
  configured: string[]
  needsBaseUrl?: readonly string[] | undefined
  onAddKey: (providerId: string, secret: string) => Promise<void>
  onSaveConnection: (providerId: string, conn: Connection) => void | Promise<unknown>
  onTest?: 测试 | undefined
}) {
  const [开, set开] = useState(false)
  const [路, set路] = useState<"pi" | "自定义">("pi")
  const { saving, error, run, setError } = useProviderChange(开)
  const launcher = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const restoreFocus = useRef(false)
  const written = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    const modal = dialog.current
    if (modal) {
      restoreFocus.current = true
      written.current = undefined
      if (modal.showModal) modal.showModal()
      else modal.open = true
      const first = modal.querySelector("input") ?? modal.querySelector<HTMLElement>("[role=radio][aria-checked=true]")
      first?.focus()
      return () => modal.close?.()
    }
    if (restoreFocus.current) {
      restoreFocus.current = false
      launcher.current?.focus({ preventScroll: true })
    }
  }, [开])

  function add(id: string, secret: string, conn?: Connection) {
    // A retry after a key write failed may reuse this dialog's own connection.
    if (configured.includes(id) && written.current !== id) {
      setError(t("服务名已存在，请换个名字或在列表中编辑原服务。"))
      return
    }
    void run(async () => {
      if (conn) {
        await onSaveConnection(id, conn)
        written.current = id
      }
      await onAddKey(id, secret)
      set开(false)
    })
  }

  if (!开) {
    return (
      <div className="svc-add-entry">
        <Button ref={launcher} variant="primary" size="sm" disabled={saving} onClick={() => { setError(undefined); set开(true) }}>
          {t("＋ 添加模型服务")}
        </Button>
      </div>
    )
  }

  /**
   * **弹窗，不是就地展开**（2026-08-12，作者给了截图）。
   *
   * 上一版是在列表下面撑开一块。摆在弹窗里有两个实际好处，
   * 不只是长得像：
   *   - **它是一件要做完的事**：填到一半被下面的列表挤动会很难受；
   *   - **Esc 退得掉**，而就地展开那块没有「退出」这个概念。
   *
   * 壳复用远端连接那个对话框的（`.confirm-backdrop` + `.confirm`）——
   * **同一种东西不该有两套外壳**。
   */
  return (
    <dialog
      ref={dialog}
      className="confirm-backdrop svc-dialog"
      aria-label={t("添加模型服务")}
      onCancel={() => set开(false)}
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        set开(false)
      }}
    >
      <div className="confirm svc-add">
        {/* 右上角一颗 ×（作者要的）；名字不叫「关闭」——别处还有同名的 */}
        <Button variant="ghost" size="icon" className="svc-add-close" aria-label={t("收起添加模型服务")} onClick={() => set开(false)}>
          <关闭图标 />
        </Button>
        <h2 className="confirm-title">
          {t("添加模型服务")}
          {/**
            * **说清这里能加什么**（学自截图上那个 chip）。
            * 不说的话，「自定义端点」到底要什么样的地址只能靠试。
            */}
          <span className="svc-add-note">{t("只支持 OpenAI 兼容协议的端点")}</span>
        </h2>
        <fieldset className="svc-add-controls" disabled={saving}>
          <div className="svc-tabs" role="radiogroup" aria-label={t("添加方式")}>
            <Button
              variant={路 === "pi" ? "primary" : "secondary"}
              size="sm"
              role="radio"
              aria-checked={路 === "pi"}
              onClick={() => { setError(undefined); set路("pi") }}
            >
              {tf("从 pi 认识的里面挑（{0}）", 可挑.length)}
            </Button>
            <Button
              variant={路 === "自定义" ? "primary" : "secondary"}
              size="sm"
              role="radio"
              aria-checked={路 === "自定义"}
              onClick={() => { setError(undefined); set路("自定义") }}
            >
              {t("自定义端点")}
            </Button>
          </div>
          {路 === "pi" ? (
            <从列表里挑
              可挑={可挑}
              needsBaseUrl={needsBaseUrl}
              onTest={onTest}
              onAdd={(id, secret) => add(id, secret)}
            />
          ) : (
            <自定义端点
              onTest={onTest}
              onAdd={(id, conn, secret) => add(id, secret, conn)}
            />
          )}
        </fieldset>
        {saving && <p className="hint" role="status">{t("正在保存并验证 key…")}</p>}
        {error && <ProviderError message={error} />}
      </div>
    </dialog>
  )
}

/** 从 pi 认识的那一堆里挑一个，**只问 key** */
function 从列表里挑({
  可挑,
  needsBaseUrl,
  onAdd,
  onTest,
}: {
  可挑: string[]
  needsBaseUrl?: readonly string[] | undefined
  onAdd: (providerId: string, secret: string) => void
  onTest?: 测试 | undefined
}) {
  const [filter, setFilter] = useState("")
  const [选中, set选中] = useState("")
  const [key, setKey] = useState("")
  const [问题, set问题] = useState<string | undefined>(undefined)

  const 命中 = filter.trim()
    ? 可挑.filter((id) => id.toLowerCase().includes(filter.trim().toLowerCase()))
    : 可挑
  /** 筛完之后选中的那个可能已经不在列表里了——**以列表为准** */
  const 当前 = 命中.includes(选中) ? 选中 : (命中[0] ?? "")

  if (可挑.length === 0) {
    return <p className="hint">{t("内置 provider 均已配置；其他请用「自定义端点」。")}</p>
  }

  return (
    <form
      className="svc-add-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!当前) return set问题(t("先挑一个 provider"))
        /**
         * **不给一个存不下的「添加」。** key 是这条路唯一会落到磁盘上的东西，
         * 不填的话点完「添加」什么都不会发生，而界面会看起来像成功了。
         */
        if (!key.trim()) {
          return set问题(t("需要填 key。"))
        }
        set问题(undefined)
        onAdd(当前, key.trim())
      }}
    >
      <字段 label={t("挑一个")} htmlFor="pick-provider" hint={t("地址、协议与模型目录已内置，只需 key。")}>
        <div className="svc-line">
          <input
            className="control"
            value={filter}
            placeholder={t("筛选，例如 anthropic")}
            aria-label={t("筛选 provider")}
            onChange={(e) => setFilter(e.target.value)}
          />
          <select
            id="pick-provider"
            className="control"
            aria-label={t("pi 认识的 provider")}
            value={当前}
            onChange={(e) => set选中(e.target.value)}
          >
            {命中.map((id) => (
              <option key={id} value={id}>
                {id}
                {needsBaseUrl?.includes(id) ? t("（还要填地址）") : ""}
              </option>
            ))}
          </select>
        </div>
      </字段>
      <字段 label="API key" htmlFor="pick-key" hint={t("存进系统的加密存储，不写进配置文件。")}>
        <input
          id="pick-key"
          className="control"
          type="password"
          aria-label={t("新服务的 API key")}
          value={key}
          placeholder={t("粘贴 API key")}
          onChange={(e) => setKey(e.target.value)}
        />
      </字段>
      {问题 ? <p className="caveat">⚠ {问题}</p> : null}
      {onTest ? (
        <测试连通
          指纹={`${当前}\u0000${key}`}
          onTest={onTest}
          取请求={() => (!当前 ? t("先挑一个 provider") : !key.trim() ? t("需要填 key。") : { providerId: 当前, secret: key.trim() })}
        />
      ) : null}
      <div className="svc-actions">
        {/* **不叫「添加」**：那两个字是「＋ 添加模型服务」「＋ 添加服务器」的
            一部分，按名字找按钮时会同时指向三个东西——屏幕阅读器与测试都一样 */}
        <Button type="submit" variant="primary" size="sm">
          {t("加进来")}
        </Button>
      </div>
    </form>
  )
}

/**
 * 自定义端点：**四样都得你说**。
 *
 * 这条路顺带把自建的 vLLM / Ollama / 任何 OpenAI 兼容端点接了进来——
 * 它们根本不在 pi 那 40 个里，要的正是同一样东西。
 */
function 自定义端点({
  onAdd,
  onTest,
}: {
  onAdd: (providerId: string, conn: Connection, secret: string) => void
  onTest?: 测试 | undefined
}) {
  const [id, setId] = useState("")
  const [baseUrl, setBaseUrl] = useState("")
  const [api, setApi] = useState("openai-completions")
  const [models, setModels] = useState("")
  const [key, setKey] = useState("")
  const [问题, set问题] = useState<string | undefined>(undefined)
  // 自定义端点没有目录可查，只认协议框里写的
  const 改成 = anthropic地址多了v1(baseUrl, api, false)

  return (
    <form
      className="svc-add-form"
      onSubmit={(e) => {
        e.preventDefault()
        const 名 = id.trim()
        /**
         * **三样是硬的，各有各的理由**——不是为了整齐：
         * 名字要进 YAML 的键；没有地址连不上；没有模型清单，
         * 模型选择器会是空的而没有一句话解释为什么。
         */
        if (!名字规则.test(名)) {
          return set问题(t("名字只能用小写字母、数字和连字符，且不超过 32 个字符"))
        }
        if (!baseUrl.trim()) return set问题(t("要填端点地址——pi 不认识这个服务，猜不出它在哪"))
        const conn = 连接({ baseUrl, api, models })
        const problem = connectionProblem(conn)
        if (problem) return set问题(problem)
        if (!conn.models) {
          return set问题(t("要填至少一个模型 id——pi 猜不出你的端点上跑着什么"))
        }
        /**
         * **key 也是必填的，哪怕你的端点不要。**
         *
         * 2026-08-10 在真实产物上验出来的：留空之后 pi 直接拒绝调用，
         * 报的是 `No API key found for mine`。这里原本写着「本地端点常常不需要，
         * 留空即可」——**那句话是我想当然写的，而它是错的**。
         * 与其让人配完发现用不了，不如当场说清这条约束。
         */
        if (!key.trim()) {
          return set问题(
            t("需要填 key；本地端点可填任意值。"),
          )
        }
        set问题(undefined)
        onAdd(名, conn, key.trim())
      }}
    >
      <字段
        label={t("名字")}
        htmlFor="new-id"
        hint={t("用作配置键，并显示在模型选择器中。")}
      >
        <input
          id="new-id"
          className="control"
          aria-label={t("新服务的名字")}
          value={id}
          placeholder={t("例如 my-vllm")}
          onChange={(e) => setId(e.target.value)}
        />
      </字段>
      <字段 label={t("端点地址")} htmlFor="new-base" hint={t("平台文档里那个 base_url。")}>
        <input
          id="new-base"
          className="control mono"
          aria-label={t("新服务的端点地址")}
          value={baseUrl}
          placeholder="https://api.example.com/v1"
          onChange={(e) => setBaseUrl(e.target.value)}
        />
        {改成 === undefined ? null : <V1提醒 改成={改成} />}
      </字段>
      <字段
        label={t("协议")}
        htmlFor="new-api"
        hint={t("自建端点通常保持默认。")}
      >
        <input
          id="new-api"
          className="control mono"
          aria-label={t("新服务的协议")}
          value={api}
          placeholder="openai-completions"
          onChange={(e) => setApi(e.target.value)}
        />
      </字段>
      <字段
        label={t("模型清单")}
        htmlFor="new-models"
        hint={t("逗号分隔，必填。")}
      >
        <input
          id="new-models"
          className="control mono"
          aria-label={t("新服务的模型清单")}
          value={models}
          placeholder="local-7b, local-70b"
          onChange={(e) => setModels(e.target.value)}
        />
      </字段>
      <字段
        label="API key"
        htmlFor="new-key"
        hint={t("本地端点（vLLM / Ollama）可填任意值。")}
      >
        <input
          id="new-key"
          className="control"
          type="password"
          aria-label={t("新服务的 API key")}
          value={key}
          placeholder={t("粘贴 API key；本地端点填任意值")}
          onChange={(e) => setKey(e.target.value)}
        />
      </字段>
      {问题 ? <p className="caveat">⚠ {问题}</p> : null}
      {onTest ? (
        <测试连通
          指纹={[id, baseUrl, api, models, key].join("\u0000")}
          onTest={onTest}
          取请求={() => {
            // 与「加进来」同一套前置检查：缺什么就说什么，不发一个注定失败的请求
            const 名 = id.trim()
            if (!名字规则.test(名)) return t("名字只能用小写字母、数字和连字符，且不超过 32 个字符")
            if (!baseUrl.trim()) return t("要填端点地址——pi 不认识这个服务，猜不出它在哪")
            const conn = 连接({ baseUrl, api, models })
            const problem = connectionProblem(conn)
            if (problem) return problem
            const 第一个 = conn.models?.[0]
            if (!第一个) return t("要填至少一个模型 id——pi 猜不出你的端点上跑着什么")
            if (!key.trim()) return t("需要填 key；本地端点可填任意值。")
            return { providerId: 名, secret: key.trim(), baseUrl: conn.baseUrl ?? baseUrl.trim(), ...(conn.api ? { api: conn.api } : {}), model: 第一个 }
          }}
        />
      ) : null}
      <div className="svc-actions">
        {/* **不叫「添加」**：那两个字是「＋ 添加模型服务」「＋ 添加服务器」的
            一部分，按名字找按钮时会同时指向三个东西——屏幕阅读器与测试都一样 */}
        <Button type="submit" variant="primary" size="sm">
          {t("加进来")}
        </Button>
      </div>
    </form>
  )
}

/* ── ACP 适配器 ───────────────────────────────────────────────────── */

/**
 * **预置那两个**（2026-08-19）。
 *
 * 两条都是拿真适配器撞出来过的（2026-08-16 那一轮，见
 * `specs/2026-08-16-acp-runtime-design.md` 里逐条记着它们的差异），
 * 所以这里写的不是「大概是这么用的」，是**跑通过的那条命令**。
 *
 * `npx -y` 那条要求机器上有 Node。**不假装没有这个前提**——
 * 下面那句说明就写着它，而不是等人点下去看一串 ENOENT。
 */
/**
 * `remoteCapable`：它会不会把读写与命令借给 DAWN（T3，2026-08-21，真适配器上量的）。
 * 借的那个在远端会话里手能伸到服务器；不借的只能在本机干活，远端建会话时不列它。
 * `说` 里把这件事写出来——**挑之前就该知道**，不是建完会话才发现它在本机。
 */
const 预置适配器: readonly {
  agentId: string
  名: string
  command: string
  args: string[]
  remoteCapable: boolean
  说: () => string
}[] = [
  {
    agentId: "codex-acp",
    名: "Codex",
    command: "npx",
    args: ["-y", "@agentclientprotocol/codex-acp"],
    remoteCapable: false,
    说: () => `@agentclientprotocol/codex-acp · ${t("只在本机运行")}`,
  },
  {
    agentId: "claude-code-acp",
    名: "Claude Code",
    command: "npx",
    args: ["-y", "@zed-industries/claude-code-acp"],
    remoteCapable: true,
    说: () => `@zed-industries/claude-code-acp · ${t("手能到服务器：读写与命令落在远端")}`,
  },
]

/**
 * ACP 适配器（2026-08-19）。
 *
 * 作者：*「你现在要在选择模型的地方加上我们之前开发 ACP 的东西，
 * 否则岂不是白开发了。」*
 *
 * ## 为什么入口在设置里，而不在模型选择器里
 *
 * 作者说的是「选择模型的地方」，而缺的其实是**「怎么把它加进来」**——
 * 那是配置，不是选择。塞进选择器的菜单里，那个菜单就同时是
 * 「挑一个」和「造一个」两件事；而**配置这件事在这个应用里已经有一个家**
 * （设置 → 模型服务就在隔壁）。
 *
 * **加完它立刻出现在模型选择器里**，带着 ACP 标记——那一半是早就做好的。
 */

/* ── 视觉服务 ─────────────────────────────────────────────────────── */

/** `getVision` 回来的那份。**没有密钥本身**，只有配没配过 */
export interface VisionState {
  enabled: boolean
  api: string
  baseUrl?: string | undefined
  model?: string | undefined
  hasSecret: boolean
  ready: boolean
}

/**
 * 在线视觉服务（2026-08-20，作者要的；设计定案见
 * `specs/2026-08-20-视觉服务-design.md`）。
 *
 * 作者：*「给 deepseek 添加一个视觉，放在设置里面的模型选择里面，
 * 做一个选择框，是否添加视觉，选择之后才能调用。」* 并给了一张他用过的
 * 插件截图——字段与措辞照它：API 协议 / API 地址 / 模型名称 / API 密钥 /
 * 「已保存；留空表示不修改」/ 测试视觉模型。
 *
 * **全局一份，谁的目录里没声明收图谁用**——所以它放在「模型服务」
 * 这一屏里，而不是挂在某一家 provider 底下。
 *
 * 三个注入的异步函数而不是直接拿 client：**这块面板要能在单测里
 * 用假函数摆布**（与别的面板同一副做法）。
 */
export function VisionPanel({
  load,
  save,
  test,
}: {
  load: () => Promise<VisionState>
  save: (v: { enabled: boolean; baseUrl?: string; model?: string; secret?: string }) => Promise<{ ready: boolean }>
  test: () => Promise<{ ok: boolean; text: string }>
}) {
  const [态, set态] = useState<VisionState | undefined>(undefined)
  const [enabled, setEnabled] = useState(false)
  const [baseUrl, setBaseUrl] = useState("")
  const [model, setModel] = useState("")
  const [secret, setSecret] = useState("")
  const [说明, set说明] = useState<string | undefined>(undefined)
  const [测试中, set测试中] = useState(false)
  const [测试结果, set测试结果] = useState<{ ok: boolean; text: string } | undefined>(undefined)

  useEffect(() => {
    load()
      .then((v) => {
        set态(v)
        setEnabled(v.enabled)
        setBaseUrl(v.baseUrl ?? "")
        setModel(v.model ?? "")
      })
      // 读不到也要出声——**一块默认值的表单与「读失败」在屏幕上不能长一样**
      .catch((e: unknown) => set说明(`读不到视觉配置：${e instanceof Error ? e.message : String(e)}`))
    /**
     * **只在挂载时读一次**，deps 故意不含 `load`：调用方图省事传的是
     * 内联箭头，每次渲染都是新引用，进 deps 就是每帧重读一遍配置。
     */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="vision-card">
    <Section
      title={t("在线视觉服务")}
      desc={
        <>
          {t("让目录里没声明支持图片的模型（DeepSeek 等）借这个端点看图：贴进对话的图会先被它转述成文字，agent 也多一个 look_at_image 工具去看工作区里的图。")}
          {態徽章(态)}
        </>
      }
    >
      <div className="svc-field">
        <label className="svc-field-name" htmlFor="vision-enabled">
          {t("启用视觉")}
        </label>
        {/**
          * 作者要的那个选择框。**不勾 = 两条缝都不接**，一切如旧——
          * 这一格是整个功能的总闸，所以放最上面。
          */}
        <input
          id="vision-enabled"
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
      </div>

      <字段 label={t("API 协议")} htmlFor="vision-api" hint={t("目前只支持这一种；视觉端点几乎都兼容它。")}>
        {/* 只有一项也画成下拉：**留着位**，下一种协议来时这里不用改形状 */}
        <select id="vision-api" className="control" value="openai-completions" onChange={() => {}}>
          <option value="openai-completions">OpenAI Chat Completions</option>
        </select>
      </字段>

      <字段 label={t("API 地址")} htmlFor="vision-url" hint={t("兼容端点的根地址，不带 /chat/completions。")}>
        <input
          id="vision-url"
          className="control mono"
          value={baseUrl}
          placeholder="https://your-vision.example/v1"
          onChange={(e) => setBaseUrl(e.target.value)}
        />
      </字段>

      <字段 label={t("模型名称")} htmlFor="vision-model" hint={t("那个端点上的视觉模型 id。")}>
        <input
          id="vision-model"
          className="control mono"
          value={model}
          placeholder="qwen-vl-plus"
          onChange={(e) => setModel(e.target.value)}
        />
      </字段>

      <字段
        label={t("API 密钥")}
        htmlFor="vision-key"
        hint={t("密钥存在系统的安全存储里，保存后不会回显。")}
      >
        <input
          id="vision-key"
          className="control mono"
          type="password"
          value={secret}
          placeholder={态?.hasSecret ? t("已保存；留空表示不修改") : t("还没有保存密钥")}
          onChange={(e) => setSecret(e.target.value)}
        />
      </字段>

      <div className="svc-actions">
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            save({
              enabled,
              ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
              ...(model.trim() ? { model: model.trim() } : {}),
              ...(secret ? { secret } : {}),
            })
              .then(({ ready }) => {
                setSecret("")
                set测试结果(undefined)
                set说明(ready ? t("已保存，视觉服务就绪。") : t("已保存，但还没就绪——看右上角缺什么。"))
                return load().then((v) => set态(v))
              })
              .catch((e: unknown) => set说明(`保存失败：${e instanceof Error ? e.message : String(e)}`))
          }}
        >
          {t("存下来")}
        </Button>
        {/**
          * **真调一次**，与 MCP 的「试一次」同一个理由：填完配置不试一发，
          * 第一次失败会发生在正经干活的时候。发的是一块内置的红色方块——
          * 端点回「红色」就是真通了，人眼可核对。
          */}
        <Button
          variant="ghost"
          size="sm"
          disabled={测试中}
          onClick={() => {
            set测试中(true)
            set测试结果(undefined)
            test()
              .then(set测试结果)
              .catch((e: unknown) => set测试结果({ ok: false, text: e instanceof Error ? e.message : String(e) }))
              .finally(() => set测试中(false))
          }}
        >
          {测试中 ? t("正在测…") : t("测试视觉模型")}
        </Button>
      </div>
      {说明 ? <p className="hint">{说明}</p> : null}
      {测试结果 ? (
        <p className={测试结果.ok ? "hint" : "caveat"}>
          {测试结果.ok ? tf("端点回话了：{0}", 测试结果.text) : tf("测试失败：{0}", 测试结果.text)}
        </p>
      ) : null}
    </Section>
    </div>
  )
}

/** 右上那颗状态。**「未配置”不写成错误**——没配是常态，不是事故 */
function 態徽章(态: VisionState | undefined) {
  if (!态) return null
  return 态.ready ? (
    <span className="vision-ready"> {t("已就绪")}</span>
  ) : 态.enabled ? (
    <span className="caveat"> {t("已启用但未配置齐")}</span>
  ) : null
}

export function AcpPanel({
  agents,
  onAdd,
  onRemove,
  onSetRemoteCapable,
}: {
  /** 现在配置里有哪些 acp agent，以及各自能不能把手借到服务器 */
  agents: readonly { agentId: string; remoteCapable: boolean }[]
  onAdd: (agent: { agentId: string; command: string; args: string[]; remoteCapable?: boolean }) => void
  onRemove: (agentId: string) => void
  /**
   * 标上／摘掉「能上服务器」（2026-08-21）。
   *
   * T3 之前接入的 `claude-code-acp` 没有这个标记，而远端会话只认带标记的——
   * 作者那天在界面上哪儿都找不到它，最后靠「移除再一键接入」绕过去。
   * 一个标记不该要人删掉重来。
   */
  onSetRemoteCapable: (agentId: string, on: boolean) => void
}) {
  const [自定义, 设自定义] = useState(false)
  const [id, 设id] = useState("")
  const [命令, 设命令] = useState("")
  const [参数, 设参数] = useState("")

  return (
    <section className="settings-section">
      <p className="hint">
        {t(
          "ACP 适配器是一个独立进程，DAWN 通过 Agent Client Protocol 跟它说话。它会主动问你要不要允许某次工具调用，所以这类会话里会多一张权限卡。",
        )}
      </p>

      {agents.length > 0 ? (
        <ul className="acp-list">
          {agents.map((a) => {
            /**
             * **预置里本该能上、配置里却没标**：这就是 T3 之前接入的老条目。
             * 直接说出来，而不是让人对着一条「只在本机运行」猜为什么远端列表里没有它。
             */
            const 预置 = 预置适配器.find((p) => p.agentId === a.agentId)
            const 老条目 = Boolean(预置?.remoteCapable) && !a.remoteCapable
            return (
            <li key={a.agentId} className="acp-row">
              <div className="acp-row-text">
                <span className="name">{a.agentId}</span>
                {/* **每一条都写清手到不到得了服务器**——远端建会话只认能到的 */}
                <span className={`sub${老条目 ? " caveat" : ""}`}>
                  {a.remoteCapable
                    ? t("手能到服务器：读写与命令落在远端")
                    : 老条目
                      ? t("接入时还没有「能上服务器」这个标记——它其实能，标上之后远端会话就能选它")
                      : t("只在本机运行")}
                </span>
              </div>
              {/* **切换键常驻**，与删除键一样不靠悬停 */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => onSetRemoteCapable(a.agentId, !a.remoteCapable)}
              >
                {a.remoteCapable ? t("改为只在本机") : t("标为能上服务器")}
              </Button>
              {/* **删除键常驻**，不是悬停才出现——那条本项目栽过两次 */}
              {/**
                * **文字按钮 + `.danger`，不是实心红的 `variant="danger"`。**
                *
                * 后者是一整屏底部那种「移除项目」用的，摆在一行列表里太吵。
                * 而 `.danger` 这个类**在 2026-08-19 之前只是一个名字**
                * （`styles.css` 里没有任何一条规则叫它，设计契约的既有欠账
                * 清单上就挂着 `views.tsx：.danger`）——这一轮把它做成了真的。
                */}
              <Button variant="text" size="sm" className="danger" onClick={() => onRemove(a.agentId)}>
                {t("移除这个适配器")}
              </Button>
            </li>
            )
          })}
        </ul>
      ) : (
        // **空态说清楚它是空的**，不是一片留白
        <p className="hint">{t("还没有接入任何 ACP 适配器。")}</p>
      )}

      <div className="acp-add">
        {预置适配器
          .filter((p) => !agents.some((a) => a.agentId === p.agentId))
          .map((p) => (
            <div key={p.agentId} className="acp-preset">
              <div className="acp-preset-text">
                <span className="name">{p.名}</span>
                <span className="sub">{p.说()}</span>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  onAdd({ agentId: p.agentId, command: p.command, args: p.args, remoteCapable: p.remoteCapable })
                }
              >
                {t("一键接入")}
              </Button>
            </div>
          ))}
        {/**
          * **前提要说在前面。** `npx -y` 那两条要求机器上有 Node；
          * 不说的话，点下去得到的是一串 ENOENT，而那与「你没装 Node」
          * 之间隔着好几层。
          */}
        <p className="caveat">
          {t("预置项通过 npx 运行，需要 Node；已安装的适配器用自定义命令。")}
          {" "}
          {t("自定义的适配器默认只在本机运行。")}
        </p>
      </div>

      {自定义 ? (
        <form
          className="acp-custom"
          onSubmit={(e) => {
            e.preventDefault()
            onAdd({
              agentId: id.trim(),
              command: 命令.trim(),
              /**
               * **按空白切，空的都丢掉。** 这里刻意不做 shell 解析：
               * 带空格的路径请用下面那种写法（一行一个参数做不到时，
               * 直接改 `providers.yaml`）。**不假装我们会解析引号**——
               * 半个 shell 解析器比没有更坏。
               */
              args: 参数.split(/\s+/).filter(Boolean),
            })
            设id("")
            设命令("")
            设参数("")
            设自定义(false)
          }}
        >
          {/* **用既有的 `Row`**：设置里每一行长什么样已经有一个家了，
              另造一套 `.set-field` 就是同一件事的第二份实现 */}
          <Row name={t("名字")} desc={t("在配置与模型选择器里显示成什么")}>
            <input
              className="control"
              value={id}
              onChange={(e) => 设id(e.target.value)}
              placeholder="my-acp"
              aria-label={t("适配器名字")}
            />
          </Row>
          <Row name={t("命令")} desc={t("适配器的可执行文件。")}>
            <input
              className="control"
              value={命令}
              onChange={(e) => 设命令(e.target.value)}
              placeholder="node"
              aria-label={t("适配器命令")}
            />
          </Row>
          <Row name={t("参数")} desc={t("按空格分隔。")}>
            <input
              className="control"
              value={参数}
              onChange={(e) => 设参数(e.target.value)}
              placeholder="/path/to/adapter/dist/index.js"
              aria-label={t("适配器参数")}
            />
          </Row>
          <div className="state-action">
            <Button type="submit" variant="primary" size="sm" disabled={!id.trim() || !命令.trim()}>
              {t("接入这个适配器")}
            </Button>
            {/* **不叫「取消」**：确认框上那颗就叫这个，两处同名会让按名字找变成靠运气 */}
            <Button variant="text" size="sm" onClick={() => 设自定义(false)}>
              {t("先不接")}
            </Button>
          </div>
        </form>
      ) : (
        <div className="state-action">
          <Button variant="text" size="sm" onClick={() => 设自定义(true)}>
            {t("＋ 自定义一条命令")}
          </Button>
        </div>
      )}
    </section>
  )
}
