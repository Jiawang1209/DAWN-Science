/**
 * 图标（2026-08-12）。
 *
 * 作者：*「我觉得我们的图标也没有 workbuddy 好看，这个我觉得也要学习，
 * 我觉得他们的图标质感非常的棒。」*
 *
 * ## 量出来的三条，质感就出在这里
 *
 * CDP 连上运行中的 WorkBuddy 读它的 60 个 `<svg>`，主力形态是：
 *
 * ```
 * <svg viewBox="0 0 16 16" fill="currentColor" width=16 height=16 aria-hidden="true">
 * 色：rgba(0,0,0,.7)      高亮那颗：rgba(0,0,0,.9)
 * ```
 *
 * 1. **实心，`fill: currentColor`，`stroke: none`。**
 *    我原本猜它是线性描边——**量出来正好相反**。实心的好处不是「好看」，
 *    是它跟着文字色走：那四档透明度（1 / .7 / .5 / .3）一套下来，
 *    图标与它旁边的字**永远在同一档上**，暗色也不用另配一份。
 *    描边图标做不到这件事：`stroke-width` 是绝对的，颜色一淡它就先散掉。
 * 2. **16×16 的画布上画 16px 的图标**，不是把 24 的缩下来——
 *    边缘正好压在像素上，不发虚。
 * 3. **`aria-hidden="true"`**：图标从不承担含义，含义在它旁边的字里。
 *
 * ## 我们不取它的 path
 *
 * 与读 Hermes / Rho 同一条纪律：**读事实，不读表达**。
 * 量到的是「16px / 实心 / currentColor」这三条**做法**，
 * 那些 `d="M6.6651 0.0001L8.747…"` 是它的表达，一个字节都不抄。
 * 下面每一个 path 都是照着这三条自己画的。
 *
 * ## 为什么不是 emoji
 *
 * 此前侧栏用的是 `💬` `📁` `＋`。emoji 是**彩色字形**——
 * 它吃不到 `currentColor`，于是永远脱离那四档层次；
 * 而且它跟着操作系统的字体走，**同一份代码在两台机器上长得不一样**。
 */

/** 所有图标共用的外壳。**尺寸与 `aria-hidden` 只在这里定义一次** */
function 壳({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <svg
      className={className ? `icon ${className}` : "icon"}
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

type 图标属性 = { className?: string }

/** 对话。一颗实心气泡，左下角一个小尖 */
export function 对话图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M8 2.5c3.3 0 5.8 2 5.8 4.7 0 2.6-2.5 4.7-5.8 4.7-.5 0-1-.1-1.5-.2l-2.9 1.3a.4.4 0 0 1-.5-.5l.7-1.9C2.7 9.8 2.2 8.7 2.2 7.2 2.2 4.5 4.7 2.5 8 2.5Z" />
    </壳>
  )
}

/** 文件夹。**这里是工作路径的意思**，不是「文件」 */
export function 文件夹图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M2 4.6c0-.8.6-1.4 1.4-1.4h2.7c.4 0 .8.2 1.1.5l.8.9h4.6c.8 0 1.4.6 1.4 1.4v5.4c0 .8-.6 1.4-1.4 1.4H3.4c-.8 0-1.4-.6-1.4-1.4V4.6Z" />
    </壳>
  )
}

/** 首页项目用双色文件夹，背面和右侧会话的项目色标一致。 */
export function 项目文件夹图标() {
  return <壳>
    <path d="M.6 4.1c0-1 .7-1.7 1.7-1.7h3.6l1.7 1.7h6.1c.9 0 1.7.7 1.7 1.7v.5H.6Z" />
    <path opacity=".8" d="M.6 7.1h14.8v5c0 1-.8 1.7-1.7 1.7H2.3c-1 0-1.7-.7-1.7-1.7Z" />
  </壳>
}

/** 加号。**用它替掉全角「＋」**——那个字符的粗细与位置跟着字体走 */
export function 加号图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M7.2 3.2a.8.8 0 0 1 1.6 0v4h4a.8.8 0 0 1 0 1.6h-4v4a.8.8 0 0 1-1.6 0v-4h-4a.8.8 0 0 1 0-1.6h4v-4Z" />
    </壳>
  )
}

/**
 * 带圈的加号（2026-08-16，作者：*「＋ 其实可以做一个 ＋ 带有一个圈的图标」*）。
 *
 * 画法仍守着这个文件开头那三条：**16 画布、实心、`currentColor`**。
 * 圈是一个**环**（两条子路径反向绕，非零填充规则自己把中间掏空）——
 * 不是 `stroke`：描边的粗细是绝对的，颜色一淡它就先散掉，
 * 而这颗图标旁边就跟着一行字，两者必须永远在同一档上。
 */
/** 实心圆、＋镂空（2026-08-25 作者：「上传文件本身也该是实心灰」）——灰黑只靠 color 变 */
export function 实心圆加号图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path
        fillRule="evenodd"
        d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm-.75 3.9a.75.75 0 0 1 1.5 0v2.35h2.35a.75.75 0 0 1 0 1.5H8.75v2.35a.75.75 0 0 1-1.5 0V8.75H4.9a.75.75 0 0 1 0-1.5h2.35V4.9Z"
      />
    </壳>
  )
}

export function 圆加号图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 1.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z" />
      <path d="M7.25 4.9a.75.75 0 0 1 1.5 0v2.35h2.35a.75.75 0 0 1 0 1.5H8.75v2.35a.75.75 0 0 1-1.5 0V8.75H4.9a.75.75 0 0 1 0-1.5h2.35V4.9Z" />
    </壳>
  )
}

/** 用量。三根高低不同的柱子（S21，2026-08-16） */
export function 用量图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M2.4 9.2a1 1 0 0 1 1-1h1.2a1 1 0 0 1 1 1v3.6a1 1 0 0 1-1 1H3.4a1 1 0 0 1-1-1V9.2Zm4.8-3.6a1 1 0 0 1 1-1h1.2a1 1 0 0 1 1 1v7.2a1 1 0 0 1-1 1H8.2a1 1 0 0 1-1-1V5.6ZM12 2.6a1 1 0 0 1 1-1h1.2a1 1 0 0 1 1 1v10.2a1 1 0 0 1-1 1H13a1 1 0 0 1-1-1V2.6Z" />
    </壳>
  )
}

