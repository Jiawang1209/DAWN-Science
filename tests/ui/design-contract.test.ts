/**
 * 设计契约的**自动强制**（Task 3.2）。
 *
 * `docs/DESIGN.md` 里每条可判定的规则，在这里配一个扫描。
 *
 * 理由两处都写着，措辞几乎一样：
 *
 * > Hermes `components/ui/__tests__/no-native-title.test.ts` —— 任何 `<button>`
 * > 还带 `title=` 就测试失败。
 *
 * > Rho `AGENTS.md`：*"Prefer automated enforcement over remembered convention.
 * > When a governance rule can be checked deterministically, add it to repository
 * > validation or CI **in the same workstream**."*
 *
 * **靠记性维护的规范会腐烂**，而且腐烂的时候没有声音。本项目已经证明过一次：
 * 「不要用 `window.prompt`」是我自己写下的，然后我自己违反了它，
 * 直到作者打开发现白屏。那条现在也在这里。
 */
import { describe, expect, it } from "vitest"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { parseSync, Visitor } from "rolldown/utils"
import { EN } from "../../src/ui/i18n/en.js"

const UI_DIR = join(import.meta.dirname, "../../src/ui")

const source = (f: string) => readFileSync(join(UI_DIR, f), "utf8")
// 按实际入口顺序检查所有全局样式，新增的分区文件也必须遵守相同的颜色和类名约束。
const styleFiles = ["main.tsx", "study-dock.tsx"].flatMap(entry =>
  [...source(entry).matchAll(/^import ["']\.\/([^"']+\.css)["']/gm)].map(match => match[1]!)
)
const styles = styleFiles.map(source).join("\n")
const read = (f: string) => f === "styles.css" ? styles : source(f)
const tsxFiles = () => readdirSync(UI_DIR).filter((f) => f.endsWith(".tsx"))

/**
 * 注释行不算违规。
 *
 * **这条不是放水，是必要的**：文档要能引用它禁止的东西。
 * 本文件第一版把 `primitives.tsx` 里一句解释「不要写字面加载中」的**注释**
 * 判成了违规——那会逼着规则的解释者不许提到规则本身。
 */
const isComment = (line: string) => /^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line)

/** 逐行扫描并给出「行号: 内容」，报错时能直接跳过去 */
function findLines(text: string, pred: (line: string) => boolean): string[] {
  return text
    .split("\n")
    .map((line, i) => ({ line, n: i + 1 }))
    .filter(({ line }) => !isComment(line) && pred(line))
    .map(({ line, n }) => `${n}: ${line.trim()}`)
}

/** 从 `{` 的位置起，取到配对的 `}` 为止（不含两端）。`@keyframes` 里有嵌套花括号，正则数不清 */
function 取块(text: string, open: number): string {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++
    else if (text[i] === "}" && --depth === 0) return text.slice(open + 1, i)
  }
  return ""
}

