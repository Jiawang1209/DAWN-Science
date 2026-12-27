import { useLayoutEffect, useState, type RefObject } from "react"
import { msgid, t } from "./i18n/index.js"
import type { 坞房客 } from "./state/right-dock.js"

export type DockPanel = Exclude<坞房客, "code">

/** 标签、分类菜单共用展示顺序。与偏好存储使用的面板 ID 分开。 */
export const dockGroups: readonly { id: string; label: string; panels: readonly DockPanel[] }[] = [
  { id: "research", label: msgid("研究工作"), panels: ["files", "notebook", "route", "artifacts", "literature"] },
  { id: "collaboration", label: msgid("对话与协作"), panels: ["chat", "team", "subagent", "bot"] },
  { id: "reference", label: msgid("项目与参考"), panels: ["overview", "review", "web"] },
]
export const dockTabOrder = dockGroups.flatMap(group => group.panels)

// 保留原有面板短名与无障碍入口。分类菜单和悬停提示给出完整用途。
export const dockPanels: Record<DockPanel, { name: string; full?: string; detail: string }> = {
  files: { name: msgid("文件"), detail: msgid("浏览工作目录") },
  notebook: { name: msgid("笔记本"), detail: msgid("运行 R 与 Python") },
  route: { name: msgid("路线"), full: msgid("分析路线"), detail: msgid("查看步骤与依赖") },
  artifacts: { name: msgid("分析结果"), detail: msgid("图表、脚本与文档") },
  literature: { name: msgid("文献"), full: msgid("文献精读"), detail: msgid("阅读、标注并引用到会话") },
  chat: { name: msgid("对话"), detail: msgid("打开侧边会话") },
  team: { name: msgid("团队"), full: msgid("团队协作"), detail: msgid("多智能体编排与复审") },
  subagent: { name: msgid("子 agent"), full: msgid("子任务"), detail: msgid("跟踪已委派的任务") },
  bot: { name: "Bot", full: msgid("助手库"), detail: msgid("配置与使用助手") },
  overview: { name: msgid("概览"), full: msgid("项目概览"), detail: msgid("浏览项目与会话") },
  review: { name: msgid("审阅"), full: msgid("文件变更"), detail: msgid("核对文件差异") },
  web: { name: msgid("网页"), detail: msgid("查看网页资料") },
}

export function 房客名(who: 坞房客): string {
  if (who === "code") return t("代码编辑")
  return who === "bot" ? "Bot" : t(dockPanels[who].name)
}

export function dockLabel(who: DockPanel): string {
  return t(dockPanels[who].full ?? dockPanels[who].name)
}

// 窄坞先保证每组有一个入口。选择收起的项时，只替换同组最低优先级的图标。
const priority: readonly DockPanel[] = [
  "files", "team", "overview", "notebook", "artifacts", "chat",
  "route", "review", "bot", "subagent", "web", "literature",
]

export function fitDockTabs(capacity: number, current: DockPanel): DockPanel[] {
  const picked = priority.slice(0, Math.max(1, capacity))
  if (!picked.includes(current)) {
    const group = dockGroups.find(g => g.panels.includes(current))!
    const replace = picked.findLastIndex(who => group.panels.includes(who))
    picked[replace === -1 ? picked.length - 1 : replace] = current
  }
  return dockTabOrder.filter(who => picked.includes(who))
}

/** 由实际网格列宽决定容量，四宫格和关闭按钮已在标签条外占位。 */
export function useDockTabs(current: DockPanel, head: RefObject<HTMLElement | null>) {
  const [capacity, setCapacity] = useState(dockTabOrder.length)
  useLayoutEffect(() => {
    const header = head.current
    if (!header) return
    const row = header.querySelector<HTMLElement>(".dock-tabs-row")!
    const tool = header.querySelector<HTMLButtonElement>(".dock-more > button")!
    const divider = header.querySelector<HTMLElement>(":scope > .dock-tool-divider")!
    const measure = () => {
      const width = row.getBoundingClientRect().width
      const icon = tool.getBoundingClientRect().width
      if (!width || !icon) return
      const style = getComputedStyle(row)
      const gap = parseFloat(style.columnGap) || 0
      const separators = (dockGroups.length - 1) * (divider.getBoundingClientRect().width + gap)
      // 只在能显示整组时收一点按钮留白，窄坞仍按原尺寸和优先级折叠。
      const minimum = parseFloat(style.getPropertyValue("--dock-tab-min")) || icon
      const available = width + gap - separators
      const count = available >= dockTabOrder.length * (minimum + gap)
        ? dockTabOrder.length
        : Math.floor(available / (icon + gap))
      const focused = document.activeElement as HTMLElement | null
      const tab = focused?.dataset.dockTab as DockPanel | undefined
      if (tab && row.contains(focused) && !fitDockTabs(count, current).includes(tab)) {
        row.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus({ preventScroll: true })
      }
      setCapacity(count)
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const element of [row, tool, divider]) observer.observe(element)
    return () => observer.disconnect()
  }, [current, head])
  return fitDockTabs(capacity, current)
}