/** 记忆(2026-08-25)。一颗大脑轮廓太做作——用「层叠的三条」示意分层记忆 */
export function 记忆图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M8 1.8 14 5 8 8.2 2 5 8 1.8Z" />
      <path d="M2.6 8.1 8 11l5.4-2.9.9.5L8 12.2 1.7 8.6l.9-.5Z" />
      <path d="M2.6 11.1 8 14l5.4-2.9.9.5L8 15.2 1.7 11.6l.9-.5Z" />
    </壳>
  )
}

/** 更多（⋯）。三颗实心圆点 */
export function 更多图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <circle cx="3.6" cy="8" r="1.25" />
      <circle cx="8" cy="8" r="1.25" />
      <circle cx="12.4" cy="8" r="1.25" />
    </壳>
  )
}

/** 复制：两张描边圆角方形（2026-10-25，用户 P3）。 */
export function 复制图标({ className }: 图标属性 = {}) {
  return (
    <描边壳 {...(className ? { className } : {})}>
      <rect x="2.5" y="4.5" width="9" height="9" rx="2" />
      <path d="M5 2.5h6.5a2 2 0 0 1 2 2V11" />
    </描边壳>
  )
}

export function 下划线图标({ className }: 图标属性 = {}) {
  return (
    <描边壳 {...(className ? { className } : {})}>
      <path d="M4 2.5v5a4 4 0 0 0 8 0v-5M3 14h10" />
    </描边壳>
  )
}

/** 铅笔：与复制按钮共用 16px、1.5px 描边，表示「改这句话」。 */
export function 铅笔图标({ className }: 图标属性 = {}) {
  return (
    <描边壳 {...(className ? { className } : {})}>
      <path d="m10.5 2.5 3 3-7.5 7.5-3.5.5.5-3.5 7.5-7.5Z" />
      <path d="m8.5 4.5 3 3" />
    </描边壳>
  )
}

/** 回退（2026-09-27）：一支逆时针折回的箭头——「回到这句之前」 */
export function 回退图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M5.3 2.4a.9.9 0 0 1 0 1.3L4.2 4.8h4.6a4.6 4.6 0 0 1 0 9.2H6a.9.9 0 0 1 0-1.8h2.8a2.8 2.8 0 0 0 0-5.6H4.2l1.1 1.1a.9.9 0 1 1-1.3 1.3L1.4 6.4a.9.9 0 0 1 0-1.3L4 2.4a.9.9 0 0 1 1.3 0Z" />
    </壳>
  )
}

/** 吸管（2026-08-24 取色器）：斜着的滴管，尖端一滴 */
export function 吸管图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M13.9 2.1a2.2 2.2 0 0 0-3.1 0l-1.6 1.6-.5-.5a.75.75 0 1 0-1.06 1.06l4.1 4.1a.75.75 0 1 0 1.06-1.06l-.5-.5 1.6-1.6a2.2 2.2 0 0 0 0-3.1Z" />
      <path d="M9.6 6.5l-5.3 5.3a1.5 1.5 0 0 0-.4.7l-.5 2a.6.6 0 0 0 .7.7l2-.5a1.5 1.5 0 0 0 .7-.4l5.3-5.3-2.5-2.5Z" />
    </壳>
  )
}

/** 置顶。一枚图钉 */
export function 置顶图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M9.9 1.4a1 1 0 0 1 1.4 0l3.3 3.3a1 1 0 0 1-.6 1.7l-1.6.2-3 3 .3 2.2a1 1 0 0 1-1.7.9L5.5 10.5l-3 3a.7.7 0 0 1-1-1l3-3-2.2-2.5a1 1 0 0 1 .9-1.7l2.2.3 3-3 .2-1.6a1 1 0 0 1 .3-.6Z" />
    </壳>
  )
}

/** 删除。一个垃圾桶 */
export function 删除图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M6.2 1.6h3.6c.6 0 1.1.5 1.1 1.1v.6h2.4a.8.8 0 0 1 0 1.6h-.4l-.6 8a1.8 1.8 0 0 1-1.8 1.7H5.5a1.8 1.8 0 0 1-1.8-1.7l-.6-8h-.4a.8.8 0 0 1 0-1.6h2.4v-.6c0-.6.5-1.1 1.1-1.1Zm.5 1.7h2.6v-.4H6.7v.4Z" />
    </壳>
  )
}

/**
 * 展开／收起。**一个三角，靠 CSS 旋转表达两态**——
 * 两个不同的字形会让展开这件事看起来像换了个东西。
 */
export function 三角图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M6 4.1a.6.6 0 0 1 1-.5l4 3.9a.6.6 0 0 1 0 .9l-4 3.9a.6.6 0 0 1-1-.5V4.1Z" />
    </壳>
  )
}

/**
 * 那个记号（▾）的形状。**下拉与返回是同一个雪佛龙，差一个角度**——
 * 抄成两份 `d` 的话，谁调了曲率两个就悄悄不一样了。
 */
const 雪佛龙 = "M3.6 6.1a.7.7 0 0 1 1.2-.5L8 8.8l3.2-3.2a.7.7 0 0 1 1 1l-3.7 3.7a.7.7 0 0 1-1 0L3.8 6.6a.7.7 0 0 1-.2-.5Z"

/**
 * 下拉（▾）。**pill 与下拉按钮尾巴上那个记号**。
 *
 * 它此前是字符 `▾`——那个字形在不同系统上大小差得很多，
 * 而它就贴在文字后面，一大一小格外显眼。
 */
export function 下拉图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d={雪佛龙} />
    </壳>
  )
}

/**
 * 返回（‹）。**就是上面那个雪佛龙绕画布中心转 90°**——
 * SVG 的 `rotate(90)` 在屏幕上是顺时针，朝下的记号于是朝左。
 *
 * 这么画而不是另描一条路径：描边粗细、圆角半径要一模一样，
 * 而「一模一样」靠眼睛对不出来，靠同一个常量才对得出来。
 */
export function 返回图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path transform="rotate(90 8 8)" d={雪佛龙} />
    </壳>
  )
}

/** 发送。一支朝上的箭头 */
export function 上箭头图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M7.4 2.6a.9.9 0 0 1 1.2 0l4.5 4.4a.9.9 0 0 1-1.2 1.3L8.9 5.6v7.5a.9.9 0 0 1-1.8 0V5.6L4.1 8.3a.9.9 0 1 1-1.2-1.3l4.5-4.4Z" />
    </壳>
  )
}

