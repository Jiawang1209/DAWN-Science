import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { TurnChange } from "../protocol/entities.js"
import { 文件类按名字 } from "./file-kind.js"
import { ResultFile, type LoadThumbnail } from "./result-file.js"
import { 关闭图标 } from "./icons.js"
import { Button, Loader } from "./primitives.js"
import { Diff, 行数统计 } from "./review.js"
import { t, tf } from "./i18n/index.js"

export interface TurnReview {
  load: (toolCallId: string, path: string) => Promise<string | undefined>
  open: (path: string) => void
}

function ChangeStats({ stats }: { stats: TurnChange["stats"] }) {
  if (stats.kind === "text") return <行数统计 新增={stats.added} 删除={stats.removed} />
  return <span className="change-note">{stats.kind === "image" ? t("当前图片")
    : stats.kind === "binary" ? t("二进制文件")
    : stats.kind === "limit" ? t("超出比较上限") : t("无可用差异")}</span>
}

function ChangeDialog({ file, review, close }: { file: TurnChange; review: TurnReview; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [diff, setDiff] = useState<string | null>()
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    let active = true
    review.load(file.toolCallId, file.path).then(value => {
      if (active) setDiff(value ?? null)
    }).catch(() => { if (active) setDiff(null) })
    return () => { active = false; dialog.close() }
  }, [file.path, file.toolCallId, review])
  return createPortal(<dialog className="visual-preview-dialog turn-change-dialog" ref={ref}
    aria-label={tf("本轮修改 · {0}", file.path)} onCancel={close}
    onClick={event => { if (event.target === event.currentTarget) close() }}>
    <header>
      <strong>{file.path}</strong>
      <ChangeStats stats={file.stats} />
      <Button variant="ghost" size="sm" onClick={() => { close(); review.open(file.path) }}>{t("查看当前文件")}</Button>
      <Button variant="ghost" size="icon" onClick={close} aria-label={t("关闭预览")}><关闭图标 /></Button>
    </header>
    {diff === undefined ? <Loader label={t("正在算差异")} />
      : diff === null ? <p className="caveat" role="alert">{t("本轮版本不可用，无法查看差异。")}</p>
      : <Diff 原文={diff} />}
    <p className="hint">{file.mayIncludeUserEdits
      ? t("对比本轮开始和结束时的版本，可能包含同期手动修改。")
      : t("对比本轮开始和结束时的版本。")}</p>
  </dialog>, document.body)
}

export function ChangeTotals({ files }: { files: TurnChange[] }) {
  const text = files.flatMap(f => f.stats.kind === "text" ? [f.stats] : [])
  if (!text.length) return null
  const total = text.reduce((sum, stats) => ({ added: sum.added + stats.added, removed: sum.removed + stats.removed }), { added: 0, removed: 0 })
  return <span>
    <行数统计 新增={total.added} 删除={total.removed} />
    {files.length !== text.length ? tf(" · 仅统计 {0} 个文本文件", text.length) : null}
  </span>
}

export function ChangedFile({ file, review, loadThumb }: { file: TurnChange; review: TurnReview; loadThumb?: LoadThumbnail | undefined }) {
  const [show, setShow] = useState(false)
  const showDiff = file.stats.kind === "text"
  return <>
    <ResultFile path={file.path} kind={文件类按名字(file.path, "file")}
      label={showDiff ? tf("查看本轮差异 {0}", file.path) : tf("查看当前文件 {0}", file.path)}
      loadThumb={loadThumb} onOpen={() => showDiff ? setShow(true) : review.open(file.path)}>
      <ChangeStats stats={file.stats} />
    </ResultFile>
    {show ? <ChangeDialog file={file} review={review} close={() => setShow(false)} /> : null}
  </>
}
