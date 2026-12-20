import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { ResponseOf } from "../protocol/index.js"
import type { WorkbenchClient } from "./client.js"
import { 项目约定, 项目说明模板 } from "../policy/science-layout.js"
import { Button } from "./primitives.js"
import { 关闭图标, 勾图标, 文件图标, 新增文件夹图标 } from "./icons.js"
import { t, tf } from "./i18n/index.js"

type Plan = ResponseOf<"previewScienceLayout">

export function LayoutNotes({ plan, remote = false }: { plan?: Plan; remote?: boolean }) {
  const [copy, setCopy] = useState<"ok" | "failed">()
  const custom = plan?.instructions === "custom"
  const showGuide = !plan || !plan.conflicts.includes(plan.guide)
  return <div className="layout-notes">
    {(!plan || plan.missing.includes("README.md")) && <details>
      <summary>{t("README.md · 项目说明与复现步骤")}</summary>
      <pre>{plan?.readme ?? 项目说明模板(undefined, !remote)}</pre>
    </details>}
    {showGuide && plan?.instructions !== "ready" && <details>
      <summary>{custom ? t("查看建议约定") : t("AGENTS.md · AI 分析约定")}</summary>
      <pre>{plan?.snippet ?? 项目约定(undefined, !remote)}</pre>
      {custom && <Button variant="outline" size="sm" onClick={async () => {
        try { await navigator.clipboard.writeText(plan.snippet); setCopy("ok") }
        catch { setCopy("failed") }
      }}>{copy === "ok" ? t("已复制") : copy === "failed" ? t("请手动复制上方内容") : t("复制建议约定")}</Button>}
    </details>}
  </div>
}

export type LayoutTarget = { projectId: string } | { remoteSessionId: string; label: string } | { connectionId: string; path: string; label: string }

export function AnalysisLayoutDialog({ client, target, onClose, onSaved }: {
  client: Pick<WorkbenchClient, "get">
  target: LayoutTarget
  onClose: () => void
  onSaved: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const owner = "projectId" in target ? { projectId: target.projectId } : "remoteSessionId" in target
    ? { remoteSessionId: target.remoteSessionId } : { connectionId: target.connectionId, path: target.path }
  const [plan, setPlan] = useState<Plan>()
  const [error, setError] = useState<string>()
  const [attempt, retry] = useState(0)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    let live = true
    setPlan(undefined)
    setError(undefined)
    client.get<Plan>("previewScienceLayout", owner).then(p => {
      if (live) setPlan(p)
    }).catch(e => { if (live) setError(e instanceof Error ? e.message : String(e)) })
    return () => { live = false }
  }, [client, target, attempt])
  const save = async () => {
    if (!plan || busy || done || plan.conflicts.length || (!plan.missing.length && !plan.enableReports)) return
    setBusy(true)
    try {
      await client.get("initScienceLayout", { ...owner, revision: plan.revision })
      setDone(true)
      onSaved()
    } catch (e) {
      if (!("projectId" in target)) onSaved() // A disconnected transfer may leave some new directories.
      setError(e instanceof Error ? e.message : String(e))
    }
    finally { setBusy(false) }
  }
  const blocked = !!plan?.conflicts.length || !!error
  const ready = done || (!blocked && plan?.missing.length === 0 && !plan.enableReports)
  return createPortal(<dialog ref={ref} className="project-dialog layout-dialog" aria-labelledby="layout-title"
    onCancel={e => { e.preventDefault(); if (!busy) onClose() }}>
    <header><h2 id="layout-title">{t("项目文件夹")}</h2>
      <Button variant="ghost" size="icon" aria-label={t("关闭弹窗")} disabled={busy} onClick={onClose}><关闭图标 /></Button>
    </header>
    <div className="project-dialog-scroll">
      {plan ? <>
        <p className="project-target">{"label" in target && target.label + " · "}{plan.root}</p>
        {!!plan.conflicts.length && <p role="alert" className="field-error">{tf("路径冲突，未写入任何内容。请检查 {0}", plan.conflicts.join("、"))}</p>}
        {ready && <p className="layout-ready" role="status"><勾图标 />{done ? t("已补齐分析目录，原文件保持不变。") : t("分析目录已就绪，无需重复创建。")}</p>}
        <div className="layout-paths">
          {plan.missing.length > 0 && <section>
            <strong>{done ? t("已添加") : t("待添加")}</strong>
            <ul>{plan.missing.map(name => <li key={name}>{name.endsWith(".md") ? <文件图标 /> : <新增文件夹图标 />}<code>{name}</code></li>)}</ul>
          </section>}
          {plan.existing.length > 0 && <section>
            <strong>{t("保留原样")}</strong>
            <ul>{plan.existing.map(name => <li key={name}><勾图标 /><code>{name}</code></li>)}</ul>
          </section>}
        </div>
        {plan.instructions === "custom" && !plan.conflicts.includes(plan.guide) &&
          <p className="hint">{tf("已保留 {0}，可自行复制需要的约定。", plan.guide)}</p>}
        {plan.enableReports && !ready && <p className="field-hint">{t("执行时记录分析步骤。点击「生成报告」后更新 README.md，并将分步报告和总报告保存到 results/reports/。")}</p>}
        <LayoutNotes plan={plan} remote={!("projectId" in target)} />
        <p className="field-hint">{t("仅在项目根目录补齐缺失内容，不移动或覆盖已有文件。")}</p>
      </> : !error && <p role="status">{t("正在检查项目目录…")}</p>}
      {error && <p role="alert" className="field-error">{error}</p>}
    </div>
    <div className="project-dialog-actions">
      {!ready && <Button variant="outline" size="sm" disabled={busy} onClick={onClose}>{t("取消")}</Button>}
      {blocked ? <Button size="sm" variant="primary" onClick={() => retry(n => n + 1)}>{t("重新检查")}</Button>
        : ready ? <Button size="sm" variant="primary" onClick={onClose}>{t("知道了")}</Button>
        : <Button size="sm" variant="primary" disabled={!plan || busy} onClick={() => void save()}>{busy ? t("正在保存…") : t("确认添加")}</Button>}
    </div>
  </dialog>, document.body)
}