/** 回到底部。一支朝下的箭头 */
export function 下箭头图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M8.6 13.4a.9.9 0 0 1-1.2 0l-4.5-4.4a.9.9 0 0 1 1.2-1.3l2.8 2.7V2.9a.9.9 0 0 1 1.8 0v7.5l2.8-2.7a.9.9 0 1 1 1.2 1.3l-4.5 4.4Z" />
    </壳>
  )
}

/** 终端。一个提示符 */
export function 终端图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M2.6 2.2h10.8c.9 0 1.6.7 1.6 1.6v8.4c0 .9-.7 1.6-1.6 1.6H2.6c-.9 0-1.6-.7-1.6-1.6V3.8c0-.9.7-1.6 1.6-1.6Zm1.6 3.2a.8.8 0 0 0-.5 1.4L5 8l-1.3 1.2a.8.8 0 1 0 1.1 1.2l1.9-1.8a.8.8 0 0 0 0-1.2L4.8 5.6a.8.8 0 0 0-.6-.2Zm4.3 4.4a.8.8 0 0 0 0 1.6h3a.8.8 0 0 0 0-1.6h-3Z" />
    </壳>
  )
}

/** 设置。八齿与中心孔同心，四个方向留出相同的画布边距。 */
export function 设置图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d="M6.42 3.15L7.05 1.27L8.95 1.27L9.58 3.15L10.32 3.46L12.09 2.57L13.43 3.91L12.54 5.68L12.85 6.42L14.73 7.05L14.73 8.95L12.85 9.58L12.54 10.32L13.43 12.09L12.09 13.43L10.32 12.54L9.58 12.85L8.95 14.73L7.05 14.73L6.42 12.85L5.68 12.54L3.91 13.43L2.57 12.09L3.46 10.32L3.15 9.58L1.27 8.95L1.27 7.05L3.15 6.42L3.46 5.68L2.57 3.91L3.91 2.57L5.68 3.46Z M10.4 8a2.4 2.4 0 1 0-4.8 0 2.4 2.4 0 1 0 4.8 0Z" />
    </壳>
  )
}

/** 文件。一页纸，右上角折角 */
export function 文件图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M4 1.4h4.3l4.3 4.3v7.3c0 .9-.7 1.6-1.6 1.6H4c-.9 0-1.6-.7-1.6-1.6V3c0-.9.7-1.6 1.6-1.6Zm5 1.4v2.5c0 .3.2.5.5.5h2.5L9 2.8Z" />
    </壳>
  )
}

/** 导航。实心罗盘，负形指针与状态栏其他实心图标保持相同的视觉分量。 */
export function 导航图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d="M8 1.3a6.7 6.7 0 1 0 0 13.4A6.7 6.7 0 0 0 8 1.3Zm3.5 3.2L9.3 9.3l-4.8 2.2 2.2-4.8 4.8-2.2Z" />
    </壳>
  )
}

/** 概览。三根长短不一的柱子 */
export function 概览图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M2.6 8.4c0-.5.4-.9.9-.9s.9.4.9.9v4.2a.9.9 0 0 1-1.8 0V8.4ZM7.1 4.2c0-.5.4-.9.9-.9s.9.4.9.9v8.4a.9.9 0 0 1-1.8 0V4.2ZM11.6 6.6c0-.5.4-.9.9-.9s.9.4.9.9v6a.9.9 0 0 1-1.8 0v-6Z" />
    </壳>
  )
}

/**
 * 出错。一个实心圆里一个感叹号。
 *
 * **不用 `⊘` 那个字符**：它是彩色字形之外的另一种坑——字宽与基线跟着字体走，
 * 在一行文字里高低不齐；而且它吃不到 `currentColor` 的层次。
 */
export function 出错图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M8 1.4a6.6 6.6 0 1 1 0 13.2A6.6 6.6 0 0 1 8 1.4Zm0 3a.9.9 0 0 0-.9 1v3.2a.9.9 0 0 0 1.8 0V5.4a.9.9 0 0 0-.9-1Zm0 6a1.05 1.05 0 1 0 0 2.1 1.05 1.05 0 0 0 0-2.1Z" />
    </壳>
  )
}

/** 技能。一颗四角星——**「一手绝活」的意思**，不是一个工具 */
export function 技能图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M8 1.2c.3 0 .6.2.7.5l1.1 3 3 1.1a.75.75 0 0 1 0 1.4l-3 1.1-1.1 3a.75.75 0 0 1-1.4 0l-1.1-3-3-1.1a.75.75 0 0 1 0-1.4l3-1.1 1.1-3c.1-.3.4-.5.7-.5Z" />
      <path d="M12.9 10.6c.2 0 .4.1.5.3l.4 1 1 .4a.55.55 0 0 1 0 1l-1 .4-.4 1a.55.55 0 0 1-1 0l-.4-1-1-.4a.55.55 0 0 1 0-1l1-.4.4-1c.1-.2.3-.3.5-.3Z" />
    </壳>
  )
}

/** 插件。一块拼图 */
export function 插件图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M6.4 1.2a2.1 2.1 0 0 1 2.1 2.1v.4h2.1c.8 0 1.4.6 1.4 1.4v2.1h.4a2.1 2.1 0 1 1 0 4.2h-.4v2.1c0 .8-.6 1.4-1.4 1.4H8.9a.7.7 0 0 1-.7-.7v-1.1a1.1 1.1 0 1 0-2.2 0v1.1a.7.7 0 0 1-.7.7H3.2c-.8 0-1.4-.6-1.4-1.4V9.9a.7.7 0 0 1 .7-.7h1.1a1.1 1.1 0 1 0 0-2.2H2.5a.7.7 0 0 1-.7-.7V5.1c0-.8.6-1.4 1.4-1.4h2.1v-.4A2.1 2.1 0 0 1 6.4 1.2Z" />
    </壳>
  )
}

/** 勾。**「就是这一个」**——列表里当前那一条 */
export function 勾图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M13.3 4.2a.9.9 0 0 1 0 1.3l-6 6a.9.9 0 0 1-1.3 0L2.7 8.2a.9.9 0 1 1 1.3-1.3l2.6 2.7 5.4-5.4a.9.9 0 0 1 1.3 0Z" />
    </壳>
  )
}

/**
 * 关闭。一个 ×。
 *
 * **不拿 `删除图标` 凑**：那是个垃圾桶，语义是「毁掉它」，
 * 而关闭一个面板什么都不毁。两个动作共用一个图标，
 * 迟早有人在该犹豫的地方不犹豫。
 *
 * 也**不用字符 `×`**：字符跟不了 `currentColor`，
 * 在暗色档上会自己糊掉（设计契约里那条扫描盯着这个）。
 */
