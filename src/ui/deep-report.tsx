import { useEffect, useRef, useState } from "react"
import type { ResponseOf } from "../protocol/index.js"
import type { WorkbenchClient } from "./client.js"
import { t, tf } from "./i18n/index.js"
import { Button } from "./primitives.js"

type Result = ResponseOf<"deepAnalysisReport">

export function DeepReport({client, sessionId, open, onSettled}: {
  onSettled:()=>void
  client:WorkbenchClient; sessionId:string; open:(path:string)=>void
}) {
  const [preview,setPreview] = useState<Extract<Result,{evidence:string}>>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState("")
  const ticket = useRef(0)
  useEffect(() => () => { ++ticket.current }, [sessionId])
  async function request() {
    const id = ++ticket.current
    setBusy(true)
    setError("")
    try {
      const result = await client.get<Result>("deepAnalysisReport", {sessionId,...(preview ? {revision:preview.revision} : {})})
      if (ticket.current !== id) return
      if ("path" in result) open(result.path)
      else setPreview(result)
    } catch (e) {
      if (ticket.current === id) {
        setError(e instanceof Error ? e.message : String(e))
        setPreview(undefined)
      }
    } finally {
      // The user may have switched to Overview while the model was writing.
      if (preview) onSettled()
      if (ticket.current === id) setBusy(false)
    }
  }
  return <div className="deep-report">
    {preview && <details>
      <summary>{tf("查看发送给当前模型的摘要（{0} 字符）",preview.evidence.length)}</summary>
      <pre>{preview.evidence}</pre>
    </details>}
    <div className="deep-report-actions">
      <span role="status">{busy ? (preview ? t("正在撰写，可继续对话") : t("正在核对分析记录")) :
        preview ? t("调用一次模型，可能计费。另存深度版。") : t("保留原报告，复用已有分析")}</span>
      {preview && !busy && <Button size="sm" variant="ghost" onClick={()=>setPreview(undefined)}>{t("取消")}</Button>}
      {!busy && <Button size="sm" variant={preview ? "primary" : "ghost"} onClick={()=>void request()}>
        {preview ? t("确认撰写") : t("深度撰写分析报告")}
      </Button>}
    </div>
    {error && <div role="alert">{error}</div>}
  </div>
}
