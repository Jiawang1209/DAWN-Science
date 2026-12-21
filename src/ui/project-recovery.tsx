import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { ResponseOf } from "../protocol/index.js"
import type { WorkbenchClient } from "./client.js"
import { Button } from "./primitives.js"
import { FilePreview } from "./files.js"
import { t } from "./i18n/index.js"

type Issues = ResponseOf<"projectFolderIssues">
export type FolderIssue = Issues[number]
export type FolderTarget = Pick<FolderIssue, "path" | "connectionId"> & {reason?: FolderIssue["reason"]}
export const RecoverFolder = createContext<((target: FolderTarget) => void) | undefined>(undefined)
export const FolderIssues = createContext<Issues>([])
export function useFolderIssues(
  client: WorkbenchClient,
  ready: boolean,
  scope: string,
  onError: (e: unknown) => void,
) {
  const [issues, setIssues] = useState<Issues>([])
  const generation = useRef(0)
  const check = useCallback(async () => {
    const ticket = ++generation.current
    const result = await client.get<Issues>("projectFolderIssues", {})
    if (ticket === generation.current) setIssues(result)
    return result
  }, [client])
  useEffect(() => {
    if (!ready) return
    const refresh = () => {
      void check().catch(onError)
    }
    refresh()
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh()
    }, 30000)
    window.addEventListener("focus", refresh)
    return () => {
      generation.current++
      window.clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [ready, scope, check, onError])
  const find = (path?: string, id?: string) => issues.find((i) => i.path === path && i.connectionId === id)
  return { issues, find, check }
}

const label = (reason: FolderIssue["reason"]) => {
  switch (reason) {
    case "missing":
      return t("目录丢失")
    case "offline":
      return t("服务器离线")
    case "history":
      return t("历史不完整")
    case "inaccessible":
      return t("无法访问")
  }
}
export function FolderBadge({ path, connectionId }: { path: string; connectionId?: string | undefined }) {
  const issue = useContext(FolderIssues).find((i) => i.path === path && i.connectionId === connectionId)
  return issue ? (
    <span className="folder-issue" data-reason={issue.reason}>
      {label(issue.reason)}
    </span>
  ) : null
}

function HistoryFiles({
  client,
  sessionId,
  close,
}: {
  client: WorkbenchClient
  sessionId: string
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [path, setPath] = useState<string>()
  const [data, setData] = useState<ResponseOf<"projectHistoryFiles">>()
  const [error, setError] = useState("")
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  useEffect(() => {
    let valid = true
    setError("")
    void client
      .get<ResponseOf<"projectHistoryFiles">>("projectHistoryFiles", { sessionId, path })
      .then((result) => {
        if (valid) setData(result)
      })
      .catch((e) => {
        if (valid) setError(String(e))
      })
    return () => {
      valid = false
    }
  }, [sessionId, path, client])
  return createPortal(
    <dialog className="project-dialog history-files" ref={dialog} onCancel={close}>
      <header>
        <h2>{t("历史文件")}</h2>
        <Button variant="ghost" size="sm" onClick={close}>
          {t("关闭弹窗")}
        </Button>
      </header>
      <div className="history-files-body">
        <nav>
          {data?.paths.map((p) => (
            <Button
              key={p}
              variant="ghost"
              size="sm"
              aria-pressed={p === path}
              data-tooltip={p}
              onClick={() => {
                if (path !== p) {
                  setData({ paths: data.paths })
                  setPath(p)
                }
              }}
            >
              {p}
            </Button>
          ))}
        </nav>
        <section>
          {error ? (
            <p role="alert">{error}</p>
          ) : !data ? (
            <p>{t("正在读取…")}</p>
          ) : data.preview ? (
            <FilePreview path={path} content={data.preview} fitContainer />
          ) : (
            <p>
              {path
                ? t("没有此文件的预览，请恢复项目后查看原件。")
                : data.paths.length
                  ? t("请选择文件查看上次保存的预览。")
                  : t("暂无历史文件预览。")}
            </p>
          )}
        </section>
      </div>
    </dialog>,
    document.body,
  )
}

export function FolderNotice({
  client,
  issue,
  sessionId,
  resolve,
  retry,
}: {
  client: WorkbenchClient
  issue: FolderIssue
  sessionId?: string | undefined
  resolve: () => Promise<void>
  retry: () => Promise<void>
}) {
  const [history, setHistory] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError("")
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="folder-notice" aria-label={t("项目只读")}>
      <div>
        <strong className="folder-issue" data-reason={issue.reason}>
          {label(issue.reason)}
        </strong>
        <span>{t("仅可查看历史，恢复项目后可继续对话。")}</span>
      </div>
      <div className="folder-path" title={issue.path}>
        {issue.path}
      </div>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <div className="folder-actions">
        {sessionId && (
          <Button variant="ghost" size="sm" onClick={() => setHistory(true)}>
            {t("离线预览")}
          </Button>
        )}
        {issue.reason !== "offline" && (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(retry)}>
            {t("重新检测")}
          </Button>
        )}
        <Button variant="primary" size="sm" disabled={busy} onClick={() => void run(resolve)}>
          {issue.reason === "offline" ? t("重新连接") : t("重新定位")}
        </Button>
      </div>
      {history && sessionId && (
        <HistoryFiles client={client} sessionId={sessionId} close={() => setHistory(false)} />
      )}
    </section>
  )
}