export function 关闭图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M12.5 4.8a.9.9 0 0 0-1.3-1.3L8 6.7 4.8 3.5a.9.9 0 0 0-1.3 1.3L6.7 8l-3.2 3.2a.9.9 0 1 0 1.3 1.3L8 9.3l3.2 3.2a.9.9 0 0 0 1.3-1.3L9.3 8l3.2-3.2Z" />
    </壳>
  )
}

/** 四角星：提示词增强那颗按钮（2026-08-21）。不用 ✨ 字符——emoji 跟不了 currentColor */
export function 收藏图标({ className }: 图标属性 = {}) {
  return <壳 {...(className ? { className } : {})}><path d="m8 1.1 2.1 4.3 4.8.7-3.5 3.4.8 4.8L8 12l-4.2 2.3.8-4.8L1.1 6.1l4.8-.7Z" /></壳>
}

export function 星图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M8 1.2c.3 0 .6.2.7.5l1.3 3.4 3.4 1.3a.75.75 0 0 1 0 1.4l-3.4 1.3-1.3 3.4a.75.75 0 0 1-1.4 0L6 9.1 2.6 7.8a.75.75 0 0 1 0-1.4L6 5.1l1.3-3.4c.1-.3.4-.5.7-.5Z" />
    </壳>
  )
}

/** 手机：侧栏「远程助理」那一项（2026-08-21） */
export function 手机图标({ className }: 图标属性 = {}) {
  // 实心的机身（2026-08-23 作者：设置里的图标都要实心）；底下那颗 home 键用 evenodd 掏出来
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d="M5 1.4h6c.9 0 1.6.7 1.6 1.6v10c0 .9-.7 1.6-1.6 1.6H5c-.9 0-1.6-.7-1.6-1.6V3c0-.9.7-1.6 1.6-1.6Zm3 9.2a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8Z" />
    </壳>
  )
}

/** 铃：设置里「桌面通知」那一行（2026-09-27）。实心（2026-08-23 作者：设置里的图标都要实心）；铃舌是底下一小块 */
export function 铃图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M8 1.4c.5 0 .9.4.9.9v.5a4.3 4.3 0 0 1 3.4 4.2v2.6l1.2 1.6c.3.4 0 1-.5 1H3c-.5 0-.8-.6-.5-1l1.2-1.6V7a4.3 4.3 0 0 1 3.4-4.2v-.5c0-.5.4-.9.9-.9Zm-1.7 11.4h3.4a1.7 1.7 0 0 1-3.4 0Z" />
    </壳>
  )
}

/** 时钟：悬停卡上「上次活动」那一行用（2026-08-21，作者要的） */
export function 时钟图标({ className }: 图标属性 = {}) {
  // **真实心**（2026-08-23 作者指出：原来是个环，看着是空心的）：填满的圆盘，两根针用 evenodd 掏出来
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d="M8 1.2a6.8 6.8 0 1 1 0 13.6A6.8 6.8 0 0 1 8 1.2Zm-.8 3.2a.8.8 0 0 1 1.6 0v3.1l2.1 1.3a.8.8 0 1 1-.8 1.4L7.6 8.7a.8.8 0 0 1-.4-.7V4.4Z" />
    </壳>
  )
}

/** 下载：一个向下的箭头落在一条横线上（传输卡用，2026-08-21） */
export function 下载图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M8 1.6a.8.8 0 0 1 .8.8v6.3l2.1-2.1a.8.8 0 1 1 1.1 1.1l-3.4 3.4a.8.8 0 0 1-1.2 0L4 7.7a.8.8 0 1 1 1.1-1.1l2.1 2.1V2.4a.8.8 0 0 1 .8-.8ZM3 12.6a.8.8 0 0 1 .8-.8h8.4a.8.8 0 0 1 0 1.6H3.8a.8.8 0 0 1-.8-.8Z" />
    </壳>
  )
}

/** 上传：同一个形状翻过来 */
export function 上传图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M8 11.8a.8.8 0 0 1-.8-.8V4.7L5.1 6.8A.8.8 0 1 1 4 5.7l3.4-3.4a.8.8 0 0 1 1.2 0L12 5.7a.8.8 0 1 1-1.1 1.1L8.8 4.7V11a.8.8 0 0 1-.8.8ZM3 13.4a.8.8 0 0 1 .8-.8h8.4a.8.8 0 0 1 0 1.6H3.8a.8.8 0 0 1-.8-.8Z" />
    </壳>
  )
}

/** 外观。半明半暗的一个圆——**主题这件事本身就是明暗** */
export function 外观图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M8 1.2a6.8 6.8 0 1 1 0 13.6A6.8 6.8 0 0 1 8 1.2Zm0 1.6v10.4a5.2 5.2 0 0 0 0-10.4Z" />
    </壳>
  )
}

/** 模型。一个立方体 */
export function 模型图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M7.3 1.4a1.4 1.4 0 0 1 1.4 0l4.6 2.7c.2.1.2.4 0 .5L8.3 7.5a.6.6 0 0 1-.6 0L2.7 4.6c-.2-.1-.2-.4 0-.5l4.6-2.7ZM2 6.1c0-.2.2-.3.4-.2l4.7 2.7c.2.1.3.3.3.5v5.3c0 .2-.2.4-.4.3L2.7 12A1.4 1.4 0 0 1 2 10.8V6.1Zm12 0v4.7c0 .5-.3 1-.7 1.2l-4.3 2.5c-.2.1-.4 0-.4-.3V9.1c0-.2.1-.4.3-.5l4.7-2.7c.2-.1.4 0 .4.2Z" />
    </壳>
  )
}

/**
 * 网页。一颗地球——一圈实心底 + 两道浅色的经纬。
 *
 * **实心是默认**（这一份图标集的规矩）：经纬用 `fill-rule` 挖出来，
 * 而不是另外描一层线，那样它在深浅两个主题下都跟着 `currentColor` 走。
 */
