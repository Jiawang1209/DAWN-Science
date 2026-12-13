import { useContext, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { CodeEditingContext } from "./code-editing-context.js"
import { AnalysisMemory } from "./analysis-memory.js"
import { Button } from "./primitives.js"
import { t } from "./i18n/index.js"

export function ProjectNotes({ closeMenu }: { closeMenu: () => void }) {
  const links = useContext(CodeEditingContext)?.results
  const [open, setOpen] = useState<string>()
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState("")
  const key = links?.projectKey
  useLayoutEffect(() => {
    const el = dialog.current
    if (!el || !open) return
    el.showModal()
    return () => el.close()
  }, [open, key])
  if (!key || !links?.insertNote) return null
  return (
    <>
      <Button
        variant="ghost"
        size="inline"
        role="menuitem"
        tabIndex={-1}
        onClick={() => {
          closeMenu()
          setError("")
          setOpen(key)
        }}
      >
        {t("项目研究笔记")}
      </Button>
      {open === key &&
        createPortal(
          <dialog
            ref={dialog}
            className="project-notes"
            aria-label={t("项目研究笔记")}
            onKeyDown={(event) => event.stopPropagation()}
            onCancel={() => setOpen(undefined)}
          >
            <div className="studio-row">
              <strong>{t("项目研究笔记")}</strong>
              <Button
                size="sm"
                variant="ghost"
                aria-label={t("关闭项目笔记")}
                onClick={() => setOpen(undefined)}
              >
                ×
              </Button>
            </div>
            <p className="hint">{t("仅存本机。同一工作区的对话共用，手动带入后才会随消息发送。")}</p>
            <AnalysisMemory
              key={key}
              session={key}
              project
              cells={links.cells ?? []}
              labels={new Map(links.store.$runs.get().map((r) => [r.cellId ?? "", r.label]))}
              ask={(text) => {
                if (links.insertNote?.(text)) setOpen(undefined)
                else setError(t("请先处理输入框中的脚本或结果请求"))
              }}
            />
            {error && <p role="alert">{error}</p>}
          </dialog>,
          document.body,
        )}
    </>
  )
}
