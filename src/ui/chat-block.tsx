import { useMemo } from "react"
import { computed } from "nanostores"
import { useStore } from "@nanostores/react"
import type { ResultLinks } from "./science-results.js"
import { Button } from "./primitives.js"
import { 刷新图标, 运行图标 } from "./icons.js"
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
  const running = doc?.running || cell?.status === "running"
  const label = running ? t("执行中…") : cell ? t("重跑此代码块") : t("运行此代码块")
  return (
    <>
      {cell && output && (
        <Button
          className="code-block-label"
          size="sm"
          variant="ghost"
          aria-label={tf("查看第 {0} 次执行", cell.n)}
          onClick={() => links.reveal?.(output)}
        >
          #{cell.n}
        </Button>
      )}
      <Button
        size="inline"
        variant="ghost"
        disabled={running || changed}
        aria-label={label}
        data-tooltip={changed ? t("此代码已修改，请打开草稿运行") : label}
        onClick={() => void links.runBlock?.(source, language, code)}
      >
        {running ? <span className="enhance-spin" aria-hidden="true" /> : cell ? <刷新图标 /> : <运行图标 />}
      </Button>
    </>
  )
}