export function 网页图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 1.6c-.5 0-1.2.6-1.7 1.9-.2.5-.3 1-.4 1.7h4.2c-.1-.7-.2-1.2-.4-1.7C9.2 3.2 8.5 2.6 8 2.6ZM5.8 7.8c0-.6 0-1.1.1-1.6h4.2c.1.5.1 1 .1 1.6s0 1.1-.1 1.6H5.9c-.1-.5-.1-1-.1-1.6Zm-1.3 1.6c-.1-.5-.1-1-.1-1.6s0-1.1.1-1.6H2.7a5.4 5.4 0 0 0 0 3.2h1.8Zm.4 1.4H3.3a5.4 5.4 0 0 0 2.6 2.2c-.2-.3-.4-.7-.5-1.1-.2-.3-.3-.7-.5-1.1Zm1.4 0h3.4c-.1.6-.3 1.1-.5 1.5-.5 1.3-1.2 1.9-1.7 1.9s-1.2-.6-1.7-1.9c-.2-.4-.4-.9-.5-1.5Zm4.8 0h1.6a5.4 5.4 0 0 1-2.6 2.2c.2-.3.4-.7.5-1.1.2-.3.3-.7.5-1.1Zm.4-1.4h1.8a5.4 5.4 0 0 0 0-3.2h-1.8c.1.5.1 1 .1 1.6s0 1.1-.1 1.6Zm-.4-4.6h1.6a5.4 5.4 0 0 0-2.6-2.2c.2.3.4.7.5 1.1.2.3.3.7.5 1.1Zm-7.8 0h1.6c.2-.4.3-.8.5-1.1.1-.4.3-.8.5-1.1a5.4 5.4 0 0 0-2.6 2.2Z"
      />
    </壳>
  )
}

/** 服务器。远端连接那一区 */
export function 电脑图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d="M3 2h10a1 1 0 0 1 1 1v7H2V3a1 1 0 0 1 1-1Zm.5 1.5v5h9v-5h-9ZM1 11h14v1.5a.5.5 0 0 1-.5.5h-13a.5.5 0 0 1-.5-.5V11Z" />
    </壳>
  )
}

export function 服务器图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M2.8 2.2h10.4c1 0 1.8.8 1.8 1.8v1.6c0 1-.8 1.8-1.8 1.8H2.8C1.8 7.4 1 6.6 1 5.6V4c0-1 .8-1.8 1.8-1.8Zm.9 1.8a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8ZM2.8 8.6h10.4c1 0 1.8.8 1.8 1.8V12c0 1-.8 1.8-1.8 1.8H2.8C1.8 13.8 1 13 1 12v-1.6c0-1 .8-1.8 1.8-1.8Zm.9 1.8a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8Z" />
    </壳>
  )
}

/**
 * 侧栏。一块面板，左边那一列是实的。
 *
 * **一个图标管两态**（收起 / 展开），含义由它旁边的 `aria-label` 说——
 * 两个不同的字形会让「折叠」这件事看起来像换了个功能，
 * 这和远端那颗三角靠旋转表达两态是同一条。
 */
export function 侧栏图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path
        fillRule="evenodd"
        d="M3 2.6h10a1.8 1.8 0 0 1 1.8 1.8v7.2A1.8 1.8 0 0 1 13 13.4H3a1.8 1.8 0 0 1-1.8-1.8V4.4A1.8 1.8 0 0 1 3 2.6Zm3.6 1.4v8H13a.8.8 0 0 0 .8-.8V4.8a.8.8 0 0 0-.8-.8H6.6Z"
      />
    </壳>
  )
}

/** 搜索。一个放大镜——柄朝右下，与它旁边那些实心图标同一副重量 */
export function 搜索图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M7.1 1.4a5.7 5.7 0 0 1 4.5 9.2l3 3a.95.95 0 0 1-1.34 1.34l-3-3A5.7 5.7 0 1 1 7.1 1.4Zm0 1.9a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z" />
    </壳>
  )
}

/** 停止。一个圆角实心方块——**与「播放/发送」那个三角是一对反义词** */
/**
 * 刷新。一道顺时针的弧加一个箭头——**文件树那颗「刷新当前文件夹和文件内容」用的**
 * （2026-08-19，作者按他常用的 SFTP 客户端的样子要的）。
 * 实心画法：弧是一段粗环（外圆减内圆），箭头是一个三角形。
 */
export function 刷新图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M8 2.2a5.8 5.8 0 0 1 4.6 2.3V2.8a.8.8 0 0 1 1.6 0v4a.8.8 0 0 1-.8.8h-4a.8.8 0 0 1 0-1.6h2.2A4.2 4.2 0 1 0 12.2 8a.8.8 0 0 1 1.6 0A5.8 5.8 0 1 1 8 2.2Z" />
    </壳>
  )
}

/**
 * 文件树里按类型分的那几个（2026-08-20，作者要的：「文件夹、文本、md 文件
 * 各自都有各自的图标，方便辨识」）。
 *
 * 全是同一张「带折角的纸」（`文件图标` 那个轮廓）**上面挖出不同的记号**——
 * 同一族，一眼认得出都是文件，再看记号分类别。记号用 `fill: var(--dawn-bg)`
 * 之类会在不同背景下失真，所以**全部走镂空**（`fill-rule="evenodd"`），
 * 记号处露出底色。
 */
const 纸 = "M4 1.4h4.3l4.3 4.3v7.3c0 .9-.7 1.6-1.6 1.6H4c-.9 0-1.6-.7-1.6-1.6V3c0-.9.7-1.6 1.6-1.6Zm5 1.4v2.5c0 .3.2.5.5.5h2.5L9 2.8Z"

/** 文本：三行字 */
export function 文本文件图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d={`${纸} M4.6 8.2h6.8v1.1H4.6V8.2Zm0 2.2h6.8v1.1H4.6v-1.1Zm0 2.2h4.5v1.1H4.6v-1.1Z`} />
    </壳>
  )
}

/** Markdown：一个「M」加一支向下的箭头（那个生态的惯用记号） */
export function Markdown图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d={`${纸} M4.4 12.6V8h1.2l1.3 1.7L8.2 8h1.2v4.6H8.2V9.9l-1.3 1.6-1.3-1.6v2.7H4.4Zm6.2-2V8h1.1v2.6h.9l-1.45 1.9-1.45-1.9h.9Z`} />
    </壳>
  )
}

/** 表格：四个格子 */
export function 表格文件图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d={`${纸} M4.6 8h6.8v5H4.6V8Zm1 1v1.1h2.4V9H5.6Zm3.4 0v1.1h2.4V9H9Zm-3.4 2.1V12h2.4v-.9H5.6Zm3.4 0V12h2.4v-.9H9Z`} />
    </壳>
  )
}

/** 图片：一座山一个太阳 */
export function 图片文件图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d={`${纸} M4.6 8h6.8v5H4.6V8Zm1 4h4.8L8.6 9.6 7.2 11.4l-.8-.9L5.6 12Zm4.2-3.3a.7.7 0 1 1 0 1.4.7.7 0 0 1 0-1.4Z`} />
    </壳>
  )
}

