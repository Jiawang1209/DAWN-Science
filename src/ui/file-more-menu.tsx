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
}: {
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
  const label = t("更多文件操作")
  return (
    <FileToolMenu
      label={label}
      menuLabel={label}
      icon={pending ? <span className="enhance-spin" aria-hidden="true" /> : <更多图标 />}
    >
      {(close) => (
        <>
          {overflow && (
            <>
              {overflow(close)}
              {(choose || initialize || report) && <div role="separator" />}
            </>
          )}
          {choose && (
            <Button
              role="menuitem"
              variant="ghost"
              size="menu-row"
              aria-haspopup="dialog"
              onClick={() => {
                close()
                choose()
              }}
            >
              <设置项目文件夹图标 />
              {t("设置项目文件夹")}
            </Button>
          )}
          {(report || initialize) && (
            <Button
              role="menuitem"
              variant="ghost"
              size="menu-row"
              aria-haspopup="dialog"
              aria-label={t("初始化分析目录")}
              aria-disabled={!initialize}
              onClick={() => {
                if (initialize) {
                  close()
                  initialize()
                }
              }}
            >
              <分析目录图标 />
              <span>
                {t("初始化分析目录")}
                {!initialize && <small>{t("请先设置项目文件夹")}</small>}
              </span>
            </Button>
          )}
          {report && (
            <Button
              role="menuitem"
              variant="ghost"
              size="menu-row"
              aria-label={t("生成报告")}
              aria-busy={pending}
              aria-disabled={!!reason}
              aria-description={description}
              onClick={() => {
                if (!reason) {
                  close()
                  void run()
                }
              }}
            >
              <分析报告图标 />
              <span>
                {t("生成报告")}
                {reason && <small>{reason}</small>}
              </span>
            </Button>
          )}
          {reveal && (
            <>
              {(choose || initialize || report) && <div role="separator" />}
              <Button
                role="menuitem"
                variant="ghost"
                size="menu-row"
                onClick={() => {
                  close()
                  reveal()
                }}
              >
                <外部打开图标 />
                {/mac/i.test(navigator.platform) ? t("在访达中显示") : t("在文件资源管理器中显示")}
              </Button>
            </>
          )}
        </>
      )}
    </FileToolMenu>
  )
}