describe("设计契约 · 颜色只从令牌来", () => {
  it("组件里没有裸色值", () => {
    for (const f of tsxFiles()) {
      const hits = findLines(read(f), (l) => /#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(l))
      expect(hits, `${f} 出现裸色值。颜色一律用 var(--dawn-*)`).toEqual([])
    }
  })

  it("styles.css 里没有裸色值 —— tokens.css 是唯一允许写死颜色的地方", () => {
    const hits = findLines(read("styles.css"), (l) => /#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(l))
    expect(hits, "styles.css 出现裸色值。它应当只引用 --dawn-*").toEqual([])
  })

  it("tokens.css 里所有语义令牌都以 --dawn- 或 --theme- 或 --z- 或 --mix- 开头", () => {
    // 命名前缀是唯一让「这是不是一个令牌」可判定的东西。
    // 前缀一乱，扫描规则就再也写不出来了
    const bad = findLines(read("tokens.css"), (l) => {
      const m = /^\s*(--[a-z0-9-]+):/.exec(l)
      return m !== null && !/^--(dawn|theme|mix|z|radius-scalar)/.test(m[1]!)
    })
    expect(bad).toEqual([])
  })
})

describe("设计契约 · 主题体系不许退化成两套颜色表", () => {
  /**
   * 这一组是 ①-B″ · V2 的验收。
   *
   * `tokens.css` 的文件头写着*「只覆盖种子与混合比例，不覆盖派生令牌——
   * 逐个改 `--dawn-*` 会立刻退化成两套各自维护的颜色表」*。
   * **那句话此前没有任何东西强制它。** 现在有了。
   */
  const tokens = () => read("tokens.css")

  /** 取出 `:root.dawn-dark { … }` 里声明的全部令牌名 */
  function darkBlockTokens(): string[] {
    const text = tokens()
    const start = text.indexOf(":root.dawn-dark")
    if (start < 0) return []
    const open = text.indexOf("{", start)
    const end = text.indexOf("\n}", open)
    const body = text.slice(open, end)
    return [...body.matchAll(/^\s*(--[a-z0-9-]+):/gm)].map((m) => m[1]!)
  }

  it("暗色块存在 —— 强制切换全靠它", () => {
    expect(darkBlockTokens().length).toBeGreaterThan(0)
  })

  it("**暗色块只覆盖种子**，不重新定义任何派生令牌", () => {
    // 派生令牌一旦在暗色里被单独指定，它与亮色那一支就再也不会一起变了。
    // 例外只有两类，且都无法从种子算出来：
    //   语义色 —— warning 在亮色下是橙的、暗色下是黄的，不是同一个色相
    //   阴影   —— 暗色靠内嵌白发丝线，亮色靠投影，形状根本不同
    const ALLOWED = /^--(theme-|mix-|dawn-(danger|success|warning|on-accent|shadow-|stroke-float))/
    const bad = darkBlockTokens().filter((t) => !ALLOWED.test(t))
    expect(
      bad,
      "暗色块里出现了派生令牌。改种子，不要改派生结果 —— 见 tokens.css 头注",
    ).toEqual([])
  })

  /**
   * 深度四档必须在两个主题里都存在（2026-09-10 视觉重做）。
   *
   * **只在亮色里加一档，暗色就会静悄悄掉回描边**——黑影压在黑底上是看不见的，
   * 而 CSS 不会为此报错。这正是「缺失不等于相同」的形状。
   */
  it("**深度四档在两个主题里都有定义** —— 只加亮色那一支，暗色会掉回描边", () => {
    const text = tokens()
    const lightBlock = text.slice(0, text.indexOf(":root.dawn-dark"))
    const dark = darkBlockTokens()
    for (const t of ["--dawn-shadow-sm", "--dawn-shadow-md", "--dawn-shadow-lg", "--dawn-shadow-float"]) {
      expect(new RegExp(`^\\s*${t}:`, "m").test(lightBlock), `亮色块缺 ${t}`).toBe(true)
      expect(dark, `暗色块缺 ${t}`).toContain(t)
    }
  })

  it("**暗色不靠 prefers-color-scheme** —— 那样人就没法强制切换了", () => {
    // 媒体查询版与强制类版没法共用一个声明块，两份种子一定会漂移。
    // 「跟随系统」在 state/theme.ts 里解析成明确的类，这里只留一个入口
    const hits = findLines(tokens(), (l) => /@media[^{]*prefers-color-scheme/.test(l))
    expect(hits, "改用 :root.dawn-dark，由 state/theme.ts 解析「跟随系统」").toEqual([])
  })

  it("语义令牌不用色名命名 —— 名字要说用途", () => {
    // `--dawn-yellow` 没有地方安放「亮色下它其实是橙的」这个事实。
    // 灰阶 --theme-gray-* 不在此列：它是刻度本身，不是语义
    const bad = findLines(tokens(), (l) =>
      /^\s*--dawn-(red|green|yellow|blue|orange|purple|gray|grey)\b/.test(l),
    )
    expect(bad, "用 --dawn-danger / -success / -warning 这类说用途的名字").toEqual([])
  })

  it("组件与样式表里不残留旧色名", () => {
    const stale = /--dawn-(red|green|yellow)\b/
    for (const f of [...tsxFiles(), "styles.css"]) {
      expect(findLines(read(f), (l) => stale.test(l)), `${f}：旧语义色名`).toEqual([])
    }
  })
})

describe("设计契约 · primitive 不被调用点覆写", () => {
  const OVERRIDE = /className=["'`][^"'`]*\b(p[xytblr]?-|h-|w-\d|rounded|border-|shadow-)/

  it("没有调用点用 className 重新指定 primitive 的内距/高度/圆角/描边", () => {
    for (const f of tsxFiles()) {
      const hits = findLines(read(f), (l) => OVERRIDE.test(l))
      expect(hits, `${f}：改 primitive 本身，不要在调用点覆写`).toEqual([])
    }
  })

  it("功能组件不直接写 <button>，一律走 Button primitive", () => {
    // 例外只有三处，且都有硬理由：
    //   primitives.tsx —— 它就是 Button 的定义处
    //   ErrorBoundary.tsx / pane-boundary.tsx —— 它们在 React 子树已经崩了之后渲染，
    //     此时不能再依赖任何可能同样崩掉的组件
    const exempt = new Set(["primitives.tsx", "ErrorBoundary.tsx", "pane-boundary.tsx"])
    for (const f of tsxFiles()) {
      if (exempt.has(f)) continue
      /**
       * **`<button` 后面那一下可以是换行**（2026-09-08 修）。
       *
       * 上一版是 `/<button[\s>]/` 逐行匹配。属性一多，JSX 就被格式化成
       * 每行一个属性，于是那一行的内容正好是 `      <button`——**行尾**，
       * 后面既没有空白也没有 `>`，这条扫描当场瞎掉。
       * 「回到底部」浮标就是这么大摇大摆走过去的。
       *
       * 这是本文件第三次栽在「逐行扫描抓不住跨行 JSX」上
       * （emoji 那条、按钮子串那条，现在是这条）。改成**整篇匹配**：
       * `<button` 后面只要不是标识符字符（字母/数字/`-`），就是一个真的原生按钮——
       * 这样 `<button\n`、`<button>`、`<button className=…>` 全都抓得住，
       * 而 `<buttonish>` 这种（并不存在的）自定义标签不会误伤。
       */
      /**
       * **先把注释抹平再扫**（2026-09-08）。
       *
       * 不抹的话，一条解释「为什么不许写裸 `<button>`」的注释本身就会被算成违规——
       * 改完这条扫描的第一分钟就撞上了。抹成等长的空格，**行号因此不变**。
       */
      const src = read(f).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, " "))
      const 违规: string[] = []
      for (const m of src.matchAll(/<button(?![\w-])[\s\S]*?\/?>/g)) {
        /**
         * **色块是唯一一条窄豁免**（2026-09-08 这条扫描修好之后才浮出来的两处）。
         *
         * `Settings.tsx` 主题色那两个 `accent-swatch` 是**一整块纯色**
         * （`role="radio"` + `style={{ background }}`，里面一个字都没有）。
         * 套上 Button primitive 就得从调用点改写它的内距、圆角与背景——
         * 那正是 `primitives.tsx` 顶上明令禁止的另一条。两条规则在这里指向相反，
         * 取「几何只有一个家」那条。
         *
         * **豁免按类名给，不按文件给**：整个文件挖掉的话，
         * `Settings.tsx` 里以后新写的裸按钮就再也没人看着了。
         */
        if (/accent-swatch/.test(m[0])) continue
        违规.push(`${src.slice(0, m.index).split("\n").length}: <button`)
      }
      expect(违规, `${f}：用 <Button> 而不是裸 <button>`).toEqual([])
    }
  })
})

describe("设计契约 · 可访问性与文案", () => {
  it("按钮不用原生 title= —— 无样式、约 500ms 系统延迟、与主题不符", () => {
    /**
     * **跨行也要抓**（2026-08-13 补）。
     *
     * 上一版是逐行匹配 `<Button … title=`——而属性一多，JSX 就会被格式化成
     * 每行一个属性，那时 `title=` 与 `<Button` 不在同一行，**这条扫描就瞎了**。
     * 输入卡上那颗发送按钮带着 `title="发送"` 活了很久，一直没被抓出来。
     *
     * 本项目为「逐行扫描抓不住跨行 JSX」栽过两次（emoji 那条、按钮子串那条），
     * **这是第三次**——所以这里也改成整块匹配。
     */
    const 违规: string[] = []
    for (const f of tsxFiles()) {
      for (const 块 of read(f).match(/<Button\b[^>]*>/gs) ?? []) {
        if (/\stitle=/.test(块)) 违规.push(`${f}：${块.replace(/\s+/g, " ").slice(0, 70)}`)
      }
    }
    expect(违规, "改用 aria-label，或做成可见文案").toEqual([])
  })

  it("不出现字面「加载中」/「Loading…」 —— 必须走 Loader 并说明在等什么", () => {
    for (const f of tsxFiles()) {
      const hits = findLines(read(f), (l) => /加载中|Loading…|Loading\.\.\./.test(l))
      expect(hits, `${f}：用 <Loader label="…" />，label 要回答「在等什么」`).toEqual([])
    }
  })
})

describe("设计契约 · 一个动作一个家", () => {
  /**
   * `@路径` 的识别语法只有 `src/files/mentions.ts` 那一份（2026-08-23，学自 dsh-at-file 的
   * recognition contract）：输入卡的菜单、引用栏、发送前的扫描都从那里取。
   * 各抄一份正则，迟早有一处认的和别处不一样——症状是「栏里有、发出去没有」。
   */
  it("**`@路径` 的正则只在 files/mentions.ts 里写一次**", () => {
    const src = join(UI_DIR, "..")
    const 走 = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
        d.isDirectory() ? 走(join(dir, d.name)) : /\.tsx?$/.test(d.name) ? [join(dir, d.name)] : [],
      )
    const 命中 = 走(src)
      .filter((f) => /@\(\[\^/.test(readFileSync(f, "utf8")))
      .map((f) => f.slice(src.length + 1))
    expect(命中, "别处又写了一份 @路径 的正则——从 files/mentions.ts 取").toEqual(["files/mentions.ts"])
  })

  /**
   * Hermes：
   * > ***"One action, one home."*** *A command may have keyboard, palette, and visible
   * > affordances, but they **invoke the same action and state**.
   * > **Do not fork behavior per entry point.**"*
   *
   * **这句话此前只写在文档里，没有任何东西强制它。** 做 U1 之前，
   * `App.tsx` 里 `() => setView("settings")` 写了四遍，中止与打开项目还各自带着实现——
   * 命令面板再加一个入口就是第五份。
   *
   * 现在动作只有 `Actions` 这一份定义，下面两条把它钉住。
   */
  it("**命令的 run 只许转发，不许自己实现** —— 自己实现一遍就是第二个家", () => {
    // commands.ts 只负责"有哪些命令、什么时候可用"，行为一律来自传进来的 Actions
    const FORBIDDEN = /\bclient\.|\bawait\b|\.then\(|\bsetView\(|\bsetActive|\bfetch\(/
    const hits = findLines(readFileSync(join(UI_DIR, "commands.ts"), "utf8"), (l) =>
      FORBIDDEN.test(l),
    )
    expect(hits, "commands.ts 出现了实现。run 只许调用 actions.*").toEqual([])
  })

  it("**导航状态只在 App.tsx 里改** —— 叶子组件走回调", () => {
    // 叶子组件自己 setView 的话，同一个跳转就会有两个来源，
    // 而"谁先谁后"取决于渲染顺序——位置依赖是最坏的一种耦合
    const MUTATE = /\bset(View|DockOpen|ActiveSessionId|ActiveProjectId)\(/
    for (const f of tsxFiles()) {
      if (f === "App.tsx") continue
      const hits = findLines(read(f), (l) => MUTATE.test(l))
      expect(hits, `${f}：把它做成 prop 回调，动作的家在 App 的 actions 里`).toEqual([])
    }
  })
})

describe("设计契约 · 文件根目录路径可读", () => {
  it("展开后的完整路径可换行和选择，不依赖省略号或悬停提示", () => {
    const block = read("styles.css").match(/\.files-root-path\s*\{([^}]+)\}/)?.[1]
    expect(block).toMatch(/white-space:\s*normal/)
    expect(block).toMatch(/overflow-wrap:\s*anywhere/)
    expect(block).toMatch(/user-select:\s*text/)
  })
})

describe("设计契约 · 子 agent 的过程只在坞里画（2026-09-27）", () => {
  it("子 agent 列表固定单列，每个子 agent 独占一行", () => {
    const block = read("styles.css").match(/\.chip-group\s*\{([^}]+)\}/)?.[1]
    expect(block).toMatch(/display:\s*grid/)
    expect(block).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/)
  })
  /**
   * Codex 的 chip 组要回答的是「N 个并发子 agent 怎么显示才不淹掉对话」——**chip 组，不是树、也不是日志**。
   * 过程住在坞里「子 agent」那一格（`subagent-pane.tsx`）；主转录里的 `SubagentChips` 一旦画起逐条过程，
   * 对话就又成了日志。这条可判定：它的函数体里不许出现画转录行的那几个组件。
   */
  it("**`SubagentChips` 里不画逐条过程** —— 没有 `TranscriptRow` / `ToolRow` / `ToolGroupRow`", () => {
    const src = read("views.tsx")
    const 起 = src.indexOf("export function SubagentChips(")
    expect(起, "SubagentChips 不在 views.tsx 里了——这条扫描要跟着搬").toBeGreaterThan(0)
    const 下一个 = /\n(?:export )?(?:function|const|class) /g
    下一个.lastIndex = 起 + 1
    const m = 下一个.exec(src)
    const 体 = src.slice(起, m ? m.index : undefined)
    expect(体.match(/<(TranscriptRow|ToolRow|ToolGroupRow)\b/g) ?? []).toEqual([])
  })
})

describe("设计契约 · 表单控件一律走 .control", () => {
  /**
   * **2026-08-09 由一张截图撞出来的生产缺陷。**
   *
   * 全应用最主要的那个输入框——composer 的 textarea——`className` 是空的。
   * 它的样式来自 `.composer textarea`，而那条规则是 `.control` **七条属性的逐字复制**。
   *
   * 抄到了长相，**漏掉了行为**：`:focus-visible` 的聚焦环只挂在 `.control` 上。
   * 于是它退回 Chromium 默认聚焦环，那个环取的是**操作系统强调色**——
   * 与主题无关，在琥珀色系统上看着像警告态。
   *
   * 侧栏的 `<select>` 是同一个毛病。三个控件里两个中招，
   * 说明这不是一次疏忽，是缺一条规则。
   */
  it("组件里的 textarea / input / select 都带 control 类", () => {
    const OPEN = /<(textarea|input|select)(\s|$)/
    /**
     * **勾选框与单选框不在此列**（2026-08-12 加的例外）。
     *
     * 这条规则守的是**文本录入控件**：`.control` 给的是盒子
     * （高度、内距、背景、描边）与那个跟着主题走的聚焦环。
     * 把它套在 `type="checkbox"` 上，得到的是一个**被撑成文本框大小的方块**——
     * 那不是「遵守规则」，是把规则用在它不适用的地方。
     *
     * 勾选框的外观由 UA 画、由 `accent-color` 上色，**聚焦环也是 UA 自带的**，
     * 所以这条规则要防的那个洞（退回 Chromium 默认环、取操作系统强调色）
     * 在这里不存在——它本来就该用系统那一套。
     */
    const 非文本录入 = /type=["'](checkbox|radio|color)["']/ // color：原生取色器，自己画不了聚焦环（2026-08-23）
    /**
     * **`composer-field.tsx` 自己保证 `.control`**（2026-09-18）。
     *
     * 它是那个非受控的草稿输入框，类名由调用点传进来、在组件里与 `control` 并起来——
     * 这条扫描读的是源码文本，看不见这种写法。**放行它不是降低要求，是换了一把更硬的尺子**：
     * `tests/ui/composer-field.test.tsx` 里那条「永远带 control」直接量渲染出来的
     * `classList`，连「调用点忘了写」这种情况都一起挡住了，而这条扫描挡不住那个。
     */
    const 自己保证的 = new Set(["composer-field.tsx"])
    for (const f of tsxFiles()) {
      if (自己保证的.has(f)) continue
      const lines = read(f).split("\n")
      const bad: string[] = []
      lines.forEach((line, i) => {
        if (isComment(line) || !OPEN.test(line)) return
        // 开标签可能跨行，往下看到 `>` 为止
        const tag = lines.slice(i, i + 12).join(" ")
        const head = tag.slice(0, tag.indexOf(">") + 1)
        if (非文本录入.test(head)) return
        if (!/className=["'][^"']*\bcontrol\b/.test(head)) bad.push(`${i + 1}: ${line.trim()}`)
      })
      expect(bad, `${f}：表单控件必须带 className="control"，否则聚焦环不跟主题`).toEqual([])
    }
  })

  it("**.control 的盒子属性只在一处定义** —— 复制它就会漏掉它的行为", () => {
    // `.composer textarea` 与 `.proj-switch select` 都曾把这七条抄了一遍。
    // 抄的人拿不到 `:focus-visible`，因为那一条挂在类上而不是元素上
    const css = read("styles.css")
    const owners = [...css.matchAll(/^([^{\n]*\b(textarea|select|input)\b[^{\n]*)\{([^}]*)\}/gm)]
    const bad = owners
      .filter(([, sel, , body]) => !/^\.control/.test(sel!.trim()) && /\bbackground:|\bborder:/.test(body!))
      .map(([, sel]) => sel!.trim())
    expect(bad, "这些选择器在重新定义 .control 的盒子。加 class，不要抄属性").toEqual([])
  })
})

describe("设计契约 · 用例不许自己把自己跳过", () => {
  /**
   * **`test.skip` 的条件不许是「界面上找不到某个元素」**（2026-08-13 补，
   * 被咬了一次才补的）。
   *
   * 那天有一条用例写着「没有这颗 pill 就 skip」——于是它在汇总里
   * 只是一行「1 skipped」，**看起来全绿，而那个功能从来没被验过**。
   * 它掩盖的是一个真 bug：那颗 pill 有个 `agents.length > 1` 的门槛，
   * 而只配了一家的人恰恰最需要它上面那条入口。
   *
   * **一条会自己跳过的用例，和没有这条用例的区别只是它占了一行。**
   *
   * ## 什么样的 skip 是可以的
   *
   * **条件是环境，不是界面。** `本机没有装 Jupyter 内核` 这种跳过是诚实的：
   * 那台机器上确实验不了，硬跑只会得到一条与我们的代码无关的红。
   * 而「界面上没有这个元素」恰恰是这条用例要回答的问题本身——
   * 拿它当跳过的理由，等于问题一出现就把问题藏起来。
   */
  it("**没有用例靠「界面上找不到」把自己跳过**", () => {
    const e2e = join(import.meta.dirname, "..", "..", "e2e")
    const 犯规: string[] = []
    for (const f of readdirSync(e2e).filter((x) => x.endsWith(".spec.ts"))) {
      const src = readFileSync(join(e2e, f), "utf8")
      /**
       * **看整行，不只看括号里那一段。**
       *
       * 第一版只取 `test.skip(` 之后的实参——而真实写法是
       * `if ((await pill.count()) === 0) test.skip(true, "…")`：
       * 判据在**外面那个 `if`** 里，括号内只有一个 `true`。
       * 于是它抓不住自己那个案例（当场验过，全绿）。
       */
      for (const 行 of src.split("\n")) {
        if (!行.includes("test.skip(")) continue
        if (/count\(\)|locator\(|getBy|isVisible|toHaveCount|querySelector/.test(行)) {
          犯规.push(`${f}：${行.trim().slice(0, 80)}`)
        }
      }
    }
    expect(
      犯规,
      "跳过的条件是界面状态——那正是这条用例要回答的问题，跳过等于把问题藏起来",
    ).toEqual([])
  })
})

describe("设计契约 · 已经踩过的坑", () => {
  it("不使用 window.prompt / alert / confirm —— Electron 里它们直接抛错", () => {
    // 2026-08-08：`window.prompt` 抛 "prompt() is not supported."，
    // 打死了整个 React 根 —— 界面上表现为「点什么都没反应」。
    // 这条规则我自己写过，然后我自己违反了它。所以它现在在这里。
    for (const f of tsxFiles()) {
      const hits = findLines(read(f), (l) => /\b(window\.)?(prompt|alert|confirm)\s*\(/.test(l))
      expect(hits, `${f}：用应用内对话框或 pickDirectory 这类原生桥接`).toEqual([])
    }
  })

  it("**底栏状态里权限那颗的每个前邻都进了 auto 那条的 `:not`** —— 否则那条特异性更高，右侧多出一道缝", () => {
    // 状态组内防止权限与上下文之间出现第二个 auto 间距。
    const css = read("styles.css")
    const 前邻 = new Set([...css.matchAll(/\.composer-status\s*>?\s*\.([\w-]+)\s*\+\s*\.perm-pill\s*\{/g)].map((m) => m[1]))
    const auto = /\.composer-status > \.perm-pill((?::not\([^)]*\))+)\s*\{\s*margin-left:\s*auto/.exec(css)
    expect(auto, "找不到权限那颗的 margin-left: auto 规则").toBeTruthy()
    const 排除 = new Set([...auto![1]!.matchAll(/:not\(\.([\w-]+) \+ \.perm-pill\)/g)].map((m) => m[1]))
    expect(前邻.has("ctx-meter"), "仪表后面的权限那颗要有自己的间距").toBe(true)
    expect([...前邻].filter((x) => !排除.has(x))).toEqual([])
  })

  it("z-index 不写字面量 —— 跨组件层级一律从 tokens.css 的梯子取", () => {
    const hits = findLines(read("styles.css"), (l) => /z-index:\s*\d/.test(l))
    expect(hits, "styles.css：用 var(--z-*)").toEqual([])
  })
})

/**
 * 几何层是 2026-08-09 才建起来的（规范 §3/§4/§6，只取几何不取颜色）。
 *
 * **这一组规则的由来是一个真实的洞**：`styles.css` 里有五个几何变量以
 * `var(--dawn-topbar-h, 46px)` 的形式被引用，而它们**从来没有被定义过**；
 * 与此同时 `layout-constants.ts` 里躺着同一个 46px，没有任何地方 import 它。
 * 一个值三个家，两个是死的，而**界面看起来完全正常**——
 * 回退值就是这样把「令牌不存在」这件事藏住的。
 */
describe("设计契约 · 几何只从令牌来", () => {
  it("自选背景只覆盖frame/shell，不覆盖输入、设置和消息工作面", () => {
    for (const selector of [":root[data-background]", ":root.dawn-dark[data-background]"]) {
      const start = read("tokens.css").indexOf(`${selector} {`)
      expect(start).toBeGreaterThan(-1)
      const block = read("tokens.css").slice(start, read("tokens.css").indexOf("}", start))
      expect([...block.matchAll(/(--theme-[a-z-]+):/g)].map(match => match[1]).sort()).toEqual(["--theme-surface-frame", "--theme-surface-shell"])
    }
  })

  it("对话与设置自选底色不覆盖输入工作面", () => {
    expect(read("styles.css")).toContain(":root[data-chat-background] .app-shell .body > .main:has(> .conversation)")
    expect(read("styles.css")).toContain(":root[data-settings-background] .settings-page, :root[data-settings-background] .settings-column")
    for (const mode of ["", ".dawn-dark"]) {
      for (const [kind, expected] of [
        ["chat", ["--theme-surface-chat-content"]],
        ["settings", ["--theme-surface-settings", "--theme-surface-settings-card"]],
      ] as const) {
        const selector = `:root${mode}[data-${kind}-background] {`
        const start = read("tokens.css").indexOf(selector)
        expect(start).toBeGreaterThan(-1)
        const block = read("tokens.css").slice(start, read("tokens.css").indexOf("}", start))
        expect([...block.matchAll(/(--theme-[a-z-]+):/g)].map(match => match[1]).sort()).toEqual([...expected].sort())
      }
    }
  })

  it("**`var()` 不许带回退值** —— 回退值是同一个数的第二个家，而且是悄悄生效的那个", () => {
    const offenders = ["styles.css", "tokens.css"].flatMap((f) =>
      findLines(read(f), (l) => /var\(\s*--[a-z0-9-]+\s*,/.test(l)).map((x) => `${f} ${x}`),
    )
    expect(offenders).toEqual([])
  })

  it("border-radius 一律走 --dawn-radius-* —— `999px` 这种字面量会绕过全局圆角标量", () => {
    const offenders = findLines(
      read("styles.css"),
      (l) => /border-radius:/.test(l) && !/--dawn-radius-/.test(l) && !/border-radius:\s*0\b/.test(l),
    )
    expect(offenders).toEqual([])
  })

  /**
   * 字号七档（2026-09-10 视觉重做）。
   *
   * 原来是四档 18/14/13/12，加上游离的 chat 15 与 code 13——
   * **最大与最小差 1.5 倍**，而用得最多的一档是 12px（116 处）。
   * 整屏的字几乎一样大，眼睛就找不到主次；这是那份简陋感的第二个机制。
   *
   * 新增的三档分别补两头：display 是会话标题（跨度拉到 2.2×），
   * label 是分组小标（新角色），badge 收编那 53 处写死的 11px（旧角色，一直没有名字）。
   */
  it("**字号七档都有定义** —— 跨度从 1.5× 拉到 2.2×", () => {
    const text = read("tokens.css")
    for (const t of [
      "--dawn-fs-display",
      "--dawn-fs-title",
      "--dawn-fs-sub",
      "--dawn-fs-meta",
      "--dawn-fs-badge",
      "--dawn-fs-label",
    ]) {
      expect(new RegExp(`^\\s*${t}:`, "m").test(text), `tokens.css 缺 ${t}`).toBe(true)
    }
  })

  /**
   * 动效令牌（2026-09-10 视觉重做）。
   *
   * 全仓 `transition` 只有 10 条，**清一色 `ease` / `ease-out`**——
   * 没有一条自定义缓动，也没有任何进场动画。`ease` 是浏览器的缺省，
   * 用它等于"没做过动效决定"。
   *
   * **只立一条曲线**：`cubic-bezier(.22, 1, .36, 1)`（快出慢入）。
   * 两条曲线的界面会立刻显得不是一个人做的。
   */
  it("**动效令牌都有定义** —— 一条曲线，三个时长", () => {
    const text = read("tokens.css")
    for (const t of ["--dawn-ease", "--dawn-dur-fast", "--dawn-dur-base", "--dawn-dur-slow"]) {
      expect(new RegExp(`^\\s*${t}:`, "m").test(text), `tokens.css 缺 ${t}`).toBe(true)
    }
  })

  it("文字字号只走令牌（2026-08-23 立四档，2026-09-11 补到七档并关掉 11/10/9px 的口子）", () => {
    // 放行：七档令牌、聊天/代码字号令牌、em 相对值（markdown 内嵌）、
    // 侧栏行 14px（量自 WorkBuddy，`.sidebar .row` 那一处专门注释过）、
    // ≤10px 的图表刻度与字形记号（**不是文字**）
    const offenders = findLines(
      read("styles.css"),
      (l) =>
        /font-size:/.test(l) &&
        !/--dawn-(fs-(display|title|sub|meta|badge|label)|ui-size|chat-size|code-size)/.test(l) &&
        !/font-size:\s*[0-9.]+em\b/.test(l) &&
        // PDF.js text glyph sizes are document coordinates, not UI font choices (DESIGN.md).
        !/^\.pdf-text-layer (?:\{|> :not\(\.markedContent\))/.test(l) &&
        !/\.sidebar \.row \{/.test(l) &&
        !/font-size:\s*0\.(6|68|72|95)rem/.test(l) && // 单字母记号与图标尺寸，不是文字
        !/\.usage-month/.test(l) && // 图表刻度
        !/font-size:\s*28px/.test(l), // 欢迎页那颗「D」字形
    )
    expect(
      offenders,
      "字号请归到 --dawn-fs-display / -title / -sub / -meta / -badge / -label 或 --dawn-ui-size",
    ).toEqual([])
  })

  /**
   * **用了 `--dawn-shadow-md/lg` 的规则不许再有 `border:`。**
   *
   * 暗色下这两档的一圈描边是**阴影里的 `inset 0 0 0 1px`**；元素上再来一条
   * border 就是两圈，差 1px 的双线，在深色底上看得很清楚。
   * `tokens.css` 里 2026-08-23 已经为 float 写过同一句话
   * （*「不再往阴影里塞 inset —— 两者会叠成两圈」*），只是那时没有东西强制它。
   *
   * **这条规则先于它的第一个调用点落地**（2026-09-10，第一轮）：
   * `tokens.css` 的暗色注释里写着「有扫描拦着」，而第一轮是能单独合并的——
   * 扫描留到第二轮再加，中间就存在一个"注释在说假话"的版本。
   * **这个仓库为这种事付过代价**：「不要用 `window.prompt`」是自己写下、
   * 又自己违反的规则，直到作者打开发现白屏。所以它现在是空真的，这没关系。
   *
   * 扫的是**声明块**不是行：`border` 与 `box-shadow` 通常不在同一行上。
   */
  it("**用了 --dawn-shadow-md/lg 的规则里没有 `border:`** —— 暗色的 inset 会和 border 叠成两圈", () => {
    const css = read("styles.css")
    const 违规: string[] = []
    for (const m of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      const 选择器 = m[1]!.trim().split("\n").pop()!.trim()
      const 块 = m[2]!
      // `(?!-)` 把 `--dawn-shadow-md-bordered` 排除在外 —— 那一档**就是**给
      // "自己带描边"的面用的，它省掉了 inset 那一圈，正好不会叠成两圈。
      // 没有这个否定先行断言，`\b` 会在 `md` 与 `-` 之间匹配，新令牌被自己的规则误伤。
      if (!/--dawn-shadow-(md|lg)(?!-)/.test(块)) continue
      // 不锚行首（终审抓的）：`.usage-block { …; border: … }` 这种一行写完的规则原先会漏过去；
      // 单边长写法同样算——一边双线也是双线
      if (/(^|[;{\s])border(-(top|right|bottom|left))?:\s/.test(块)) {
        违规.push(`${css.slice(0, m.index).split("\n").length}: ${选择器}`)
      }
    }
    expect(违规, "改用 md/lg 的面要一并删掉那条 border —— 见 tokens.css 暗色块的注释").toEqual([])
  })

  it("**浮层的玻璃令牌都定义过** —— 模糊与透明度散在调用点上，就没人知道两块玻璃是不是同一块", () => {
    // 原本还有一档 --dawn-blur-panel 给侧栏，2026-09-11 撤了（容器上的模糊什么也不做，还会钉住 fixed 后代）
    const text = read("tokens.css")
    for (const t of ["--dawn-blur-overlay", "--dawn-surface-overlay"]) {
      expect(new RegExp(`^\\s*${t}:`, "m").test(text), `tokens.css 缺 ${t}`).toBe(true)
    }
  })

  /**
   * **`backdrop-filter` 必须配一个 `@supports not` 降级块。**
   *
   * 毛玻璃的面是半透明的。不做模糊时那层半透明会**直接漏出底下的东西**——
   * 不是"没那么好看"，是读不了。而 CSS 对此完全不会出声。
   * 这条是「失败必须出声」（规格 7.5）在样式表里的形状。
   */
  it("**用了 backdrop-filter 就必须有 @supports not 降级块**", () => {
    // 用在 styles.css，降级归 tokens.css —— 种子层令牌只有一个家
    const 用了 = /backdrop-filter:/.test(read("styles.css"))
    const 有降级 = /@supports\s+not\s*\(\s*backdrop-filter:/.test(read("tokens.css"))
    expect(用了 && !有降级, "半透明的面在不支持模糊的地方会漏底，必须给回不透明的实色").toBe(false)
  })

  /**
   * **`backdrop-filter` 只准出现在浮层上，不准出现在布局容器上。**
   *
   * 2026-09-11 踩的，只有一条 e2e 抓到（`sess-title.spec.ts`「窗口矮的时候…」）。
   *
   * `backdrop-filter` 和 `filter` / `transform` 一样，**会让元素成为它
   * `position: fixed` 后代的包含块**。给 `.sidebar` 加上之后，长在里面的悬停卡
   * 的 `fixed` 坐标改按侧栏解释——夹住它的代码算的是视口坐标，卡当场掉出窗口底。
   * 那张卡用 `fixed` 是**硬要求**（侧栏 `overflow: auto`，绝对定位会跟着列表滚走，
   * 本仓库栽过一次）。**一个纯视觉属性废掉了一条有注释、有前科的定位契约。**
   *
   * 而它在那儿**本来就没做事**：布局容器背后只有 body 的渐变，
   * 模糊一个平滑渐变得到的还是同一个渐变。透出底色的是半透明，不是模糊。
   *
   * 判据用 `--dawn-shadow-float` 代理「这是不是浮层」：浮层都成对用它 + `stroke-float`
   * （见 tokens.css）。**不精确，但可判定**——而且它恰好能抓住踩过的那一次。
   */
  it("**`backdrop-filter` 只准长在浮层上** —— 布局容器带上它，里面的 fixed 会被钉到它身上", () => {
    const css = read("styles.css")
    const 违规: string[] = []
    for (const m of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      const 块 = m[2]!
      if (!/backdrop-filter:/.test(块)) continue
      if (/--dawn-shadow-float/.test(块)) continue
      const 选择器 = m[1]!.trim().split("\n").pop()!.trim()
      违规.push(`${css.slice(0, m.index).split("\n").length}: ${选择器}`)
    }
    expect(
      违规,
      "模糊只给浮层。容器要材质感用半透明底就够了 —— 背后没有会动的东西可糊",
    ).toEqual([])
  })

  it("**`backdrop-filter` 只走 --dawn-blur-***", () => {
    const offenders = findLines(
      read("styles.css"),
      (l) => /backdrop-filter:/.test(l) && !/--dawn-blur-/.test(l) && !/@supports/.test(l),
    )
    expect(offenders).toEqual([])
  })

  it("font-weight 只走 --dawn-weight-* —— `600` 与 semibold 令牌是同一个数的两个家", () => {
    const offenders = findLines(read("styles.css"), (l) => /font-weight:\s*(500|600|700)\b/.test(l))
    expect(offenders).toEqual([])
  })

  it("font-family 一律走 --dawn-font-* —— 字体族写两遍就会有两套等宽字回退链", () => {
    const offenders = findLines(
      read("styles.css"),
      (l) => /font-family:/.test(l) && !/--dawn-font-/.test(l),
    )
    expect(offenders).toEqual([])
  })

  it("**圆角标量只在 tokens.css 里出现** —— 在调用点再缩放一次就没人知道最终值是多少", () => {
    const offenders = findLines(read("styles.css"), (l) => /--radius-scalar/.test(l))
    expect(offenders).toEqual([])
  })

  it("几何令牌都定义过 —— 引用了却没定义，正是上面那个洞的形状", () => {
    const tokens = read("tokens.css")
    const styles = read("styles.css")
    const used = new Set(
      [...styles.matchAll(/var\(\s*(--dawn-(?:space|radius|topbar|statusbar|sidebar|row|thread|page|ui|chat|code|font|weight|unit|corner)[a-z0-9-]*)\s*\)/g)].map(
        (m) => m[1] as string,
      ),
    )
    const missing = [...used].filter((t) => !new RegExp(`^\\s*${t}:`, "m").test(tokens))
    expect(missing).toEqual([])
  })

  /**
   * **带位移的动画必须有 `prefers-reduced-motion` 的出路；纯淡入淡出豁免。**
   *
   * 这是 DESIGN.md 那句话的自动化形式：*「超出淡入淡出的一律尊重
   * `prefers-reduced-motion`」*。**位移会让前庭功能敏感的人难受**，
   * 这不是装饰性动画的可选项。
   *
   * 本仓库现有的做法比"一刀 `animation: none`"讲究：思考中的点换成一条更平缓的，
   * 菜单换成淡入。所以规则只要求**被提到**，不规定减弱成什么样——
   * 减成什么样是每个动画自己的事。
   *
   * 加它的时候当场抓到一条先有的：`.export-toast`（`export-fade` 里有
   * `translateY(-4px)`，却没有任何出路）。`.copied-toast` 是纯 opacity，正确豁免。
   */
  it("**带位移的动画必须能关** —— 纯淡入淡出豁免", () => {
    const css = read("styles.css")
    const 减弱块 = [...css.matchAll(/@media[^{]*prefers-reduced-motion[^{]*\{/g)]
      .map((m) => 取块(css, m.index! + m[0].length - 1))
      .join("\n")
    const 关键帧 = new Map<string, string>()
    for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)) {
      关键帧.set(m[1]!, 取块(css, m.index! + m[0].length - 1))
    }
    const 违规: string[] = []
    for (const m of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      // `animation-name:` 长写法、一行写完的规则都要认（终审抓的）
      const 名 = /(?:^|[;{\s])animation(?:-name)?:\s*([\w-]+)/.exec(m[2]!)?.[1]
      if (!名) continue
      const 帧 = 关键帧.get(名)
      // 独立的 translate / scale / rotate 属性也是位移（终审抓的：原先只认 transform）
      if (!帧 || !/(^|[;{\s])(transform|translate|scale|rotate):/.test(帧)) continue // 纯淡入淡出豁免
      const 选择器 = m[1]!.trim().split("\n").pop()!.trim()
      // 先剥掉括号里的东西（`:not(:has(~ .turn))` 里也有空格），再取最后一段的类名。
      // **整段匹配，不是子串**（终审抓的）：原先 `.menu` 会因为减弱块里提到 `.menu-scrim` 而被放过
      let 剥 = 选择器
      while (/\([^()]*\)/.test(剥)) 剥 = 剥.replace(/\([^()]*\)/g, "")
      const 末段 = 剥.trim().split(/\s+/).pop()!.split(":")[0]!
      const 转义 = 末段.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      if (末段 && new RegExp(`(^|[^\\w-])${转义}(?![\\w-])`).test(减弱块)) continue
      违规.push(`${css.slice(0, m.index).split("\n").length}: ${选择器} → ${名}`)
    }
    expect(
      违规,
      "位移会让前庭功能敏感的人难受 —— 给它一个 prefers-reduced-motion 的出路（减成什么样由你定）",
    ).toEqual([])
  })
})

describe("设计契约 · 只用形状表达含义是不够的", () => {
  /**
   * 2026-08-09：用户发言变成了一颗有底色的气泡，agent 的是通栏正文。
   * **那是给眼睛的**——读屏用户拿到的是一串没有说话人的段落。
   * 所以「谁说的」必须同时留在文字里，用 `.sr-only` 藏起来而不是删掉。
   *
   * 而 `.sr-only` 有一种经典的写坏方式：**用 `display: none` 实现它**。
   * 那样确实看不见了，代价是**读屏也读不到**——等于把标签删了，
   * 只是删得不明显。
   */
  it("**`.sr-only` 不许用 display:none / visibility:hidden** —— 那样读屏也读不到", () => {
    const css = read("styles.css")
    const rule = /\.sr-only\s*\{([^}]*)\}/.exec(css)
    expect(rule, "styles.css 里应当有 .sr-only").not.toBeNull()
    expect(rule![1]).not.toMatch(/display:\s*none|visibility:\s*hidden/)
  })

  it("用户发言仍然带着文字身份标签 —— 气泡是给眼睛的，标签是给读屏的", () => {
    // 气泡的底色由 `.turn.user .bubble` 给；标签若被删掉，这里就该红
    expect(read("views.tsx")).toMatch(/who.*sr-only|sr-only.*who/)
  })

  /**
   * **图标不许用 emoji**（2026-08-12）。
   *
   * 作者：*「我们的图标也没有 workbuddy 好看……他们的图标质感非常的棒。」*
   * 量出来的根因不是画得好不好，是**用错了材料**：
   * 我们那几个 `💬` `📁` `＋` 是**彩色字形**——
   *
   *   1. 它吃不到 `currentColor`，于是永远脱离 `.7 / .5 / .3` 那四档层次；
   *   2. 它跟着操作系统的字体走，**同一份代码在两台机器上长得不一样**；
   *   3. 它的基线与粗细由字体决定，与旁边的字对不齐。
   *
   * 所以规则不是「画好看点」（那不可判定），是**材料只许用内联 SVG**
   * ——`src/ui/icons.tsx`。这一条判得了，就该有扫描。
   *
   * **只扫装饰位**：`aria-label` / 文案里出现 emoji 是另一回事，
   * 那是内容，不是图标。
   */
  it("**装饰位不许出现 emoji** —— 它吃不到 currentColor，永远脱离那四档层次", () => {
    /**
     * **跨行匹配**（2026-08-12 修）。
     *
     * 第一版逐行扫，而 JSX 里装饰内容常常换行：
     *
     *     <span className="caret" aria-hidden="true">
     *       {open ? "▾" : "▸"}
     *     </span>
     *
     * 那一版**漏掉了远端连接那一行的 `▸`**，直到作者说「没有图标」才发现。
     * 与「按钮撞名」那条犯的是同一个错——**一条抓不住的扫描比没有更坏**。
     */
    const 装饰位 = /aria-hidden="true"\s*>([\s\S]{0,80}?)</g
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2190}-\u{2BFF}\u{FE0F}\u{FF0B}]/u
    for (const f of tsxFiles()) {
      const hits = [...read(f).matchAll(装饰位)]
        .map((m) => m[1]!.trim())
        .filter((t) => emoji.test(t))
      expect(hits, `${f} 的装饰位用了 emoji 当图标。图标一律走 src/ui/icons.tsx`).toEqual([])
    }
  })

  /**
   * **图标一律 16×16 的实心 SVG**（2026-08-12，CDP 实测 WorkBuddy）。
   *
   * 它全站 60 个 `<svg>`，主力是 `viewBox="0 0 16 16"` + `fill="currentColor"`
   * + `stroke="none"`。**我原本猜它是线性描边，量出来正好相反。**
   *
   * 实心比描边强在一处、且只在这一处：**它跟着文字色走**。
   * `stroke-width` 是绝对的，颜色一淡描边就先散掉；
   * 实心图形淡下去仍然是同一个形状。
   */
  /**
   * **确认框上那几个词是保留字**（2026-08-12）。
   *
   * 这个项目已经为「两处同名」栽过三次：
   *   1. 项目行上那颗 `＋` 一度叫「新建会话」，与侧栏顶上那颗撞名，
   *      一下子撞红大半套 e2e（2026-08-11）；
   *   2. agent pill 的菜单里「换服务」与「新建会话」各有一项写着同一家的名字，
   *      **作者照着字面点，点中了会新开对话的那个**；
   *   3. 工作目录那颗「取消」与确认框的「取消」撞上（今天）。
   *
   * 后果不只是测试：**屏幕阅读器也是按名字找按钮的**，
   * 而「按名字找」正是无障碍这条路的全部机制。
   *
   * 所以规则是：**别的按钮文案里不许出现确认框那几个词**。
   * 确认框自己（`confirm.tsx`）当然可以用。
   */
  it("**「取消」「确认」是确认框的保留字** —— 别处再叫这个，按名字就找不准了", () => {
    const 保留 = ["取消", "确认"]
    /**
     * **跨行匹配，不能逐行扫。**
     *
     * 第一版用的是 `findLines`，而 JSX 里按钮文案与 `</Button>` 常常分在两行：
     *
     *     <Button …>
     *       取消
     *     </Button>
     *
     * 那一版**验红时纹丝不动**——一条抓不住自己要抓的东西的扫描，
     * 比没有更坏：它会说「查过了」。
     */
    const 按钮文案 = />\s*([^<>{}]+?)\s*<\/Button>/g
    /**
     * **模态对话框可以用这两个词。**
     *
     * 界线不是「谁先占了这个名字」，而是**同一时刻屏幕上会不会出现两个**：
     * 模态开着的时候别的都点不到，所以它内部的「取消」不可能有歧义。
     * `confirm.tsx` 与 `remote.tsx` 的连接对话框都是这一类。
     *
     * 反过来，**常驻界面上的按钮不行**——确认框会开在它们上面。
     * 今天撞的正是这一种：对话头上那颗与确认框的「取消」同时在屏幕上。
     */
    const 模态 = new Set(["confirm.tsx", "remote.tsx"])
    for (const f of tsxFiles()) {
      if (模态.has(f)) continue
      const src = read(f)
      const hits = [...src.matchAll(按钮文案)]
        .map((m) => m[1]!.trim())
        .filter((t) => 保留.some((w) => t.includes(w)))
      expect(hits, `${f} 的按钮文案与确认框撞名。换成「按下去会变成什么」`).toEqual([])
    }
  })

  /**
   * **没有一个按钮的文案是另一个的子串**（2026-08-12）。
   *
   * 上面那条「取消/确认是保留字」只是这条的一个特例，而它挡不住别的撞法。
   * 同一天里我又撞了两次：
   *   - 工作目录那颗「取消」 vs 确认框的「取消」
   *   - 批量那颗「选择」 vs 输入卡上的「选择工作目录」
   *
   * **根因是一个机制**：按名字找按钮时，匹配是**子串**匹配——
   * 屏幕阅读器的「按标签跳转」、Playwright 的 `getByRole(name)`、
   * 甚至用户脑子里的「点那个写着 X 的」都是这样工作的。
   * 一个标签只要是另一个的一部分，**指向就不唯一**。
   *
   * 这条比「保留字」强，因为它不需要事先知道哪些词是危险的。
   */
  it("**没有一个按钮文案是另一个的子串** —— 按名字找就找不准了", () => {
    const 按钮文案 = />\s*([^<>{}]+?)\s*<\/Button>/g
    const 全部 = new Set<string>()
    for (const f of tsxFiles()) {
      for (const m of read(f).matchAll(按钮文案)) {
        const t = m[1]!.trim()
        // 只看纯文案的按钮：带表达式的（`{…}`）文案是动态的，静态判不了
        if (t && !t.includes("{") && t.length >= 2) 全部.add(t)
      }
    }
    const 撞的: string[] = []
    for (const a of 全部) {
      for (const b of 全部) {
        if (a !== b && b.includes(a)) 撞的.push(`「${a}」是「${b}」的一部分`)
      }
    }
    expect(撞的, "改掉其中一个：按名字找按钮时子串会指向两个东西").toEqual([])
  })

  /**
   * **`aria-label` 也算按钮名字**（2026-08-13 补，被咬了一次才补的）。
   *
   * 上一条只看 `<Button>…</Button>` 之间的可见文案。而 `getByRole(name)`
   * 取的是**可及名字**——有 `aria-label` 时它压过可见文案。
   *
   * 那天我给附件按钮起名「附上文件或文件夹」，它把侧栏那颗「文件」整个包住，
   * 于是 `getByRole("文件")` 同时命中两个元素。**症状是一条时红时绿的用例**
   * （撞不撞得上取决于当时屏幕上有没有输入卡），也就是最坏的那一种。
   *
   * **带插值的不参与比对**（`${…}`）：`删除项目：${名}` 这种永远带着一个
   * 对象的名字，按名字找它的用例写的是完整值；而只写「删除」的用例本来就该带
   * `exact: true`——精确匹配不做子串，那才是这条危险真正的边界。
   */
  it("**`aria-label` 与按钮文案之间也没有子串关系**", () => {
    /**
     * **`Row` 也算按钮**——它底下就是一个 `<Button variant="ghost">`
     * （见 `primitives.tsx`）。第一版只扫 `<Button>`，于是
     * **它抓不住自己那个案例**：撞车的另一头是侧栏那颗 `<Row>「文件」`。
     * 抓不住的扫描比没有更坏，本项目 2026-08-12 为这件事栽过两次。
     *
     * **输入框的 `aria-label` 不算**（「搜索命令」这种）：它们与按钮
     * **不同 role**，`getByRole("button", …)` 永远不会撞上——
     * 算进来就是假警，而假警会把扫描训练成噪声。
     */
    const 名字 = new Set<string>()
    const 块正则 = /<(Button|Row)\b[\s\S]*?<\/\1>/g
    const 可见 = />\s*([^<>{}]+?)\s*<\/(?:Button|Row)>/
    /**
     * **文案现在都包在 `t("…")` 里了**（2026-08-13 双语之后）。
     * 只认裸文本的话，这条扫描从那天起就等于关掉了——
     * 而它恰恰是那天被咬的那一条。
     */
    const 包着的 = />\s*\{t\("((?:[^"\\]|\\.)*)"\)\}\s*<\/(?:Button|Row)>/
    const 标签 = /aria-label=\{?t?\(?"((?:[^"\\]|\\.)*)"\)?\}?/
    for (const f of tsxFiles()) {
      for (const 块 of read(f).match(块正则) ?? []) {
        // Proper ARIA tabs are queried as tabs, not buttons. Short tab labels do not collide with toolbar actions.
        if (/^<(?:Button|Row)\b[^>]*\brole="tab"/.test(块)) continue
        for (const re of [可见, 包着的, 标签]) {
          const m = 块.match(re)
          const t = m?.[1]?.trim()
          if (t && !t.includes("{") && !t.includes("$") && t.length >= 2) 名字.add(t)
        }
      }
    }
    /**
     * **明确放行的几对，以及放行的条件。**
     *
     * 这条规则默认成立；例外要少、要具名、要写清代价。
     *
     * `设置` / `去设置`：前者是侧栏那个去处，后者是空态里指路的那句话。
     * 改任何一个都会让文案变差——`去设置`换成别的说法就不再说得出「去哪」，
     * 而那正是它存在的理由（本项目为「一句指路的话指向不存在的入口」栽过一次）。
     *
     * **代价必须由用例承担**：凡是按裸词 `设置` 找元素的地方，
     * 一律带 `exact: true`（精确匹配不做子串）。这一点由下面那条扫描盯着。
     */
    /**
     * `文件` / `上传文件`：前者是侧栏那个去处，后者是输入卡上那颗
     * （2026-08-16 作者要的：*「＋ 后面可以跟着文字，上传文件」*）。
     * 两个都是对的词——**那颗 `＋` 此前没有文字，正是本项目栽过两次的
     * 「看不见的能力等于不存在」**，不该为了躲开子串再把它藏回去。
     */
    // 用户指定问答按钮为“跳过”；首启“先跳过”属于另一输入面，测试使用 exact。
    // 单文件与目录下载必须保留清晰名称；相关 Electron 查询均用 exact。
    // 用户明确指定终端按钮提示为“返回会话”；它与设置页的“返回”分属不同输入面。
    // 终端用例限定 .dock 并使用 exact: true，保留指定措辞而不绕过扫描。
    // Approved chat-first editor labels belong to the editor/code-block surfaces.
    // Their UI/Electron tests query within the surface and/or use exact accessible names.
    // 新建项目的确认、目录选择各有原生用途；同弹窗操作使用exact可及名称。
    // 目录树「项目文件夹」预览结构，路径栏「设置项目文件夹」选择位置。下方要求按完整名称查找。
    const 放行 = new Set(["项目文件夹|设置项目文件夹", "取消|取消添加", "选择文件|选择文件夹", "设置|去设置", "文件|上传文件", "跳过|先跳过", "下载|下载文件夹", "上传文件|上传文件夹", "返回|返回会话", "编辑|收起代码编辑区", "编辑|在旁边编辑", "编辑|编辑脚本", "保存|保存脚本"])
    const 撞的: string[] = []
    for (const a of 名字) {
      for (const b of 名字) {
        if (a !== b && b.includes(a) && !放行.has(`${a}|${b}`)) {
          撞的.push(`「${a}」是「${b}」的一部分`)
        }
      }
    }
    expect(撞的, "按名字找元素时子串会指向两个东西——换一个说法").toEqual([])
  })

  /**
   * **放行的代价，由这条扫描收**（2026-08-16）。
   *
   * 上面那张放行表里写着：*「凡是按裸词找元素的地方，一律带 `exact: true`」*，
   * 后面跟着一句「这一点由下面那条扫描盯着」。**而那条扫描并不存在**——
   * 我今天加第二对放行时去找它，才发现那句话是空头支票。
   *
   * 一条只写在注释里的纪律，与没有纪律的区别只在于「下一个人会以为它有人管」。
   */
  it("**放行的那几个短词，用例里一律 `exact: true`**", () => {
    const e2e = join(import.meta.dirname, "..", "..", "e2e")
    const 短词 = ["设置", "文件", "项目文件夹"]
    const 犯规: string[] = []
    for (const f of readdirSync(e2e).filter((x) => x.endsWith(".spec.ts"))) {
      const src = readFileSync(join(e2e, f), "utf8")
      for (const 词 of 短词) {
        // `name: "设置"` 后面若没跟 `exact`，这一处就会同时指向两个元素
        const re = new RegExp(`name:\\s*"${词}"`, "g")
        for (const m of src.matchAll(re)) {
          /**
           * **只看真的在按角色找元素的地方。**
           *
           * 第一版把 `visual.spec.ts` 里那个**截图用例的名字**
           * （`{ name: "设置", go: … }`）也算了进去——一条假警。
           * 而假警会把扫描训练成噪声，那时它就什么都不证明了。
           */
          const 前 = src.slice(Math.max(0, m.index - 60), m.index)
          if (!/getBy\w*\(/.test(前)) continue
          const 尾 = src.slice(m.index, m.index + 80)
          if (!/exact:\s*true/.test(尾)) 犯规.push(`${f}：name: "${词}" 少了 exact: true`)
        }
      }
    }
    expect(犯规, "放行的前提就是这些地方精确匹配——不然那对撞车是真的").toEqual([])
  })

  /**
   * **JSX 里写下的类名，CSS 里必须真的有**（2026-08-16）。
   *
   * 起因：`工具权限` 那一屏的 `.perm-choice` **一条样式都没有**——
   * 类名在 JSX 里发明出来、CSS 里从没定义，于是两个选项挤成了一段连排的文字，
   * 单选钮、名字、说明全糊在一起。作者的原话是*「实在是太难看了」*。
   *
   * **这是同一个 bug 的第二次**：2026-08-13 那次是 `＋` 的菜单
   * （*「＋ 的这个样式，很难看，应该是一列的」*——`.menu` 那个类当时也没定义）。
   * 犯到第二次就该配判据了，不该再靠「记得写样式」。
   *
   * 只看**静态字面量**里的类名：模板串拼出来的（`row ${x ? "current" : ""}`）
   * 那一半是动态的，静态判不了——**判得了的先判住**，比一条都没有强得多。
   */
  it("**JSX 里的类名，styles.css 里都定义过**", () => {
    const css = read("styles.css")
    /**
     * **CSS 的注释也要剥掉**（2026-08-17）。
     *
     * 不剥的代价这个仓库刚付过：`styles.css` 里有两条注释在**讲述**
     * 「`.menu` 这个类根本没有定义」那次事故，而它们里面的字面量 `.menu`
     * 被这条扫描当成了定义。于是 A3 写下 `className="menu sess-config-menu"`
     * 时，扫描一声不吭——那个菜单**从那天起就没有底板**
     * （实测 `background: rgba(0,0,0,0)`、`box-shadow: none`），
     * 直到 2026-08-17 截图给作者看时才发现。
     *
     * **一条把「关于 bug 的记述」当成「bug 的修复」的扫描，正好在原地失效。**
     * TSX 那一侧第一版就剥了注释，CSS 这一侧漏了——
     * 两侧不对称，而不对称的那一侧就是漏的那一侧。
     */
    const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, "")
    const 有定义 = new Set<string>()
    for (const m of cssNoComments.matchAll(/\.([a-zA-Z][\w-]*)/g)) 有定义.add(m[1]!)
    const 缺的 = new Set<string>()
    for (const f of tsxFiles()) {
      /**
       * **先把注释剥掉。** 这个文件里有一句注释引用了 Hermes 的源码
       * （`<div className="ml-auto flex …">`），第一版把它当成了真的类名，
       * 于是报出 `.flex` / `.ml-auto` / `.…` 三条假警——
       * 而 `.…` 那条谁看了都会愣一下。**假警会把扫描训练成噪声。**
       */
      const src = read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
      /**
       * 两种写法都要看：
       *   `className="a b"`           静态
       *   `` className={`a ${x}`} ``  模板串——**取它里面的静态片段**
       *
       * **第二种不能漏**：`.perm-choice` 正是这么写的，而第一版只认静态串，
       * 于是它对那个 bug 视而不见（我是看截图发现的，不是它抓的）。
       * 一条抓不住自己那个案例的扫描，比没有更坏——本项目为此栽过两次。
       */
      /**
       * 紧挨着 `${…}` 的那一截**是前缀，不是完整类名**——
       * `` `usage-cell l${档}` `` 渲染出来是 `l3`，而 CSS 里定义的是 `.l0….l4`。
       * 所以这种片段只要求「是某个已定义类名的前缀」。
       *
       * 这条不是放水：`.perm-choice` 那个真 bug 恰好也是这个形状
       * （`` `perm-choice${…}` ``），而**没有任何类名以它开头**时照样红。
       */
      const 插值 = "\u0000"
      const 收 = (片: string, 允许前缀: boolean) => {
        for (const 名 of 片.trim().split(/\s+/)) {
          if (!名) continue
          if (名.includes(插值)) {
            if (!允许前缀) continue
            // **削干净**：两个插值可以挨在一起（`kout-${a}${b ? …}`），
            // 只削一个会留下一个看不见的字符，报出来是一条谁也看不懂的 `.kout- `
            const 前缀 = 名.slice(0, 名.indexOf(插值))
            if (前缀 && ![...有定义].some((d) => d.startsWith(前缀))) 缺的.add(`${f}：.${前缀}`)
            continue
          }
          if (!有定义.has(名)) 缺的.add(`${f}：.${名}`)
        }
      }
      for (const m of src.matchAll(/className="([^"{}$]+)"/g)) 收(m[1]!, false)
      for (const m of src.matchAll(/className=\{`([^`]*)`\}/g)) {
        收(m[1]!.replace(/\$\{[^}]*\}/g, 插值), true)
      }
    }
    /**
     * **既有欠账，2026-08-16 立此扫描时就有的 19 处。**
     *
     * 它们不是这次引入的，也不都坏（有些只是「没样式但也不需要」，
     * 比如 `.flex` / `.ml-auto` 这种没人实现的工具类，该做的是从 JSX 里删掉）。
     * 一次全修会把这条扫描的落地拖成一次大重构，而**扫描先立起来的价值更大**：
     * 从今天起**新增一个就红一次**。
     *
     * 这份清单**只能减不能加**——加一条就要在这里写明为什么。
     * 已经修掉的两处不在清单里：`.perm-choice`（工具权限那一屏挤成一段文字）
     * 与 `.skills-*`（Agent Skills 整屏没有样式）——它们正是这条扫描抓出来的第一批。
     */
    const 欠账 = new Set([
      "files.tsx：.preview", "files.tsx：.table-preview", "files.tsx：.tree-actions",
      "files.tsx：.tree-node", "panels.tsx：.tool-change", "panels.tsx：.turn-group",
      "primitives.tsx：.field-control", "primitives.tsx：.loader-label", "primitives.tsx：.opener",
      /**
       * **`views.tsx：.danger` 2026-08-19 划掉了。** 它此前只是一个名字：
       * 批量删除那颗写着 `className="danger"`，而 `styles.css` 里
       * 没有任何一条规则叫它——写它的人以为自己配了样式。
       * 现在 `.btn.danger` 是真的（只改前景色），所以它不再是欠账。
       */
      "remote.tsx：.remote-group", "views.tsx：.edit-btn",
      "views.tsx：.side-section-toggle",
      "views.tsx：.stopping", "views.tsx：.thought-label", "views.tsx：.who-name",
      "kernel-output-row.tsx：.kout-rich",
      /**
       * **这两条是身份，不是样式**（2026-08-17 剥掉 CSS 注释后浮出来的）。
       *
       * 几何全在 `.pill` 上，`.agent-pill` / `.model-pill` 只用来区分
       * 「这是哪一颗」——`styles.css` 第 901 行那条注释写着它们为什么必须
       * 是两个名字：**曾经共用一个类名，于是选择器一下子匹配到两个元素**。
       * 它们没有样式是对的，删掉反而会把那个 bug 请回来。
       */
      "views.tsx：.agent-pill", "views.tsx：.model-pill",
    ])
    expect(
      [...缺的].filter((x) => !欠账.has(x)).sort(),
      "这些类名只存在于 JSX 里——写它的人以为自己配了样式",
    ).toEqual([])
  })

  it("**画布一律 16×16，实心是默认** —— 描边是例外，例外要写明在哪", () => {
    const src = read("icons.tsx")
    expect(src, "画布必须是 16×16").toMatch(/viewBox="0 0 16 16"/)
    expect(src).toMatch(/fill="currentColor"/)
  })

  /**
   * **描边只开一道口子**（2026-08-15 收窄）。
   *
   * 这里原来写的是「一个 `stroke=` 都不许有」，理由是*「描边在淡色档上会先散掉」*。
   * 理由没错，但**它只对最淡的两档成立**：`--dawn-text-3/4` 是 50% / 30%，
   * 一条一像素出头的线掺进那个透明度就糊成一片灰；而 `--dawn-text-2` 是 70%，
   * 描边在那一档站得住。
   *
   * 作者 2026-08-15 要的是**两组图标一眼分得开**：上面固定入口实心，
   * 下面收纳标题描边。于是规则从「一律禁止」改成三条边界——
   * 口子**开在哪、开多宽、开给谁**。
   */
  it("描边只许走那一个共用壳 —— 散落各处的 stroke 挡不住漂移", () => {
    const src = read("icons.tsx")
    /**
     * **按函数体切，不按注释切。** 第一版拿「到下一句注释为止」当边界，
     * 变异测试当场拆穿：把一条野生 `stroke=` 插在那句注释前面，判据纹丝不动——
     * 因为它落进了「壳」里面。边界要挑**结构**，不能挑碰巧在附近的字。
     */
    const 头 = src.indexOf("function 描边壳")
    expect(头, "没找到共用的描边壳").toBeGreaterThan(-1)
    const 壳 = src.slice(头, src.indexOf("\n}\n", 头) + 3)
    expect(壳, "描边壳里没有 stroke").toContain("stroke=")
    expect(
      findLines(src.replace(壳, ""), (l) => /stroke=|strokeWidth=/.test(l)),
      "描边壳之外出现了 stroke。要么进壳，要么画实心",
    ).toEqual([])
  })

  it("描边不许比 1.5 细 —— 细线正是「散掉」的那个东西", () => {
    const 粗 = read("icons.tsx").match(/strokeWidth="([\d.]+)"/)
    expect(粗, "描边壳没写 strokeWidth").toBeTruthy()
    expect(Number(粗![1])).toBeGreaterThanOrEqual(1.5)
  })

  /**
   * **描边只用在不淡的档上。** 这条是上面那句理由的正身：
   * 描边图标当前只出现在收纳标题（`.side-section-icon`），
   * 而收纳标题的颜色必须是 `text-1` 或 `text-2`——
   * 哪天有人把标题调到 `text-3`，这里会先红。
   */
  /**
   * **两组图标靠虚实分开，不靠大小分开**（2026-08-15 作者报的）。
   *
   * 上一版给收纳标题的图标写了 `width: 14px`——比固定入口那组的 16px 小两档，
   * 而描边本来就比实心轻，于是看着更小。作者：*「讲真话，图标感觉比那组实心图标小一些。」*
   *
   * 大小一旦也不一样，看着就是「次一等」，而它们其实是并列的两组。
   * 所以这里盯的是：**收纳标题的图标不许覆盖尺寸**，跟着 `.icon` 那 16px 走。
   */
  it("收纳标题的图标不许自己改尺寸 —— 跟着 .icon 走", () => {
    const css = read("styles.css")
    const 段 = css.slice(css.indexOf(".side-section-icon {"))
    const 体 = 段.slice(0, 段.indexOf("}"))
    expect(
      findLines(体, (l) => /\b(width|height|font-size)\s*:/.test(l)),
      "收纳标题的图标覆盖了尺寸，会比固定入口那组小一号",
    ).toEqual([])
  })

  it("用描边的那一处，颜色不许掉到 text-3 以下", () => {
    const css = read("styles.css")
    const 分区 = css.slice(css.indexOf(".side-section {"), css.indexOf(".side-subhead {"))
    const 色 = 分区.match(/color:\s*var\((--dawn-text-\d)\)/)
    expect(色, ".side-section 没写颜色").toBeTruthy()
    expect(["--dawn-text-1", "--dawn-text-2"], "描边图标在这一档会散掉").toContain(色![1])
  })
})

describe("设计契约 · 引用的令牌必须真的存在", () => {
  /**
   * **2026-08-10 当场踩的**：写文件浏览的样式时顺手写了
   * `var(--dawn-border)` / `var(--dawn-text-sm)` / `var(--dawn-bg-raised)`——
   * 五个名字全是我编的，仓库里一个都没有。
   *
   * CSS 的失败方式是**沉默**：未定义的自定义属性让整条声明作废，
   * 边框不见、字色继承，看起来只是「样式差一点」，不会有任何报错。
   *
   * 这与已经写过的「不许写 `var(--x, 回退值)`」是同一件事的两半：
   * 那条防的是「回退值掩盖了没定义」，这条防的是「压根没定义」。
   */
  it("styles.css 里每个 --dawn-* 都在 tokens.css 里定义过", () => {
    const tokens = read("tokens.css")
    const defined = new Set(tokens.match(/--dawn-[a-z0-9-]+(?=\s*:)/g) ?? [])
    const styles = read("styles.css")
    const used = new Set(styles.match(/var\(\s*(--dawn-[a-z0-9-]+)/g)?.map((m) => m.replace(/var\(\s*/, "")) ?? [])
    const missing = [...used].filter((t) => !defined.has(t))
    expect(missing, `styles.css 引用了 tokens.css 里没有的令牌：${missing.join("、")}`).toEqual([])
  })
})

describe("设计契约 · 令牌不能用错位置", () => {
  /**
   * **同一天踩的第二次**：`--dawn-hairline` 是**宽度**（`0.5px`），不是颜色。
   * 写成 `border-bottom: 1px solid var(--dawn-hairline)` 会展开成
   * `1px solid 0.5px`——**整条声明作废，一条线都不画**，而且不报错。
   *
   * 上一条扫描防的是「令牌根本不存在」，这条防的是「令牌存在但类型不对」。
   * 两者的症状完全一样：**看起来只是样式差一点。**
   */
  it("颜色位上不许出现长度令牌", () => {
    const tokens = read("tokens.css")
    /** 值是一个纯长度的令牌——它们只能用在尺寸位上 */
    const lengths = new Set(
      [...tokens.matchAll(/(--dawn-[a-z0-9-]+)\s*:\s*(-?[\d.]+(?:px|rem|em))\s*;/g)].map((m) => m[1]),
    )
    const styles = read("styles.css")
    // `border[-x]: <宽度> solid var(--t)` 里的 `--t` 处在颜色位上
    const bad = [...styles.matchAll(/border[a-z-]*:\s*[^;]*?\bsolid\s+var\(\s*(--dawn-[a-z0-9-]+)/g)]
      .map((m) => m[1]!)
      .filter((t) => lengths.has(t))
    expect(bad, `这些令牌是长度，却用在了颜色位上：${[...new Set(bad)].join("、")}`).toEqual([])
  })
})

describe("设计契约 · 第三方渲染器的挂点", () => {
  /**
   * **给 streamdown 写样式只许挂 `data-streamdown` 属性，不许挂它的 class。**
   *
   * 2026-08-10 的教训：我们用 `streamdown` 却从来没引它的样式，
   * 它那套 Tailwind 类（`my-4` / `flex` / `sticky` / `text-muted-foreground` …）
   * 在这个项目里一个都不存在——于是**代码块的换行整段塌成一行**，
   * 下载／复制／全屏三个按钮裸露地堆在左边。
   *
   * 修的时候如果顺手挂到它的 class 上，会换来一个更坏的东西：
   * **看起来好了，而它下一次构建就能悄悄换掉类名**。
   * `data-streamdown` 是它对外的稳定契约，挂那里。
   */
  it("styles.css 不引用 streamdown 的 Tailwind 类名", () => {
    const styles = read("styles.css")
    // 只看 `.md` 作用域内的选择器行
    const mdLines = styles.split("\n").filter((l) => l.trimStart().startsWith(".md "))
    /** Tailwind 的形态：`.md .flex`、`.md .text-xs`、`.md .my-4` 这类 */
    // KaTeX's documented display wrapper is its CSS API, not a generated
    // Streamdown/Tailwind utility. Allow only this exact containment rule.
    const 可疑 = mdLines.filter((l) =>
      /\.md\s+\.[a-z]+(-[a-z0-9/[\]]+)*[\s,{]/.test(l) && l.trim() !== ".md .katex-display {",
    )
    expect(
      可疑,
      `这些行挂在了第三方的 class 上，改用 [data-streamdown="…"]：\n${可疑.join("\n")}`,
    ).toEqual([])
  })
})

/**
 * **送进模型的工具名，必须过各家 API 的形状**（2026-08-15 实测踩的）。
 *
 * 作者用 DeepSeek 时整段对话发不出去：
 *
 * > `400: Invalid 'tools[14].function.name': string does not match pattern.`
 * > `Expected a string that matches the pattern '^[a-zA-Z0-9_-]+$'`
 *
 * 根因是我按「我们自己觉得合理」定了 MCP 服务器名的形状（还允许中文），
 * **没按送出去之后谁在收**。而代价远超那一个工具：工具清单是整轮请求的
 * 一部分，一个名字不合格，**这段对话的每一句都发不出去**——
 * 而那条 400 里只字未提 MCP，人根本不会往这儿想。
 *
 * MCP 那条路已经在运行时拦住了（`名字过得了API`）。这里扫的是**另一半**：
 * 我们代码里**写死**的那些工具名（`run_code`、`subagent` …）。
 * 它们今天都是 ASCII，但这个仓库的工具名是可以随手加的——
 * **规则可判定，就该有扫描**，而不是指望下一个人记得。
 */
describe("设计契约 · 工具名要过得了模型 API", () => {
  it("**代码里写死的工具名都是 `^[a-zA-Z0-9_-]+$`**", () => {
    const 形状 = /^[a-zA-Z0-9_-]+$/
    const 坏的: string[] = []
    const 缺的: string[] = []
    let 读到 = 0
    for (const f of [
      "../../src/tools/run-code.ts",
      "../../src/tools/mcp-tool.ts",
      // 2026-09-28：原写的 `src/tools/subagent.ts` 从来不存在（工具在 `src/subagent/tool.ts`）——「不存在不算错」把它一直漏着
      "../../src/subagent/tool.ts",
      "../../src/subagent/child.ts",
      "../../src/tools/look-at-image.ts",
      "../../src/tools/propose-plan.ts",
      "../../src/tools/inspect-data.ts",
    ]) {
      /**
       * 2026-09-28：原来是 `new URL(f, import.meta.url)` + `catch { continue }`——这个文件在 jsdom 里跑，
       * `import.meta.url` 不是 file: 协议，每个文件都抛、都被当成「不存在」跳过，这条扫描一直什么都没扫。
       * 改成按目录拼路径；不存在照旧不算错，但**一个都没读到**要红。
       */
      const 路径 = join(import.meta.dirname, f)
      // 2026-09-28（M-5）：少了一个就红——原先「不存在不算错」，工具文件改名 / 挪走之后这条扫描会悄悄少扫一份。
      // 工具真的删了，就把它从这张名单里删掉（那是一次有意识的决定）
      if (!existsSync(路径)) {
        缺的.push(f)
        continue
      }
      读到++
      for (const m of readFileSync(路径, "utf8").matchAll(/^\s*name:\s*"([^"]+)"/gm)) {
        if (!形状.test(m[1]!)) 坏的.push(`${f}：${m[1]}`)
      }
    }
    expect(缺的, "名单上的工具文件找不到——改了名 / 挪了位置就改这张名单，删了就从名单里删").toEqual([])
    expect(读到, "一个工具文件都没读到——路径拼错了，这条扫描形同虚设").toBeGreaterThan(0)
    expect(坏的, "这个名字送进模型会让整轮请求 400，而报错里不会提到它").toEqual([])
  })

  it("**先出方案的两个工具名**（写在 `protocol/plan.ts` 的常量里）也是 `^[a-zA-Z0-9_-]+$`", () => {
    const src = readFileSync(join(import.meta.dirname, "../../src/protocol/plan.ts"), "utf8")
    const 名 = [...src.matchAll(/^export const (出方案工具名|看数据工具名) = "([^"]+)"/gm)].map((m) => m[2]!)
    expect(名, "两个常量都得找得到——找不到说明改了名字，这条扫描要跟着改").toHaveLength(2)
    for (const n of 名) expect(n).toMatch(/^[a-zA-Z0-9_-]+$/)
  })
})

/**
 * **输入法组词途中那一下回车不许被当成确认**（2026-09-06 作者报的）。
 *
 * 他在输入卡里打了 `woyaoyigewenjian`，候选词还没上屏就按了回车——
 * 那一串拼音被当成话发给了模型。CDP 量到的事实是
 * `keydown · key=Enter · keyCode=13 · isComposing=true`，
 * 而当时全项目只有笔记本的 cell 看了这一位。
 *
 * 这是一条**可判定**的规则，所以它在这里而不是在谁的记性里（准入规则 2）：
 * **任何按 `Enter` 做事的键盘处理器，都必须先问一句 `在组词(e)`。**
 *
 * 覆盖两种写法：`onKeyDown={(e) => { … }}` 与 `onKeyDown={名字}`（另处定义的函数）。
 */
describe("设计契约 · 输入法", () => {
  /** 从 `起` 处那个 `{` 开始，取到配平的 `}` 为止 */
  function 取块(text: string, 起: number): string {
    const 开 = text.indexOf("{", 起)
    if (开 === -1) return ""
    let 深 = 0
    for (let i = 开; i < text.length; i += 1) {
      if (text[i] === "{") 深 += 1
      else if (text[i] === "}") {
        深 -= 1
        if (深 === 0) return text.slice(开, i + 1)
      }
    }
    return text.slice(开)
  }

  /** 一个文件里所有键盘处理器的函数体 */
  function 键盘处理器们(text: string): { 名: string; 体: string }[] {
    const 出: { 名: string; 体: string }[] = []
    for (const m of text.matchAll(/onKeyDown=\{/g)) {
      const 后 = text.slice(m.index + m[0].length, m.index + m[0].length + 80)
      const 引用 = /^([A-Za-z一-龥_$][\w一-龥$]*)\}/.exec(后.trimStart())
      if (引用) {
        // `onKeyDown={onKeyDown}`：去找那个函数自己
        const 定义 = new RegExp(`(?:const|function)\\s+${引用[1]}\\s*[=(]`).exec(text)
        if (定义) 出.push({ 名: 引用[1]!, 体: 取块(text, 定义.index) })
        continue
      }
      出.push({ 名: `onKeyDown@${text.slice(0, m.index).split("\n").length}`, 体: 取块(text, m.index) })
    }
    return 出
  }

  it("**按 Enter 做事的键盘处理器，都先问一句 `在组词(e)`**", () => {
    const 漏的: string[] = []
    for (const f of tsxFiles()) {
      const text = read(f)
      for (const { 名, 体 } of 键盘处理器们(text)) {
        if (!体.includes('"Enter"')) continue
        // `isComposing` 直接写也算（笔记本那处早就这么写的）
        if (体.includes("在组词") || 体.includes("isComposing")) continue
        漏的.push(`${f}：${名}`)
      }
    }
    expect(漏的, "组词途中那一下回车会被当成确认——先 `if (在组词(e)) return`").toEqual([])
  })
})

/**
 * 转录区的滚动（2026-09-16，作者从 2026-08-14 报到今天的那一条的自动化形式）。
 *
 * 两条规则，都是量出来之后才写下来的，不是设计偏好：
 *
 * ① **贴底库那两处，外层不许是能滚的容器。** 真正在滚的是
 *    `StickToBottom.Content` 自己造的那层 `height:100%` 的 div。外层再带 `auto`，
 *    对话区就是两层能滚的容器——滚轮落在哪一层取决于鼠标在不在里层，
 *    而外层一滚，同样绝对定位的「回到底部」浮标就被一起拽上去。
 *
 * ② **`.sr-only` 必须钉住一个角。** 不钉就落在静态位置上，而静态位置是在
 *    **包含块**的坐标系里算的、不吃中间那层滚动容器的 scrollTop：
 *    转录末尾那颗「正在思考」因此把 `.turns` 的滚动区撑出去四千多像素
 *    （探针实测 0 → 4117）。①、② 各修一半，缺一条这个 bug 就还在。
 */
describe("设计契约 · 转录区只许有一层滚动", () => {
  const css = () => readFileSync(join(UI_DIR, "styles.css"), "utf8")

  /**
   * 取某条规则的声明块，**并把块里的注释抹掉**。
   *
   * 不抹的话这条扫描会被自己的解释绊倒：`.turns` 块里那段注释要引用
   * 它禁止的 `overflow: auto` 才说得清楚为什么禁。与本文件顶上
   * `isComment` 同一条理由——**文档要能提到它禁止的东西**。
   */
  function 规则块(text: string, 选择器: string): string {
    const i = text.indexOf(`\n${选择器} {`)
    if (i < 0) throw new Error(`找不到规则 ${选择器}`)
    const j = text.indexOf("}", i)
    return text.slice(i, j).replace(/\/\*[\s\S]*?\*\//g, "")
  }

  it("**`.turns` 与 `.nb-cells` 都不是滚动容器**", () => {
    const text = css()
    for (const 选择器 of [".turns", ".nb-cells"]) {
      const 块 = 规则块(text, 选择器)
      expect(块, `${选择器}：外层带 auto/scroll 就多出一条能被滚的容器`).not.toMatch(
        /overflow(-y)?: *(auto|scroll)/,
      )
      expect(块, `${选择器}：要 clip——hidden 仍然是滚动容器，代码与聚焦滚动照样能设 scrollTop`).toMatch(
        /overflow: *clip/,
      )
    }
  })

  it("**`.sr-only` 钉住了一个角**", () => {
    const 块 = 规则块(css(), ".sr-only")
    expect(块).toMatch(/position: *absolute/)
    expect(块, "不钉角就用静态位置，转录末尾那颗会把祖先的滚动区撑出去几千像素").toMatch(
      /(^|\n)\s*(top|left|inset): /,
    )
  })
})

/**
 * **自己的气泡只按字定宽，动作行不撑它**（2026-09-29，作者批的）。
 *
 * 2026-09-27 起用户气泡下面多了一颗带字的「回到这句之前」，而包裹层 `.turn.user .turn-body` 是 `width: max-content`——
 * 它取的是**气泡与动作行里宽的那个**，于是「好」一个字的气泡被撑到约 180px。
 * 判据落在几何的源头上：包裹层**不许按内容定宽**（max/min/fit-content 都是「取子项的大者」），子项各自靠右；
 * 气泡的 82% 上限留在 `.turn.user .bubble` 上、相对整段。位置本身由 `e2e/composer-history-copy.spec.ts` 量。
 */
describe("设计契约 · 自己的气泡只按字定宽", () => {
  const css = () => readFileSync(join(UI_DIR, "styles.css"), "utf8")
  function 规则块(text: string, 选择器: string): string {
    const i = text.indexOf(`\n${选择器} {`)
    if (i < 0) throw new Error(`找不到规则 ${选择器}`)
    const j = text.indexOf("}", i)
    return text.slice(i, j).replace(/\/\*[\s\S]*?\*\//g, "")
  }

  it("**`.turn.user .turn-body` 不按内容定宽、子项靠右**；上限在气泡自己身上", () => {
    const text = css()
    const 包裹 = 规则块(text, ".turn.user .turn-body")
    expect(包裹, "包裹层按内容定宽 = 取气泡与动作行的大者，短气泡会被动作行撑宽").not.toMatch(
      /(^|[\s;])(min-|max-)?width: *(max-content|min-content|fit-content)/,
    )
    expect(包裹, "子项（气泡、动作行）要各自靠右").toMatch(/align-items: *flex-end/)
    expect(规则块(text, ".turn.user .bubble"), "气泡的上限要在它自己身上、相对整段").toMatch(/max-width: *82%/)
    // 没有别的规则再把 `.turn.user .bubble` 放开到 100%（那是旧做法里「上限挪到包裹层」的另一半）
    expect(text.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/\n\.turn\.user \.bubble \{ *max-width: *100%/)
  })
})

/**
 * **过程压低、人话抬高**（2026-09-30，学 dsh 的 C13 / C14 / C15，作者看三列对比图后定）。
 *
 * dsh 好看是两件一起：工具过程是一行灰字，用户的话在一个看得清的气泡里。
 * 只做前一半，画面整体变「平」、反而不像——作者当场指出过。所以两半各配一条扫描。
 */
describe("设计契约 · 过程压低、人话抬高", () => {
  const css = () => readFileSync(join(UI_DIR, "styles.css"), "utf8")
  function 规则块(text: string, 选择器: string): string {
    const i = text.indexOf(`\n${选择器} {`)
    if (i < 0) throw new Error(`找不到规则 ${选择器}`)
    const j = text.indexOf("}", i)
    return text.slice(i, j).replace(/\/\*[\s\S]*?\*\//g, "")
  }

  it("**单条工具保持扁平，执行步骤组使用用户确认的浅底卡片**", () => {
    const text = css()
    for (const 选择器 of [".tool"]) {
      const 块 = 规则块(text, 选择器)
      expect(块, `${选择器} 又画了线——过程是配角`).not.toMatch(/(^|[;\s])border(-left)?:/)
      expect(块, `${选择器} 又有了底`).not.toMatch(/(^|[;\s])background(-color)?:/)
    }
    expect(规则块(text,'.tool-group')).toContain('var(--dawn-surface-sidebar)')
  })

  it('脑形电路是本地单色矢量，仅右侧线路使用流光且支持减少动画',()=>{
    const source=read('brain-circuit.tsx'),text=css()
    expect(source).not.toMatch(/[🧠🤖]|<img|https?:/u)
    expect(source).toContain('stroke="currentColor"')
    expect(规则块(text,'.brain-circuit-brain')).toContain('animation: none')
    expect(text).toContain('.brain-circuit-icon[data-active="true"] .brain-circuit-wires path')
    expect(text).toMatch(/prefers-reduced-motion: reduce[\s\S]*?brain-circuit-wires path \{ animation: none; stroke-dasharray: none/)
  })

  it("**成功的「成功」只对眼睛藏，读屏照读**（不许 display:none / visibility:hidden）", () => {
    const 块 = 规则块(css(), ".tool.ok .tool-status")
    expect(块).toMatch(/clip-path: *inset\(50%\)/)
    expect(块).not.toMatch(/display: *none|visibility: *hidden/)
  })

  it("**代码块是平的**：不带阴影令牌", () => {
    expect(规则块(css(), '.md [data-streamdown="code-block"]')).not.toMatch(/--dawn-shadow-/)
  })

  it("浅色外壳与白色工作面分层；暗色仍保留深浅层级", () => {
    const tok = readFileSync(join(UI_DIR, "tokens.css"), "utf8")
    const 亮 = tok.slice(0, tok.indexOf(":root.dawn-dark {"))
    const 暗 = tok.slice(tok.indexOf(":root.dawn-dark {"))
    const 档 = (块: string, 名: string) => Number(块.match(new RegExp(`--theme-surface-${名}: var\\(--theme-gray-(\\d+)\\)`))?.[1])
    expect(档(亮, "panel"), "工作面保持纯白").toBe(0)
    expect(亮).toMatch(/--theme-surface-app: #f6f6f3;/)
    expect(亮).toMatch(/--theme-surface-sidebar: #f6f6f3;/)
    expect(档(暗, "app"), "暗色对话区要比侧栏深（档号越大越深）").toBeGreaterThan(档(暗, "sidebar"))
  })

  it("**小白块不用面色**：头像圆与等待秒数放在对话区上，面色与底同色就消失", () => {
    for (const 选择器 of [".who-avatar", ".thought-secs"]) {
      expect(规则块(css(), 选择器), `${选择器} 用了 surface-*`).not.toMatch(/background: *var\(--dawn-surface-/)
    }
  })

  it("**自己的气泡底色跟着主题色走**", () => {
    expect(规则块(css(), ".turn.user .bubble"), "换主题色时气泡要跟着变——这是 dsh 没有、我们有的").toMatch(
      /background: *color-mix\([^;]*var\(--dawn-accent\)/,
    )
  })
})

describe("设计契约 · 对话节奏与 diff 统计", () => {
  const css = () => readFileSync(join(UI_DIR, "styles.css"), "utf8")
  function 规则块(text: string, 选择器: string): string {
    const i = text.indexOf(`\n${选择器} {`)
    if (i < 0) throw new Error(`找不到规则 ${选择器}`)
    const open = text.indexOf("{", i)
    return 取块(text, open).replace(/\/\*[\s\S]*?\*\//g, "")
  }

  it("**同轮过程紧、答复与过程中等、轮与轮之间宽**", () => {
    const text = css()
    expect(规则块(text, ".tool")).toMatch(/margin: *2px 0/)
    expect(规则块(text, ".tool-group")).toMatch(/margin: *2px 0/)
    expect(规则块(text, ".completed-process-head")).toMatch(/margin: *var\(--dawn-space-4\)/)
    expect(text).toMatch(/\.tool \+ \.turn,\s*\.tool-group \+ \.turn \{ *margin-top: *var\(--dawn-space-4\)/)
    expect(规则块(text, ".turn + .turn")).toMatch(/margin-top: *var\(--dawn-space-6\)/)
  })

  it("**代码块标题与复制操作随长代码滚动仍可见**", () => {
    const text = css()
    expect(规则块(text, '.md [data-streamdown="code-block"]')).toMatch(/overflow: *clip/)
    expect(规则块(text, '.md [data-streamdown="code-block-header"]')).toMatch(/position: *sticky/)
    expect(规则块(text, '.md [data-streamdown="code-block-header"]')).toMatch(/top: *0/)
    expect(规则块(text, '.md [data-streamdown="code-block"] > div:has([data-streamdown="code-block-actions"])')).toMatch(/position: *sticky/)
    expect(规则块(text, '.md [data-streamdown="code-block-actions"]')).toMatch(/position: *sticky/)
  })

  it("**文件列表与选中文件都把增删数拆开并持续带浅色**", () => {
    const source = read("review.tsx")
    expect(source).toContain('className="review-added"')
    expect(source).toContain('className="review-removed"')
    expect(规则块(css(), ".review-added")).toMatch(/color: *var\(--dawn-success\)/)
    expect(规则块(css(), ".review-added")).toMatch(/background: *color-mix\(/)
    expect(规则块(css(), ".review-removed")).toMatch(/color: *var\(--dawn-danger\)/)
    expect(规则块(css(), ".review-removed")).toMatch(/background: *color-mix\(/)
  })
})

describe("设计契约 · 对话字号只有一根轴", () => {
  const css = () => readFileSync(join(UI_DIR, "styles.css"), "utf8")
  const tokens = () => readFileSync(join(UI_DIR, "tokens.css"), "utf8")
  function 规则块(text: string, 选择器: string): string {
    const i = text.indexOf(`\n${选择器} {`)
    if (i < 0) throw new Error(`找不到规则 ${选择器}`)
    return 取块(text, text.indexOf("{", i)).replace(/\/\*[\s\S]*?\*\//g, "")
  }

  it("**字号根值 17px；行高与代码字都由它派生**", () => {
    expect(tokens()).toMatch(/--dawn-chat-size: *17px/)
    expect(tokens()).toMatch(/--dawn-chat-leading: *calc\(var\(--dawn-chat-size\) \* 1\.75\)/)
    expect(规则块(css(), ".turns")).toMatch(/--dawn-ui-size: *calc\(var\(--dawn-chat-size\) \* 0\.866667\)/)
    expect(规则块(css(), ".turns")).toMatch(/--dawn-code-size: *calc\(var\(--dawn-chat-size\) - 2px\)/)
  })

  it("**对话里的文字层级、说话人头像与动作图标跟字号缩放**", () => {
    expect(规则块(css(), ".md h1")).toMatch(/font-size: *1\.4em/)
    expect(规则块(css(), ".md h2")).toMatch(/font-size: *1\.2em/)
    expect(规则块(css(), ".md h3")).toMatch(/font-size: *1\.05em/)
    expect(规则块(css(), ".turn .who")).toMatch(/font-size: *1em/)
    expect(规则块(css(), ".who-avatar")).toMatch(/width: *calc\(var\(--dawn-chat-size\) \* 2\)/)
    expect(规则块(css(), ".turn-actions .btn-icon")).toMatch(/width: *calc\(var\(--dawn-chat-size\) \* 1\.866667\)/)
  })
})

describe("设计契约 · 思考段落摘要", () => {
  const css = () => readFileSync(join(UI_DIR, "styles.css"), "utf8")

  it("摘要在行内渐隐；扫光只在用户未减弱动效时启用", () => {
    expect(css()).toMatch(/\.thought-preview\s*\{[^}]*mask-image: linear-gradient\(/s)
    expect(css()).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\.thought-preview\.sweeping\s*\{[^}]*animation: thought-preview-sweep/s)
    expect(css()).toMatch(/@keyframes thought-preview-sweep\s*\{/)
  })
})

/**
 * **壳不订阅整份转录**（2026-09-22，`perf-render`）。
 *
 * 基线：`App` 顶层 `useStore($items)` 时，模型每吐一段字，侧栏、坞、顶栏整壳重渲染，
 * 30 轮历史时每段字 470 个组件陪跑，慢机器上掉到 10 帧/秒。壳要的只是派生值
 * （`$回合进行中`、`$笔记本cells`），事件处理里读 `$items.get()`。
 * 学自 Hermes 同一条注释：*"ChatView must not subscribe to $messages"*。
 */
describe("设计契约 · 回复时不卡", () => {
  it("**`App.tsx` 不订阅 `$items`**", () => {
    const 代码 = read("App.tsx").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
    expect(代码).not.toMatch(/useStore\(\s*\$items\s*\)/)
  })

  /** Main composer keeps follow-up queue/redirect semantics; child steering has an explicit epoch-bound channel. */
  it("主对话只留一种排队；子任务纠偏使用独立的代次与回执协议", () => {
    const SRC=join(import.meta.dirname,"../../src")
    for(const file of ["ui/App.tsx","ui/composer-input-surface.tsx","runtime/types.ts"]){
      const path=join(SRC,file)
            expect(findLines(readFileSync(path,"utf8"),line=>/["'`]steer["'`]/.test(line)),file).toEqual([])
    }
    const protocol=readFileSync(join(SRC,"protocol/subagent-control.ts"),"utf8")
    expect(protocol).toContain("expectedEpoch:z.number().int().positive()")
    expect(protocol).toContain("['accepted','applied','interrupted']")
    const childControl=read("subagent-pane.tsx")
    expect(childControl).toContain("expectedEpoch:request.current.epoch")
    expect(childControl).toContain('data-steering-status={receipt.status}')
    for(const key of Object.keys(EN))expect(key).not.toContain("插队")
  })

  /**
   * **pi 会自己压缩上下文——压了必须出声**（2026-09-27，上下文用量与压缩 spec §1 a / §4 ③）。
   * 此前 native 的 `translate` 对 `compaction_start` / `compaction_end` 走 `default: return`：pi 一直在静默地压，转录里一个字都没有。
   * 另一半：`setAutoCompactionEnabled` / `setCompactionEnabled` 会写 pi 的 `settings.json`（`setCompactionEnabled` 末尾 `this.save()`）——
   * 我们的设置不许悄悄落进 pi 的配置文件；要改压缩参数走 `SettingsManager.applyOverrides`（只在内存里）。
   */
  it("**压缩必须出声**：native 的 translate 接 compaction_start / compaction_end；src 里不调会写 pi 配置文件的压缩开关", () => {
    const SRC = join(import.meta.dirname, "../../src")
    const native = readFileSync(join(SRC, "runtime", "native.ts"), "utf8")
    expect(findLines(native, (l) => /e\.type === "compaction_start"/.test(l)), "translate 要接 compaction_start").not.toEqual([])
    expect(findLines(native, (l) => /e\.type === "compaction_end"/.test(l)), "translate 要接 compaction_end").not.toEqual([])
    const 走 = (d: string): string[] =>
      readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? 走(join(d, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [join(d, e.name)] : [],
      )
    const 犯的: string[] = []
    for (const f of 走(SRC)) {
      for (const l of findLines(readFileSync(f, "utf8"), (line) => /\.(setAutoCompactionEnabled|setCompactionEnabled)\s*\(/.test(line))) {
        犯的.push(`${f.slice(SRC.length + 1)}:${l}`)
      }
    }
    expect(犯的, "压缩参数走 applyOverrides（内存里），不写 pi 的 settings.json").toEqual([])
  })
})

describe("设计契约 · 完成轮答复永远留在过程收纳之外", () => {
  it("过程分组仅收工具、思考与有标记的进展，结果与答复保持独立条目", () => {
    const source = read("turn-process.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
    const classifier = source.match(/export function 是独立过程\([\s\S]*?\n\}/)?.[0]
    expect(classifier).toBeTruthy()
    expect(classifier).toMatch(/item\.type === "tool"/)
    expect(classifier).toMatch(/item\.type === "turn" && item\.who === "agent" && Boolean\(item\.thinking\)/)
    expect(classifier).not.toMatch(/kernelOutput|subagents|plan|generated|case/i)

    const view = read("views.tsx")
    expect(view).toContain("过程归属.get(块.item.id)") // only selected process IDs can suppress a row
    expect(view).toContain("owner ? null : body")
    const process = read("response-process.ts")
    expect(process).toContain("...tools.map(tool => tool.id)")
    expect(process).toContain("...turns.filter(turn => turn.progress).map(turn => turn.id)")
    expect(view).toContain("ResponseProcessView")
    expect(view).toContain("案例表.has(item.id)")
    expect(view).toContain("generated: 本轮产物")
    expect(view).toContain("hideThinking: true")
  })
})

describe("设计契约 · 回退这一轮", () => {
  /**
   * **`data/raw/` 一个字节都不动**（2026-09-27，作者的规矩；spec §5）。存档模块里判断「是不是原始数据」只有一个判据 `在原始数据里()`，
   * 目录名只从 `science-layout.ts` 的 `原始数据目录` 取——两处各写各的，改一处忘一处时，**存档跳过的目录和门拦的目录就对不上**。
   */
  it("**`checkpoints.ts` 不写 `data/raw` 字面量，只用 `原始数据目录`**", () => {
    const 代码 = readFileSync(join(import.meta.dirname, "../../src/project/checkpoints.ts"), "utf8")
    expect(findLines(代码, (l) => /["'`]data\/raw/.test(l))).toEqual([])
    // 2026-09-28：同一行还引了 `方案目录`（回退不碰批准过的方案）——认名单里有它，不认整行一字不差
    expect(代码).toMatch(/import \{[^}]*原始数据目录[^}]*\} from "\.\.\/policy\/science-layout\.js"/)
  })
})

describe("设计契约 · 桌面通知只有一个出口", () => {
  /**
   * **系统通知只许从 `src/electron/desktop-notify.ts` 出去**（桌面通知，2026-09-27）。
   * e2e 看不见系统通知，靠的是那个文件里的假出口（`DAWN_FAKE_NOTIFY=1`）把每一条记下来——
   * 别处再 `new Notification(` 一次，那一条就绕过了注入缝。渲染进程的 Web `Notification` 同理禁掉
   * （它在隐藏窗口里的行为随平台而变，而且 e2e 抓不到）。角标（`setBadgeCount`）与任务栏闪（`flashFrame`）同一个理由。
   */
  const SRC = join(import.meta.dirname, "../../src")
  const 出口文件 = join(SRC, "electron", "desktop-notify.ts")
  /**
   * **按整份文本扫，不按行**（2026-09-28 审查）：`new\n  electron.Notification(` 拆成两行的也要抓到。
   * 多抓三样绕路：`app.dock.setBadge(`（macOS 角标的另一扇门）、`app.badgeCount =`（Linux / macOS 的属性写法）、
   * 解构 / 导入时改名（`{ Notification: N }`、`Notification as N`——改了名 `new N(` 就逃过了上面那条）。
   */
  const 碰系统 = [
    /\bnew\s+(?:[\p{L}\p{N}_$]+\s*\.\s*)?Notification\s*\(/gu,
    /\bsetBadgeCount\s*\(/g,
    /\bflashFrame\s*\(/g,
    /\bdock\s*\??\.\s*setBadge\s*\(/g,
    /\bbadgeCount\s*=(?!=)/g,
    /\{[^{}]*\bNotification\s*:\s*[\p{L}_$][\p{L}\p{N}_$]*\s*[,}]/gu,
    /\bNotification\s+as\s+[\p{L}_$]/gu,
  ]
  /** 整份文本里犯了哪几处：`行号: 那一行`（多行的报起头那一行） */
  const 犯处 = (文: string): string[] =>
    碰系统.flatMap((re) =>
      [...文.matchAll(re)].map((m) => {
        const 行 = 文.slice(0, m.index).split("\n").length
        return `${行}: ${文.split("\n")[行 - 1]!.trim()}`
      }),
    )
  const 走 = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? 走(join(d, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [join(d, e.name)] : [],
    )

  it("**`new Notification(` / `setBadgeCount(` / `flashFrame(` 只在 `src/electron/desktop-notify.ts`**", () => {
    const 犯的: string[] = []
    for (const f of 走(SRC)) {
      if (f === 出口文件) continue
      for (const l of 犯处(readFileSync(f, "utf8"))) 犯的.push(`${f.slice(SRC.length + 1)}:${l}`)
    }
    expect(犯的, "系统通知走 src/electron/desktop-notify.ts 的出口（真 / 假同一个 `点了`）").toEqual([])
  })

  it("扫描认得出绕路的写法（多行 new、dock.setBadge、badgeCount =、改名）", () => {
    expect(犯处("const n = new\n  electron.Notification(\n  { title })")).toHaveLength(1)
    expect(犯处("app.dock.setBadge('3')")).toHaveLength(1)
    expect(犯处("app.dock?.setBadge('3')")).toHaveLength(1)
    expect(犯处("app.badgeCount = 3")).toHaveLength(1)
    expect(犯处("if (app.badgeCount === 3) {}")).toEqual([])
    expect(犯处("const { Notification: N } = require('electron')")).toHaveLength(1)
    expect(犯处("import { Notification as N } from 'electron'")).toHaveLength(1)
    expect(犯处("new 某.Notification()")).toHaveLength(1)
    expect(犯处("a\nb\nconst n = new\n  electron.Notification(x)")).toEqual(["3: const n = new"])
  })

  it("出口文件自己确实三样都用了——扫描不是在扫一个空集", () => {
    const 文 = readFileSync(出口文件, "utf8")
    expect(文).toMatch(/new\s+d\.Notification\s*\(/)
    expect(文).toMatch(/setBadgeCount\s*\(/)
    expect(文).toMatch(/flashFrame\s*\(/)
  })
})

/**
 * **全文搜索只读**（2026-09-27，会话全文搜索 spec §4 ③）。
 *
 * 搜索读的 pi 记录此刻可能正被一段活着的会话追加。pi 的 `SessionManager.open` / `continueRecent` 遇到旧版本记录
 * 或空文件会**重写那个文件**（`_rewriteFile`）——搜一下就把别人正在写的文件重写一遍，那是会丢话的。
 * 所以读记录的那个文件里只许有只读的入口：`parseSessionEntries` + `SessionManager.inMemory`。
 */
describe("设计契约 · 全文搜索只读", () => {
  /**
   * 搜索这条路上的每个文件（2026-09-28 审查补宽）：读记录、搜索器、还原、匹配规则。
   * `subagent/run-dir.ts` 不在里面（它要写 meta.json），它读会话文件走的是本名单里 `pi-record.ts` 的 `读记录同步`。
   */
  const 搜索路径 = [
    "src/runtime/pi-record.ts",
    "src/runtime/history.ts",
    "src/workbench/session-search.ts",
    "src/workbench/restored-items.ts",
    "src/protocol/search-match.ts",
  ]
  const 写盘的名字 = "writeFile|appendFile|rename|rm|rmdir|unlink|mkdir|mkdtemp|copyFile|cp|truncate|ftruncate|createWriteStream|symlink|link|chmod|chown|utimes"
  /** 一行里有没有会写盘（或可能写盘）的入口 */
  const 写盘 = (l: string) =>
    /SessionManager\.(open|create|continueRecent|forkFrom)\s*\(/.test(l) ||
    /\bnew\s+SessionManager\s*\(/.test(l) ||
    /\bopen(Sync)?\s*\(/.test(l) ||
    /\.append\w*\s*\(/.test(l) ||
    new RegExp(`\\b(${写盘的名字})(Sync)?\\s*\\(`).test(l)
  /** 从 fs 引进写盘的名字——**改了名也算**（`import { writeFile as w }` 之后 `w(` 扫不出来） */
  const 引进写盘 = (文: string) =>
    [...文.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["'](?:node:)?fs(?:\/promises)?["']/g)].flatMap((m) =>
      m[1]!
        .split(",")
        .map((x) => x.trim().split(/\s+as\s+/)[0]!.trim())
        .filter((名) => new RegExp(`^(${写盘的名字}|open)(Sync)?$`).test(名)),
    )
  function 犯的(文: string): string[] {
    return [...findLines(文, 写盘), ...引进写盘(文).map((名) => `import ${名}`)]
  }

  it("**搜索路径上的文件不经任何会写盘的入口**（pi 的 open/create/append…、fs 的写、改了名的写）", () => {
    for (const f of 搜索路径) {
      const 文 = readFileSync(join(import.meta.dirname, "../..", f), "utf8")
      expect(犯的(文), `${f}：读 pi 记录只许走 parseSessionEntries + SessionManager.inMemory`).toEqual([])
    }
  })

  it("扫描本身抓得住（种一个违例看它红）", () => {
    expect(犯的(`const sm = SessionManager.open(f)`)).toHaveLength(1)
    expect(犯的(`const sm = new SessionManager(cwd, dir)`)).toHaveLength(1)
    expect(犯的(`sm.appendMessage(m)`)).toHaveLength(1)
    expect(犯的(`const h = await open(p, "w")`)).toHaveLength(1)
    expect(犯的(`fs.writeFileSync(p, "")`)).toHaveLength(1)
    expect(犯的(`import { readFile, writeFile as w } from "node:fs/promises"`)).toEqual(["import writeFile"])
    expect(犯的(`import {\n  readFileSync,\n  appendFileSync as 追加,\n} from "fs"`)).toEqual(["import appendFileSync"])
    expect(犯的(`import { readFile, stat } from "node:fs/promises"\nconst x = parseSessionEntries(t)`)).toEqual([])
  })

  it("搜索也经过的 `续接哪份`（pi-resume.ts）只读：唯一的 open 是只读打开；会写的只有 `续接或新建`，搜索不调它（2026-09-29）", () => {
    const 文 = readFileSync(join(import.meta.dirname, "../../src/runtime/pi-resume.ts"), "utf8")
    const 只读段 = 文.replace(/\/\*[\s\S]*?\*\//g, "").replace(/export function 续接或新建[\s\S]*?\n}\n/, "")
    expect(只读段, "没切掉 `续接或新建`——扫描要跟着改").not.toMatch(/function 续接或新建/)
    expect(findLines(只读段, 写盘).filter((l) =>
      !l.includes(`openSync(path, "r")`) && !l.includes(`SessionManager.open(path).getBranch()`),
    )).toEqual([])
    const 搜索侧 = 搜索路径.map((f) => readFileSync(join(import.meta.dirname, "../..", f), "utf8")).join("\n")
    expect(搜索侧).not.toMatch(/续接或新建/)
  })
})

/**
 * **续接不走 pi 的 `continueRecent`**（2026-09-29，普通对话选了文件夹之后上下文断掉）。
 *
 * 给它自己的目录时它只认 header 里 `cwd` 等于此刻工作目录的记录；我们的记录目录跟着对话搬家（`rehome`），
 * header 里还是旧目录 → 一份都对不上 → 悄悄新开一段。主对话、子 agent、团队成员一律走 `pi-resume.ts` 的 `续接或新建`。
 */
describe("设计契约 · 续接不走 continueRecent", () => {
  const SRC = join(import.meta.dirname, "../../src")
  const 调用 = (l: string) => /\.continueRecent\s*\(/.test(l)
  it("src 里没有一处调 `continueRecent(`", () => {
    const 犯 = (readdirSync(SRC, { recursive: true }) as string[])
      .filter((f) => /\.(ts|tsx|mts)$/.test(f) && !f.endsWith(".d.ts"))
      .flatMap((f) =>
        findLines(readFileSync(join(SRC, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), 调用).map((l) => `${f}:${l}`),
      )
    expect(犯).toEqual([])
  })
  it("扫描本身抓得住", () => {
    expect(findLines(`const sm = SessionManager.continueRecent(cwd, dir)`, 调用)).toHaveLength(1)
    expect(findLines(`/** 不走 \`continueRecent\` */`, 调用)).toEqual([])
  })
})

/**
 * pi 的扩展与工具启停（2026-09-28 审查，安全）。
 *
 * ①**每个 `new DefaultResourceLoader(` 都带 `noExtensions: true`，每个 `createAgentSession(` 都传自己建的 `resourceLoader`**
 *   （不传的话 pi 自己建一个默认的，照样加载扩展）。扩展注册的工具不经过方案期门与权限门。
 * ②**`setActiveTools*(` 只在两处按标记启停的地方调**，参数只由「已经启用的」与「我们自己装的」那几个名字拼成——
 *   pi 的注册表里内置工具一直都在（`noTools: "builtin"` 只是不启用），按名字一启用就是一件没套门的工具。
 */
describe("pi 扩展与工具启停", () => {
  const SRC = join(import.meta.dirname, "../../src")
  const 源文件 = (): { f: string; 文: string }[] =>
    (readdirSync(SRC, { recursive: true }) as string[])
      .filter((f) => /\.(ts|tsx|mts)$/.test(f) && !f.endsWith(".d.ts"))
      .map((f) => ({ f, 文: readFileSync(join(SRC, f), "utf8") }))
  /** 去掉注释（行注释与块注释），免得说明文字里的名字被当成调用 */
  const 去注释 = (文: string) => 文.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
  /** 从 `(` 起配对到对应的 `)`，回括号里的文字 */
  const 括号里 = (文: string, 左: number): string => {
    let 深 = 0
    for (let i = 左; i < 文.length; i++) {
      if (文[i] === "(") 深++
      else if (文[i] === ")" && --深 === 0) return 文.slice(左 + 1, i)
    }
    return 文.slice(左 + 1)
  }
  const 调用们 = (文: string, 名: RegExp): { 参数: string; 位: number }[] =>
    [...文.matchAll(名)].map((m) => ({ 参数: 括号里(文, m.index! + m[0].length - 1), 位: m.index! }))

  function 扩展违例(文0: string): string[] {
    const 文 = 去注释(文0)
    return [
      ...调用们(文, /\bnew\s+DefaultResourceLoader\s*\(/g)
        .filter((c) => !/\bnoExtensions\s*:\s*true\b/.test(c.参数))
        .map(() => "DefaultResourceLoader 没带 noExtensions: true"),
      ...调用们(文, /\bcreateAgentSession\s*\(/g)
        .filter((c) => !/\bresourceLoader\b/.test(c.参数))
        .map(() => "createAgentSession 没传自己的 resourceLoader"),
    ]
  }

  /** 启停参数里只许出现的名字：已启用的（`别的`，由 getActiveToolNames().filter 来）、我们装的（READ_MAIN_SESSION、方案工具名们） */
  const 许的名字 = new Set(["on", "别的", "READ_MAIN_SESSION", "名"])
  function 启停违例(文0: string): string[] {
    const 文 = 去注释(文0)
    return 调用们(文, /\.setActiveTools\w*\s*\(/g).flatMap((c) => {
      // 原样重设已启用的那组（换模型后借它让 pi 重建系统提示词，2026-09-28）：一个名字都没多，放行
      if (/^\s*[\p{L}_$][\p{L}\p{N}_$]*\.getActiveToolNames\(\)\s*$/u.test(c.参数)) return []
      const 名们: string[] = c.参数.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) ?? []
      const 坏 = 名们.filter((n) => !许的名字.has(n))
      if (坏.length || /["'`]/.test(c.参数)) return [`setActiveTools 参数里有不认识的名字：${c.参数}`]
      // 往回找这一段函数体：`别的` 必须由已启用的过滤出来，`名` 必须取自我们装的方案工具名单
      const 前文 = 文.slice(Math.max(0, c.位 - 600), c.位)
      if (名们.includes("别的") && !/getActiveToolNames\(\)\s*\.filter\(/.test(前文)) return ["别的 不是由 getActiveToolNames().filter 来的"]
      if (名们.includes("名") && !/this\.方案工具名们\.get\(/.test(前文)) return ["名 不是取自 this.方案工具名们"]
      return []
    })
  }

  it("每个 DefaultResourceLoader 带 noExtensions: true、每个 createAgentSession 传 resourceLoader", () => {
    const 犯 = 源文件().flatMap(({ f, 文 }) => 扩展违例(文).map((x) => `${f}：${x}`))
    expect(犯).toEqual([])
    // 真有这些调用（扫描没扫空）
    const 数 = 源文件().reduce((n, { 文 }) => n + 调用们(去注释(文), /\bnew\s+DefaultResourceLoader\s*\(/g).length, 0)
    expect(数).toBeGreaterThanOrEqual(2)
  })

  it("setActiveTools* 只用已启用的与我们装的名字", () => {
    const 犯 = 源文件().flatMap(({ f, 文 }) => 启停违例(文).map((x) => `${f}：${x}`))
    expect(犯).toEqual([])
    const 数 = 源文件().reduce((n, { 文 }) => n + 调用们(去注释(文), /\.setActiveTools\w*\s*\(/g).length, 0)
    expect(数).toBeGreaterThanOrEqual(2)
  })

  it("扫描本身抓得住（种违例看它红）", () => {
    expect(扩展违例(`const r = new DefaultResourceLoader({ cwd, agentDir })`)).toHaveLength(1)
    expect(扩展违例(`const r = new DefaultResourceLoader({ cwd, noExtensions: false })`)).toHaveLength(1)
    expect(扩展违例(`// noExtensions: true\nconst r = new DefaultResourceLoader({ cwd })`)).toHaveLength(1)
    expect(扩展违例(`const r = new DefaultResourceLoader({ cwd, noExtensions: true })`)).toEqual([])
    expect(扩展违例(`await createAgentSession({ cwd, model })`)).toHaveLength(1)
    expect(扩展违例(`await createAgentSession({ cwd, resourceLoader })`)).toEqual([])
    expect(启停违例(`s.setActiveToolsByName(["ls"])`)).toHaveLength(1)
    expect(启停违例(`s.setActiveToolsByName([...s.getActiveToolNames(), "bash"])`)).toHaveLength(1)
    expect(启停违例(`s.setActiveTools(names)`)).toHaveLength(1)
    expect(启停违例(`session.setActiveToolsByName(session.getActiveToolNames())`)).toEqual([])
    expect(启停违例(`session.setActiveToolsByName([...session.getActiveToolNames(), "bash"])`)).toHaveLength(1)
    expect(启停违例(`const 别的 = [...all]\ns.setActiveToolsByName(别的)`)).toHaveLength(1)
    expect(
      启停违例(`const 别的 = s.getActiveToolNames().filter((n) => n !== X)\ns.setActiveToolsByName(on ? [...别的, READ_MAIN_SESSION] : 别的)`),
    ).toEqual([])
  })
})

/**
 * **先出方案的门不许被绕过**（2026-09-27，spec §4 ③）。
 *
 * 方案期「只看不改」是 `native.ts` 给每一件工具套的一层门撑着的——提示词只是帮它规划。那层门挂在一个名字上：
 * 交给 pi 的 `customTools` 是 `方案期包过的`。哪天有人为了修别的把它换回 `customTools`，**单测照样全绿**
 * （判据在 `policy/plan-mode.ts` 里逐条测着），而门一次都不会被调——`ToolGate` 当年就是这么闲置了很久的。
 */
describe("设计契约 · 先出方案", () => {
  it("**`native.ts` 交给 pi 的 `customTools` 只能是 `方案期包过的`**", () => {
    const src = readFileSync(join(import.meta.dirname, "../../src/runtime/native.ts"), "utf8")
    const 交的 = [...src.matchAll(/customTools:\s*([A-Za-z_\u4e00-\u9fa5][\w\u4e00-\u9fa5]*)/g)].map((m) => m[1])
    expect(交的.length, "找不到 `customTools:`——建会话那一句改了形状，这条扫描要跟着改").toBeGreaterThan(0)
    expect(交的.every((x) => x === "方案期包过的"), `交给 pi 的是 ${交的.join("、")}`).toBe(true)
  })
  it("明确讨论约束与统一指引必须装入 native 工具入口", () => {
    const src = readFileSync(join(import.meta.dirname, "../../src/runtime/native.ts"), "utf8")
    expect(src).toContain("讨论执行指引,")
    const gate = src.slice(src.indexOf("private 套方案期门("), src.indexOf("private 收方案("))
    expect(gate).toContain("讨论拒绝理由(name,")
    expect(gate).toContain("sessionManager.getBranch()")
    expect(gate.indexOf("if (讨论理由)")).toBeLessThan(gate.indexOf("await this.记轮基线"))
    expect(src).not.toContain("if (!gate && !provenance) return undefined")
  })

  it("**开关旁那行原因字不许截成省略号**：按钮上不许挂 title，截掉就没处读了（D7，2026-09-28 审查）", () => {
    const 块 = read("styles.css").match(/\.plan-toggle-why\s*\{([^}]*)\}/)
    expect(块, "找不到 `.plan-toggle-why` 那一块——改名了，这条扫描要跟着改").toBeTruthy()
    expect(块![1]).not.toMatch(/text-overflow\s*:\s*ellipsis|white-space\s*:\s*nowrap/)
  })
})

// Structured questions are a human interaction, outside process folding and permissions.
describe("结构化澄清问答", () => {
  it("仅正文可滚动，回答区不参与正文收缩", () => {
    const css = read("styles.css")
    const rule = (selector: string) => {
      const start = css.indexOf(`${selector} {`)
      expect(start).toBeGreaterThanOrEqual(0)
      return 取块(css, css.indexOf("{", start))
    }
    expect(rule(".question-card")).toMatch(/overflow:\s*hidden/)
    expect(rule(".question-card")).not.toMatch(/overflow-y:\s*auto|max-height:\s*min\(300px/)
    expect(rule(".question-card-body")).toMatch(/overflow-y:\s*auto/)
    expect(rule(".question-card-footer")).toMatch(/flex:\s*0 0 auto/)
  })
  it("卡片独立于输入组件，按会话回答；UI 不调用权限操作", () => {
    const card = read("question-card.tsx")
    expect(card).not.toMatch(/answerPermission|runtime\//)
    expect(card).toContain("在组词(e)")
    expect(card).toContain("locked.current")
    const views = read("views.tsx")
    expect(views).toContain('className="composer-card" hidden={questionTakeover}')
    expect(views).toContain("useQuestionTakeover(session.sessionId, pendingQuestions)")
    expect(views.indexOf("<QuestionCard")).toBeLessThan(views.indexOf("<ComposerInputSurface", views.indexOf("<QuestionCard")))
    expect(read("turn-process.ts")).not.toMatch(/item\.type === "question"/)
    expect(read("App.tsx")).toContain('sessionId: s.sessionId, requestId')
  })
})


describe("脚本文本阅读样式", () => {
  it("文档和脚本共用预览外框、单行标题和坞底色，正文独立滚动", () => {
    const css = read("styles.css")
    expect(css).toMatch(/\.preview-document,\s*\.preview-script\s*\{[^}]*border: 1px solid var\(--dawn-accent\)/)
    expect(css).toMatch(/\.preview-document > \.preview-head,\s*\.preview-script > \.preview-head\s*\{[^}]*flex-wrap: nowrap/)
    expect(css).toMatch(/\.right-dock \.preview-document,\s*\.right-dock \.preview-script\s*\{[^}]*background: var\(--dawn-surface-sidebar\)/)
    expect(css).toMatch(/\.preview-document > \.preview-body\s*\{[^}]*min-height: 0;[^}]*overflow: auto/)
    expect(css).toMatch(/\.script-preview-actions\s*\{[^}]*flex: 0 1 auto;[^}]*min-width: 0;[^}]*overflow: auto/)

  })
  it("文件树免外框，路径保持单行，预览和选中文件保留主题色", () => {
    const css = read("styles.css")
    const block = (selector: string) => {
      const start = css.indexOf(selector + " {")
      expect(start, `missing ${selector}`).toBeGreaterThanOrEqual(0)
      return 取块(css, css.indexOf("{", start))
    }
    const code = block(".preview-code")
    expect(code).toContain("border: 0")
    expect(code).toContain("padding: 0")
    expect(code).toContain("font-size: var(--dawn-code-size)")
    expect(code).toContain("line-height: 1.55")
    expect(code).toContain("overflow: auto")
    expect(block(".preview-script")).toContain("overflow: hidden")
    expect(block(".preview-script")).toContain("border: 1px solid var(--dawn-accent)")
    expect(block(".preview-script")).toContain("border-radius: var(--dawn-radius-sm)")
    expect(block(".preview-script")).toContain("padding: var(--dawn-space-3)")
    expect(block(".right-dock .preview-script")).toContain("background: var(--dawn-surface-sidebar)")
    expect(block(".file-preview:has(> .preview-script)")).toContain("overflow: hidden")
    const list = block(".artifacts-compact")
    expect(list).toContain("border: 1px solid var(--dawn-accent)")
    expect(list).toContain("border-radius: var(--dawn-radius-sm)")
    expect(list).toContain("padding: var(--dawn-space-2)")
    const tree = block(".file-tree")
    expect(tree).not.toMatch(/border:/)
    expect(tree).toContain("overflow: auto")
    expect(tree).toContain("container: file-list / inline-size")
    expect(block(".files-breadcrumbs .btn > span")).toContain("text-overflow: ellipsis")
    const selectedName = block(".tree-row.active .name")
    expect(selectedName).toContain("color: var(--dawn-accent)")
    expect(selectedName).toContain("font-weight: var(--dawn-weight-semibold)")
    expect(block(".file-tree-box")).not.toMatch(/border-(bottom|right):/)
    expect(block(".files-wide .file-tree-box")).not.toMatch(/border-(bottom|right):/)
    const files = read("files.tsx")
    const row = files.slice(files.indexOf("function FileRow("), files.indexOf("function DirNode("))
    expect(row).toContain('className="file-when"')
    expect(row).toContain('className="file-size"> · {bytes(e.size)}')
    expect(row).toContain("年月日时分(e.modifiedAt)")
    expect(read("state/right-dock.ts")).toContain("FILE_TREE_HEIGHT_DEFAULT = 160")
  })
  it("脚本头单行排列，文件名可滚动，低预览高度时保留代码空间", () => {
    const css = read("styles.css")
    const head = css.match(/\.preview-script > \.preview-head\s*\{([^}]*)\}/)?.[1]
    expect(head, "脚本头必须单独约束高度，避免裁切阅读操作和代码").toBeTruthy()
    expect(head).toContain("max-height: 50%")
    expect(head).toContain("overflow: auto")
    expect(head).toContain("min-height: 0")
    const name = css.match(/\.preview-script > \.preview-head \.name\s*\{([^}]*)\}/)?.[1]
    expect(name, "文件名保持一行并可滚动").toBeTruthy()
    expect(head).toContain("flex-wrap: nowrap")
    expect(name).toContain("white-space: nowrap")
    expect(name).toContain("overflow: auto")
    expect(name).not.toMatch(/line-clamp|text-overflow\s*:\s*ellipsis/)
  })

})


it("紧凑导航的CSS初值与宽度状态一致，分组和归档共用名称列", () => {
  const state = read("state/sidebar.ts"), tokens = read("tokens.css"), styles = read("styles.css")
  const width = state.match(/SIDEBAR_DEFAULT = (\d+)/)![1]
  expect(tokens).toContain(`--dawn-sidebar-w: ${width}px`)
  expect(tokens).toContain(`--dawn-sidebar-content-w: ${width}px`)
  expect(styles).toContain("grid-template-columns: 16px 16px var(--dawn-sidebar-label-w) max-content")
  expect(styles).toContain("flex: 0 0 calc(var(--dawn-sidebar-label-w) + var(--dawn-space-4))")
})

describe("设计契约 · 会话菜单同一份定义", () => {
  it("侧栏和顶部分栏都复用共享动作组件，不各自维护菜单文案", () => {
    for (const file of ["views.tsx", "session-tabs.tsx"]) {
      const source = read(file)
      expect(source, file).toContain("<SessionMenuItems")
      expect(source, file).not.toContain('t("复制会话 ID")')
      expect(source, file).not.toContain('t("在访达中打开工作目录")')
    }
  })
})

describe("设计契约 · 会话分析路线", () => {
  it("路线 UI 复用文件预览与共享阻塞判定，不从运行时读取或解析自然语言生成路线", () => {
    const src = read('analysis-route.tsx')
    expect(src).toContain('FilePreview')
    const step = read('analysis-route-step.tsx')
    expect(step).toContain('localizedRouteBlockers')
    expect(read('state/analysis-route.ts')).toContain('routeContinueBlockers(route, stepId)')
    expect(src).not.toMatch(/from\s+["'][^"']*(?:runtime|session\/store)/)
    expect(src).not.toMatch(/window\.(?:prompt|confirm)|fetch\(/)
    expect(src.indexOf('<AnalysisRouteMap')).toBeLessThan(src.indexOf('{preview?<>'))
    expect(src).toContain(':selectedStep?<AnalysisRouteStep')
    expect(step).toContain("tab==='files'")
    expect(read('views.tsx')).toContain('displayRouteMessage(item.text)')
  })
})

it("顶栏按钮复用可见浮层，不靠原生title，宽度与侧栏共用变量", () => {
  const app=read("App.tsx"), styles=read("styles.css"), topbar=read("topbar.tsx")
  expect(app).toContain("<Topbar active=")
  const nav = read('topbar-navigation.tsx')
  for (const page of [app, read('study/layout.tsx')]) expect(page).toContain('<TopbarNavigation')
  expect(app).toContain('brandHint={t("新建任务")}')
  expect(nav).toContain('data-tooltip={props.brandHint}')
  expect(nav).toContain('data-tooltip={t("快捷键速查")}')
  expect(topbar).toContain('createPortal(')
  expect(topbar).toContain('role="tooltip"')
  expect(styles).toContain('width: calc(var(--dawn-sidebar-content-w) - var(--dawn-space-4))')
})

it("新建项目不收集自定义Agent Context，预览读取现有科研目录清单", () => {
  const source=read('project-dialog.tsx')
  expect(source).not.toContain('agentContext')
  expect(source).not.toContain('project-context')
  expect(source).toContain("import { 科研目录 } from '../policy/science-layout.js'")
  expect(source).toContain('aria-pressed={scienceLayout}')
  expect(source).toContain('aria-expanded={showScienceLayout}')
})


describe('首页入口布局', () => {
  it('keeps one brand and lets the three larger actions share a row', () => {
    const homeShell = read('App.tsx').split('className="app-shell app-home-shell"')[1]!.split('</footer>')[0]!
    expect(homeShell).not.toContain('<header')
    const css = read('styles.css')
    expect(css).toContain('.app-home-actions .icon { width: 20px; height: 20px; }')
    expect(css).not.toContain('.app-home-new-chat { flex-basis: 100%')
  })
})

// The literature window has its own entry point and lazy-loaded panels. Parse
// JSX attributes so callbacks, comments and nested tags cannot end a match.
describe("设计契约 · 文献窗口与会话文献坞", () => {
  const shapes = new Set([
    "mindmap.tsx:study-map-item",         // draggable node
    "reader-plot.tsx:study-plot-image",   // plot coordinates
    "reference-view.tsx:ex-node",        // positioned graph node
  ])
  it("递归检查共享按钮、图标提示与文本控件，图形命中区域按文件和类名单独保留", () => {
    const files = [
      ...readdirSync(join(UI_DIR, "study"), { recursive: true, encoding: "utf8" })
        .filter(f => f.endsWith(".tsx")).map(f => join("study", f)),
      ...tsxFiles().filter(f => /^study-dock(?:-.*)?\.tsx$/.test(f)),
    ]
    const violations: string[] = []
    for (const file of files) {
      const code = source(file)
      const { program, errors } = parseSync(file, code)
      expect(errors, file).toEqual([])
      new Visitor({
        JSXOpeningElement(element) {
          if (element.name.type !== "JSXIdentifier") return
          const tag = element.name.name
          if (!["button", "Button", "Row", "input", "textarea", "select"].includes(tag)) return
          const props = new Map<string, string>()
          for (const attr of element.attributes) {
            if (attr.type !== "JSXAttribute" || attr.name.type !== "JSXIdentifier") continue
            const value = attr.value
            const literal = value?.type === "JSXExpressionContainer" ? value.expression : value
            props.set(attr.name.name, literal?.type === "Literal" ? String(literal.value) :
              value ? code.slice(value.start, value.end) : "")
          }
          const fail = (message: string) => violations.push(
            file + ":" + code.slice(0, element.start).split("\n").length + " <" + tag + "> " + message,
          )
          const classes = props.get("className") ?? ""
          if (tag === "input" || tag === "textarea" || tag === "select") {
            if (tag === "input" && ["file", "checkbox", "color"].includes(props.get("type") ?? "")) return
            if (!/(?:^|\s)control(?:\s|$)/.test(classes)) fail("需要共享 .control")
            return
          }
          if (tag === "button" && !shapes.has(relative(join(UI_DIR, "study"), join(UI_DIR, file)) + ":" + classes))
            fail("使用 Button 或 Row")
          if (props.has("title")) fail("使用 DAWN 提示，不使用原生 title")
          if (props.get("size") === "icon" &&
            (!props.get("aria-label")?.trim() || !props.get("data-tooltip")?.trim()))
            fail("图标按钮需要 aria-label 和 data-tooltip")
        },
      }).visit(program)
    }
    expect(violations).toEqual([])
  })
})