/** 代码：一对尖括号 */
export function 代码文件图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d={`${纸} M6.4 8.3 4.3 10.5l2.1 2.2.8-.8-1.4-1.4 1.4-1.4-.8-.8Zm3.2 0-.8.8 1.4 1.4-1.4 1.4.8.8 2.1-2.2-2.1-2.2Z`} />
    </壳>
  )
}

/** 脚本：一个提示符「>_」 */
export function 脚本文件图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d={`${纸} M4.6 8.4l.8-.8 2.3 2.3-2.3 2.3-.8-.8 1.5-1.5-1.5-1.5Zm3.6 3.4h3.2v1.1H8.2v-1.1Z`} />
    </壳>
  )
}

/** 笔记本：一段代码格加一段输出格 */
export function 笔记本文件图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d={`${纸} M4.6 8h6.8v2H4.6V8Zm0 3h6.8v2H4.6v-2Zm1-2.3v.6h1v-.6h-1Zm0 3v.6h1v-.6h-1Z`} />
    </壳>
  )
}

/** 压缩包：一条拉链 */
export function 压缩包文件图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d={`${纸} M6.4 2.6h1.2v1.2H6.4V2.6Zm1.2 1.2h1.2V5H7.6V3.8ZM6.4 5h1.2v1.2H6.4V5Zm1.2 1.2h1.2v1.2H7.6V6.2ZM6.4 7.4h1.2v1.2H6.4V7.4Zm0 2h2.4v3H6.4v-3Z`} />
    </壳>
  )
}

/** PDF：一个「P」 */
export function PDF文件图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path fillRule="evenodd" d={`${纸} M5.6 13V8h2.3c1.2 0 1.9.7 1.9 1.7s-.7 1.7-1.9 1.7H6.8V13H5.6Zm1.2-2.6h1c.5 0 .8-.3.8-.7s-.3-.7-.8-.7h-1v1.4Z`} />
    </壳>
  )
}

export function 停止图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <rect x="4" y="4" width="8" height="8" rx="1.6" />
    </壳>
  )
}

/**
 * 内核语言的小徽标（②，2026-08-14 作者要的）。
 *
 * 作者：*「如果是 R 语言的话，那么界面就标记一个 R 的 logo，
 * 如果是 python 的话，那就 python 的 logo。」*
 *
 * **用的是字母 + 各自生态眼熟的配色，不是官方 logo。** 两个理由：
 * 官方标识是商标图形（Python 那两条蛇在 16px 下也糊成一团），
 * 而**字母在这个尺寸上反而更快认**——这一格只有一行高。
 * 颜色照搬各自社区常用的那两支，一眼就分得开。
 */
export function R图标({ className }: 图标属性 = {}) {
  return (
    <svg className={className} viewBox="0 0 16 16" aria-hidden="true">
      <rect width="16" height="16" rx="3" fill="var(--dawn-lang-r)" />
      <text
        x="8"
        y="12"
        textAnchor="middle"
        fontSize="11"
        fontWeight="700"
        fill="var(--dawn-lang-r-text)"
        fontFamily="var(--dawn-font-sans)"
      >
        R
      </text>
    </svg>
  )
}

export function Python图标({ className }: 图标属性 = {}) {
  return (
    <svg className={className} viewBox="0 0 16 16" aria-hidden="true">
      {/* 上蓝下黄——Python 那两支颜色，比画蛇更认得出来 */}
      <rect width="16" height="16" rx="3" fill="var(--dawn-lang-py)" />
      <path d="M0 8h16v5a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3z" fill="var(--dawn-lang-py-accent)" />
      <text
        x="8"
        y="11.5"
        textAnchor="middle"
        fontSize="9"
        fontWeight="700"
        fill="var(--dawn-lang-py-text)"
        fontFamily="var(--dawn-font-sans)"
      >
        Py
      </text>
    </svg>
  )
}

/**
 * 三个收纳标题用的**描边**图标（2026-08-15 作者要的）。
 *
 * 作者：*「图标不应该和收纳的一样，比如收纳的是实心的图标，
 * 那么收纳就应该是白心图标。」*——上面那组固定入口是实心的，
 * 收纳标题用描边，**两组一眼分得开**：一组是可点的去处，一组是分类的名字。
 *
 * 共用一个描边壳：`fill: none` + `stroke: currentColor`，粗细 1.5——再细就是设计契约里说的「在淡色档上散掉」的那个东西。
 */
