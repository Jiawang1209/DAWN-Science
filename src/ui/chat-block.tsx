import { useMemo } from "react"
import { computed } from "nanostores"
import { useStore } from "@nanostores/react"
import type { ResultLinks } from "./science-results.js"
import { Button } from "./primitives.js"
import { t, tf } from "./i18n/index.js"

export function BlockRun({
  links,
  replyId,
  source,
  language,
  code,
}: {
  replyId: string
  links: ResultLinks
  source: string
  language: string
  code: string
}) {
  const { store, scope } = links
  const id = useMemo(() => JSON.stringify([scope.key, "source", source]), [scope.key, source])
  const doc = useStore(useMemo(() => computed(store.$documents, (docs) => docs[id]), [store, id]))
  const last = doc?.lastRun
  const prior = useMemo(
    () => links.executed?.(replyId, language, code),
    [links.cellIndex, replyId, language, code],
  )
  const cell = last?.cellId && last.snapshot === code ? links.cellIndex?.get(last.cellId) : prior
  const output = cell?.outputs[0]?.id
  const changed = !!doc && doc.text !== code
  return (
    <>
      {cell && output && (
        <Button
          className="code-edit-action"
          size="sm"
          variant="ghost"
          aria-label={tf("查看第 {0} 次执行", cell.n)}
          onClick={() => links.reveal?.(output)}
        >
          #{cell.n}
        </Button>
      )}
      <Button
        className="code-edit-action"
        size="sm"
        variant="ghost"
        disabled={doc?.running || changed || cell?.status === "running"}
        aria-label={cell ? t("重跑此代码块") : t("运行此代码块")}
        data-tooltip={
          changed ? t("此代码已修改，请打开草稿运行") : cell ? t("重跑此代码块") : t("运行此代码块")
        }
        onClick={() => void links.runBlock?.(source, language, code)}
      >
        {doc?.running ? t("执行中…") : cell ? "↻" : t("运行")}
      </Button>
    </>
  )
}
