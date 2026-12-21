import { useEffect, type ReactNode } from "react"
import { useReportAction, type ReportOptions } from "./conversation-code.js"
import { FileToolMenu } from "./file-tool-menu.js"
import { Button } from "./primitives.js"
import { 更多图标, 分析报告图标, 分析目录图标, 设置项目文件夹图标, 外部打开图标 } from "./icons.js"
import { t } from "./i18n/index.js"

export function FileMoreMenu({
  report,
  choose,
  initialize,
  reveal,
  note,
  overflow,
  slots,
}: {
  slots: number
  overflow?: ((close: () => void) => ReactNode) | undefined
  report: (ReportOptions & { scope: string | undefined }) | undefined
  choose: (() => void) | undefined
  initialize: (() => void) | undefined
  reveal: (() => void) | undefined
  note: (text: string) => void
}) {
  const { pending, error, reason, description, run } = useReportAction(report ?? { disabled: true })
  useEffect(() => {
    if (error) note(error)
  }, [error, note])
  type Action = {
    label: string
    icon: ReactNode
    dialog?: boolean
    reason?: string | undefined
    description?: string
    busy?: boolean
    run: () => void
  }
  const actions: Action[] = []
  if (choose) actions.push({ label: t("设置项目文件夹"), icon: <设置项目文件夹图标 />, dialog: true, run: choose })
  if (report || initialize) actions.push({
    label: t("初始化分析目录"),
    icon: <分析目录图标 />,
    dialog: true,
    reason: initialize ? undefined : t("请先设置项目文件夹"),
    run: () => initialize?.(),
  })
  if (report) actions.push({
    label: t("生成报告"),
    icon: pending ? <span className="enhance-spin" aria-hidden="true" /> : <分析报告图标 />,
    busy: pending, reason, description, run,
  })
  if (reveal) actions.push({
    label: /mac/i.test(navigator.platform) ? t("在访达中显示") : t("在文件资源管理器中显示"),
    icon: <外部打开图标 />,
    run: reveal,
  })

  // When everything fits the last slot belongs to an action, not the trigger.
  const visible = actions.length <= slots ? actions.length : Math.max(0, slots - 1)
  const hidden = actions.slice(visible)
  const render = (action: Action, close?: () => void) => (
    <Button
      key={action.label}
      role={close ? "menuitem" : undefined}
      variant="ghost"
      size={close ? "menu-row" : "icon"}
      aria-label={action.label}
      aria-description={action.description ?? action.reason}
      data-tooltip={close ? undefined : action.reason ? action.label + " · " + action.reason : action.label}
      aria-busy={action.busy}
      aria-haspopup={action.dialog ? "dialog" : undefined}
      aria-disabled={!!action.reason}
      onClick={() => {
        if (action.reason) return
        close?.()
        action.run()
      }}
    >
      {action.icon}
      {close && <span>{action.label}{action.reason && <small>{action.reason}</small>}</span>}
    </Button>
  )
  const label = t("更多文件操作")
  return (
    <>
      {actions.slice(0, visible).map(action => render(action))}
      {(overflow || hidden.length > 0) && (
        <FileToolMenu
          label={label}
          menuLabel={label}
          icon={hidden.some(action => action.busy) ? <span className="enhance-spin" aria-hidden="true" /> : <更多图标 />}
        >
          {close => (
            <>
              {overflow?.(close)}
              {overflow && hidden.length > 0 && <div role="separator" />}
              {hidden.map(action => render(action, close))}
            </>
          )}
        </FileToolMenu>
      )}
    </>
  )
}