function 描边壳({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <svg
      className={className ? `icon ${className}` : "icon"}
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

export function 运行图标() {
  return (
    <描边壳>
      <path d="M4 2.5a.5.5 0 0 1 .76-.43l9 5.5a.5.5 0 0 1 0 .86l-9 5.5a.5.5 0 0 1-.76-.43Z" />
    </描边壳>
  )
}

export function 差异图标() {
  return (
    <描边壳>
      <rect x="2" y="1.5" width="12" height="13" rx="2" />
      <path d="M5.5 6h5M8 3.5v5M5.5 11.5h5" />
    </描边壳>
  )
}

export function 分支图标() {
  return <描边壳>
    <path d="M2 8h2.5c4.3 0 4.3-5 8-5H14m-3-2 3 2-2.5 2.8M6 7.8C9 8.5 9 13 12.5 13H14m-2.5-2.7L14 13l-3 2" />
  </描边壳>
}

export function 调整方向图标() {
  return <描边壳><path d="M3 13V9a4 4 0 0 1 4-4h6m-3.5-3.3L13 5 9.5 8.3" /></描边壳>
}

export function 取回图标() {
  return <描边壳><path d="M6 2 2.5 5.5 6 9m-3.5-3.5H10a3.8 3.8 0 1 1 0 7.6H6" /></描边壳>
}

/** 项目：描边的文件夹 */
export function 文件夹描边图标({ className }: 图标属性 = {}) {
  return (
    <描边壳 {...(className ? { className } : {})}>
      <path d="M2.4 5c0-.7.5-1.2 1.2-1.2h2.3c.3 0 .6.1.8.4l.9 1h4.8c.7 0 1.2.5 1.2 1.2v5c0 .7-.5 1.2-1.2 1.2H3.6c-.7 0-1.2-.5-1.2-1.2V5Z" />
    </描边壳>
  )
}

/** 会话：描边的对话气泡——**与实心那颗同一个轮廓**（2026-08-23 作者：「折叠和展开图标不一样，应该是一个图标的实心和空心版本」） */
export function 对话描边图标({ className }: 图标属性 = {}) {
  return (
    <描边壳 {...(className ? { className } : {})}>
      <path d="M8 2.9c3 0 5.3 1.8 5.3 4.3S11 11.5 8 11.5c-.5 0-1-.1-1.5-.2L3.6 12.6l.8-2.1C3.3 9.6 2.7 8.5 2.7 7.2 2.7 4.7 5 2.9 8 2.9Z" />
    </描边壳>
  )
}

/** 科研起点，使用和团队角色相同的线宽。 */
export function 数据集图标() {
  return <描边壳>
    <ellipse cx="8" cy="3.7" rx="5.8" ry="2.3"/>
    <path d="M2.2 3.7v8.5c0 1.3 2.6 2.3 5.8 2.3s5.8-1 5.8-2.3V3.7M2.2 8c0 1.3 2.6 2.3 5.8 2.3s5.8-1 5.8-2.3"/>
  </描边壳>
}

export function 分析趋势图标() {
  return <描边壳>
    <path d="M1.9 1.9v11.2a1 1 0 0 0 1 1h11.2M4.6 9.6l3.1-3.4 2.6 1.9 4-5.1M10.7 3h3.6v3.6"/>
  </描边壳>
}

export function 研究文稿图标() {
  return <描边壳>
    <path d="M9.1 1.5h-5a1.5 1.5 0 0 0-1.5 1.5v10a1.5 1.5 0 0 0 1.5 1.5h7.8a1.5 1.5 0 0 0 1.5-1.5V5.8L9.1 1.5Zm0 0v3.3a1 1 0 0 0 1 1h3.3M5.5 8.5h5M5.5 11.2h3.2"/>
  </描边壳>
}

export function 调度图标() {
  return <描边壳>
    <rect x="6" y="1.5" width="4" height="4" rx="1.1" />
    <rect x="1.5" y="10.5" width="4" height="4" rx="1.1" />
    <rect x="10.5" y="10.5" width="4" height="4" rx="1.1" />
    <path d="M8 5.5V8m-4.5 2.5V9a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v1.5" />
  </描边壳>
}

export function 规划图标() {
  return <描边壳>
    <path d="M5 2.8H3.7a1.4 1.4 0 0 0-1.4 1.4v8.7a1.4 1.4 0 0 0 1.4 1.4h8.6a1.4 1.4 0 0 0 1.4-1.4V4.2a1.4 1.4 0 0 0-1.4-1.4H11M5.5 7.6h5m-5 3h3.2" />
    <rect x="5.4" y="1.4" width="5.2" height="3" rx="1" />
  </描边壳>
}

export function 审阅图标() {
  return <描边壳>
    <path d="M8 1.3c1.6 1.1 3.6 1.9 5.7 2.3v3.5c0 3.5-2.2 6-5.7 7.6-3.5-1.6-5.7-4.1-5.7-7.6V3.6C4.4 3.2 6.4 2.4 8 1.3Z" />
    <path d="m5.6 7.8 1.6 1.6 3.3-3.3" />
  </描边壳>
}

export function 链接图标() {
  return <描边壳>
    <path d="m6.2 9.8 3.6-3.6M5.4 6.7 3 9.1a2.8 2.8 0 0 0 4 4l2.4-2.4m1.2-1.4L13 6.9a2.8 2.8 0 0 0-4-4L6.6 5.3" />
  </描边壳>
}

export function 终端描边图标() {
  return (
    <描边壳>
      <rect x="1.4" y="2.5" width="13.2" height="11" rx="2" />
      <path d="m4.3 6 2.2 2-2.2 2m4.4 0h2.8" />
    </描边壳>
  )
}

/** 服务器：描边的机箱（两层） */
export function 服务器描边图标({ className }: 图标属性 = {}) {
  return (
    <描边壳 {...(className ? { className } : {})}>
      <rect x="2.4" y="3.2" width="11.2" height="4" rx="1.1" />
      <rect x="2.4" y="8.8" width="11.2" height="4" rx="1.1" />
      <path d="M4.6 5.2h.01M4.6 10.8h.01" />
    </描边壳>
  )
}

/** 归档箱：侧栏「已归档」那一行（2026-08-22）。一个带盖的盒子 */
export function 归档图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M2 2.5h12c.6 0 1 .4 1 1v2c0 .5-.3.8-.7.9v6.6c0 .9-.7 1.6-1.6 1.6H3.3c-.9 0-1.6-.7-1.6-1.6V6.4c-.4-.1-.7-.4-.7-.9v-2c0-.6.4-1 1-1Zm.6 1.6v1.3h10.8V4.1H2.6Zm.7 2.9V13h9.4V7H3.3Zm3.2 1.7h3c.4 0 .7.3.7.7s-.3.7-.7.7h-3a.7.7 0 0 1 0-1.4Z" />
    </壳>
  )
}

/** 手掌——「停一下、问一句」。权限菜单里「问一句」那一档用（2026-08-23，作者给的图上就是这只手） */
export function 手掌图标({ className }: 图标属性 = {}) {
  return (
    <壳 {...(className ? { className } : {})}>
      <path d="M6.1 1.2c.6 0 1 .4 1 1v5.1h.5V1.9c0-.6.5-1 1-1 .6 0 1 .4 1 1v5.4h.5V3.1c0-.6.4-1 1-1s1 .4 1 1v6.6c0 .6-.1 1.3-.5 2l-1 1.9c-.4.7-1.1 1.2-1.9 1.2H7.4c-.8 0-1.5-.4-2-1L2.5 10c-.3-.4-.3-1 .1-1.4.4-.4 1.1-.4 1.5 0l1 1V3.2c0-.6.4-1 1-1Z" />
    </壳>
  )
}

/* ── 侧栏顶上那几个固定入口用的描边版（2026-08-23 作者：「上面固定的四个内容，图标都要用非实心版本」）。
   与收纳标题那三颗同一个描边壳；「最近」收起时用实心时钟、展开时用这颗。 ── */

/** 加号：两笔 */
export function 加号描边图标({ className }: 图标属性 = {}) {
  return (
    <描边壳 {...(className ? { className } : {})}>
      <path d="M8 3.2v9.6M3.2 8h9.6" />
    </描边壳>
  )
}

/** 方框与笔：在当前项目或服务器里新开会话，与添加服务器的加号区分。 */
export function 新建会话图标({ className }: 图标属性 = {}) {
  return <描边壳 {...(className ? { className } : {})}>
    <path d="M7 2.5H4a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 4 13.5h8a1.5 1.5 0 0 0 1.5-1.5V9" />
    <path d="m11.5 2 2.5 2.5-6.5 6.5-3 .5.5-3L11.5 2Z" />
  </描边壳>
}

/** 时钟：一圈 + 两根针 */
export function 时钟描边图标({ className }: 图标属性 = {}) {
  return (
    <描边壳 {...(className ? { className } : {})}>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M8 4.8v3.4l2.2 1.3" />
    </描边壳>
  )
}

/** 定时：双铃闹钟，与最近使用的时钟区分。 */
export function 闹钟描边图标({ className }: 图标属性 = {}) {
  return (
    <描边壳 {...(className ? { className } : {})}>
      <circle cx="8" cy="8.7" r="4.8" />
      <path d="M8 6v2.7l1.8 1.1M2 4l2-2M12 2l2 2M4.8 12.4l-1 1.6M11.2 12.4l1 1.6" />
    </描边壳>
  )
}

/** 归档箱：盖子 + 箱体 + 把手 */
export function 归档描边图标({ className }: 图标属性 = {}) {
  return (
    <描边壳 {...(className ? { className } : {})}>
      <rect x="1.8" y="2.6" width="12.4" height="3" rx=".8" />
      <path d="M3 5.6v6.8c0 .6.5 1.1 1.1 1.1h7.8c.6 0 1.1-.5 1.1-1.1V5.6M6.6 8.6h2.8" />
    </描边壳>
  )
}


export function 放大预览图标({ className }: 图标属性 = {}) {
  return <描边壳 {...(className ? { className } : {})}><path d="M10 2h4v4M14 2 9 7M6 14H2v-4M2 14l5-5" /></描边壳>
}
export function 外部打开图标({ className }: 图标属性 = {}) {
  return <描边壳 {...(className ? { className } : {})}><path d="M9 2h5v5M14 2 7 9M6 3H3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-3" /></描边壳>
}


/** 快捷键速查：与顶栏放大镜同规格的键盘轮廓。 */
export function 键盘图标({ className }: 图标属性 = {}) {
  return <描边壳 {...(className ? { className } : {})}>
    <rect x="1.5" y="3.5" width="13" height="9" rx="1.6" />
    <path d="M4 6h.6M7 6h.6M10 6h.6M4 8h.6M7 8h.6M10 8h.6M5 10.3h6" />
  </描边壳>
}

export function 面板宽度图标({ expand }: { expand: boolean }) {
  return <描边壳>
    <path d={expand
      ? "M1.5 8h13M5 4.5 1.5 8 5 11.5M11 4.5 14.5 8 11 11.5"
      : "M1 8h5.5M3.5 5l3 3-3 3M15 8H9.5M12.5 5l-3 3 3 3"} />
  </描边壳>
}

export function 设置项目文件夹图标() {
  return <描边壳>
    <path d="M2 4a1 1 0 0 1 1-1h3l1.5 1.6H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z" />
    <path d="m5.8 8.8 1.5 1.5 3-3.1" />
  </描边壳>
}

export function 云上传图标() {
  return <描边壳>
    <path d="M4.15 13.25a3.15 3.15 0 0 1-.55-6.25 4.4 4.4 0 0 1 8.69-.94 3.65 3.65 0 0 1-.94 7.19Z" />
    <path d="M8 10.75V6.1m-2.2 2.2L8 6.1l2.2 2.2" />
  </描边壳>
}

export function 分析目录图标() {
  return <描边壳>
    <rect x="1.5" y="1.5" width="5" height="4" rx="1" />
    <path d="M4 5.5V13h5M4 8h5" />
    <rect x="9" y="6" width="5.5" height="3.5" rx=".8" />
    <rect x="9" y="11" width="5.5" height="3.5" rx=".8" />
  </描边壳>
}

export function 分析报告图标() {
  return <描边壳>
    <path d="M9.5 1.5H4A1.5 1.5 0 0 0 2.5 3v10A1.5 1.5 0 0 0 4 14.5h8a1.5 1.5 0 0 0 1.5-1.5V5.5Z" />
    <path d="M9.5 1.5v4h4M5.5 11.5V10M8 11.5v-4M10.5 11.5V9" />
  </描边壳>
}

/** 加入工作区：可选已有文件夹，也可在系统选择器中新建。 */
export function 新增文件夹图标({ className }: 图标属性 = {}) {
  return <描边壳 {...(className ? { className } : {})}>
    <path d="M8 4.5H6.8L5.5 3H3a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8" />
    <path d="M12 2v5M9.5 4.5h5" />
  </描边壳>
}

export function LiteratureIcon({ className }: 图标属性 = {}) {
  return <描边壳 {...(className ? { className } : {})}>
    <path d="M8 4C6 2.7 3.8 2.5 1.5 3v9.5C3.8 12 6 12.2 8 13.5c2-1.3 4.2-1.5 6.5-1V3C12.2 2.5 10 2.7 8 4Zm0 0v9.5" />
  </描边壳>
}

export function LiteratureFilledIcon({ className }: 图标属性 = {}) {
  return <壳 {...(className ? { className } : {})}>
    <path d="M7.35 3.6C5.6 2.6 3.4 2.3 1 2.9v10c2.4-.6 4.6-.3 6.35.7Zm1.3 0C10.4 2.6 12.6 2.3 15 2.9v10c-2.4-.6-4.6-.3-6.35.7Z" />
  </壳>
}

export function 概览描边图标({ className }: 图标属性 = {}) {
  return <描边壳 {...(className ? { className } : {})}>
    <rect x="1.8" y="8" width="2.4" height="5" rx=".5" />
    <rect x="6.8" y="2.8" width="2.4" height="10.2" rx=".5" />
    <rect x="11.8" y="5.5" width="2.4" height="7.5" rx=".5" />
  </描边壳>
}

function 分类方格() {
  return <>
    <rect x="2" y="2" width="4.5" height="4.5" rx="1" />
    <rect x="9.5" y="2" width="4.5" height="4.5" rx="1" />
    <rect x="2" y="9.5" width="4.5" height="4.5" rx="1" />
    <rect x="9.5" y="9.5" width="4.5" height="4.5" rx="1" />
  </>
}

export function 分类图标(props: 图标属性 = {}) {
  return <壳 {...props}><分类方格 /></壳>
}

export function 分类描边图标(props: 图标属性 = {}) {
  return <描边壳 {...props}><分类方格 /></描边壳>
}
