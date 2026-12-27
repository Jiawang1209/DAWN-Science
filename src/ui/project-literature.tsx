import { createContext, useLayoutEffect, useMemo, useState } from "react"
import { useStore } from "@nanostores/react"
import { projectPaperBlock, projectPaperBytes, projectPaperLimit, type ProjectChunk, type ProjectPapers } from "../protocol/literature-window.js"
import { 扫引用, 护住粘贴的艾特 } from "../files/mentions.js"
import { relativeFilePath } from "./file-navigation.js"
import type { FileContent, 行操作 } from "./files.js"
import { createProjectTransfer, usePdfReadingContext } from "./pdf-reading-context.js"
import { Button } from "./primitives.js"
import { t, tf } from "./i18n/index.js"

type OpenOptions = {
  identity: string
  root: string
  note: (msg: string) => void
  read: ((path: string) => Promise<FileContent>) | undefined
  paths: 行操作["路径"] | undefined
  insert: 行操作["onInsert"]
}

// The existing composer resolves a whitespace-delimited @ token. A partial
// token could resolve an unrelated file. Use a quoted path in that case.
export function projectChatPath(insertion: string) {
  const [token] = 扫引用(insertion)
  if (token && token.start === 0 && token.end === insertion.length) return insertion
  return 护住粘贴的艾特(JSON.stringify(insertion.replace(/^@/, "")))
}

export function projectPdf(root: string, path: string) {
  const relative = relativeFilePath(root, path)
  return (
    !!relative && !relative.split("/").some((part) => part === ".." || part === "." || !part) && /\.pdf$/i.test(path)
  )
}

export async function projectPaperBundle(
  identity: string,
  root: string,
  paths: string[],
  read: NonNullable<OpenOptions["read"]>,
  client: NonNullable<ReturnType<typeof usePdfReadingContext>>["client"] | undefined,
  signal: AbortSignal,
  progress: (file: string, index: number) => void,
) {
  if (!paths.length || paths.length > projectPaperLimit || paths.some((path) => !projectPdf(root, path)))
    throw Error(t("请在当前项目内选择 1 到 20 篇 PDF"))
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([identity, root])))
  const key = Array.from(new Uint8Array(digest, 0, 8), (n) => n.toString(16).padStart(2, "0")).join("")
  const leaf = (path: string) =>
    path
      .split(/[\\/]/)
      .filter(Boolean)
      .at(-1)
      ?.replace(/[\u0000-\u001f]/g, " ")
  const label = leaf(root)?.slice(0, 96) || "PDF"
  const selected = paths.slice()
  const files = selected.map((path) => ({ name: leaf(path) || "paper.pdf" }))
  const projectPapers: ProjectPapers = { id: crypto.randomUUID(), label, key, files }
  // The study window pulls only when ready to consume the next block. Keep
  // exactly one preview alive, and never send a range token or backend path.
  async function* packets(): AsyncGenerator<ProjectChunk, void> {
    let bytes = 0
    for (const [i, path] of selected.entries()) {
      signal.throwIfAborted()
      const name = files[i]!.name
      progress(name, i + 1)
      const content = await read(path)
      if (content.kind !== "pdf") throw Error(tf("无法读取为 PDF：{0}", name))
      const { range } = content
      let released = false
      const release = () => {
        if (!range || !client || released) return
        released = true
        signal.removeEventListener("abort", release)
        void client.get("closePdfRange", { token: range.token }).catch(() => {})
      }
      if (range && client) signal.addEventListener("abort", release, { once: true })
      try {
        signal.throwIfAborted()
        const length = range?.length ?? content.bytes
        if (!Number.isSafeInteger(length) || length <= 0) throw Error(tf("无法读取为 PDF：{0}", name))
        bytes += length
        if (bytes > projectPaperBytes) throw Error(t("所选 PDF 总计超过 100 MiB，请分批打开，或在文献库直接导入"))
        if (range && !client) throw Error(t("请在文献窗口直接导入这份大型 PDF"))
        for (let begin = 0; begin < length; begin += projectPaperBlock) {
          signal.throwIfAborted()
          const end = Math.min(begin + projectPaperBlock, length)
          const data = range
            ? (await client!.get<{ data: string }>("readPdfRange", { token: range.token, begin, end })).data
            : content.base64.slice((begin / 3) * 4, Math.ceil(end / 3) * 4)
          signal.throwIfAborted()
          const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0
          if (data.length % 4 || (data.length / 4) * 3 - padding !== end - begin)
            throw Error(tf("无法读取为 PDF：{0}", name))
          // Release before parsing starts, even if the next pull is minutes away.
          if (end === length) release()
          yield { data, end: end === length }
        }
      } finally {
        release()
      }
    }
  }
  const stream = packets()
  return {
    projectPapers,
    async pull() {
      signal.throwIfAborted()
      const packet = await stream.next()
      if (packet.done) throw Error("PDF transfer finished")
      return packet.value
    },
    close: () => stream.return(),
  }
}

export function useProjectLiterature({ identity, root, read, paths, insert, note }: OpenOptions) {
  const context = usePdfReadingContext()
  const owner = JSON.stringify([identity, root, context?.sessionId])
  const [selection, select] = useState<string[]>([])
  const shared = context?.transfer
  const transfer = useMemo(() => shared ?? createProjectTransfer(), [shared])
  const progress = useStore(transfer)?.progress ?? ""
  useLayoutEffect(() => {
    select((rows) => (rows.length ? [] : rows))
    const job = transfer.get()
    if (job && job.owner !== owner) job.controller.abort()
    if (!shared) return () => transfer.get()?.controller.abort()
  }, [owner, shared, transfer])
  const host = window.literatureHost
  if (!host || !read || !root || !paths) return
  function toggle(path: string) {
    if (transfer.get()) return
    if (selection.includes(path)) select(selection.filter((p) => p !== path))
    else if (selection.length >= projectPaperLimit) note(t("请在当前项目内选择 1 到 20 篇 PDF"))
    else select([...selection, path])
  }
  async function open(batch: string[], target: "window" | "dock" = "window", page?: number) {
    if (transfer.get() || !host || !read) return
    if (target === "dock" && !context?.sessionId) return
    const controller = new AbortController()
    const inform = (progress: string) => {
      if (!controller.signal.aborted) transfer.set({ owner, controller, progress })
    }
    try {
      inform(tf("准备文献 {0}/{1} · {2}", 0, batch.length, "PDF"))
      const source = await projectPaperBundle(
        identity,
        root,
        batch,
        read,
        context?.client,
        controller.signal,
        (name, i) => inform(tf("准备文献 {0}/{1} · {2}", i, batch.length, name)),
      )
      const cancel = () => host.cancelProject(source.projectPapers.id)
      if (target === "window") controller.signal.addEventListener("abort", cancel, { once: true })
      try {
        controller.signal.throwIfAborted()
        if (target === "dock" && context) {
          const { openDockProject } = await import("./study-dock-state.js")
          controller.signal.throwIfAborted()
          await openDockProject(context, source, controller.signal, page)
        } else {
          await host.openProject({ projectPapers: source.projectPapers, origin: context?.origin }, source.pull)
        }
        if (!controller.signal.aborted && batch === selection) select([])
      } finally {
        controller.signal.removeEventListener("abort", cancel)
        // A late preview response still enters the generator's finally block.
        void source.close().catch(() => {})
      }
    } catch (e) {
      if (!controller.signal.aborted) note(e instanceof Error ? e.message : String(e))
    } finally {
      controller.abort()
      if (transfer.get()?.controller === controller) transfer.set(undefined)
    }
  }
  return {
    selection,
    toggle,
    open,
    openDock: context?.sessionId ? (batch: string[], page?: number) => open(batch, "dock", page) : undefined,
    progress,
    allows: (path: string) => projectPdf(root, path),
    clear: () => {
      const job = transfer.get()
      if (job) job.controller.abort()
      else select([])
    },
    insert: insert
      ? () =>
          insert(
            selection
              .map((path) => {
                const row = paths(path)
                return projectChatPath(row.插入 ?? row.绝对)
              })
              .join(" "),
          )
      : undefined,
  }
}
export type ProjectLiterature = NonNullable<ReturnType<typeof useProjectLiterature>>

export const ProjectPreviewDock = createContext<ProjectLiterature | undefined>(undefined)

export function ProjectPaperMenu({ data, path, close }: { data: ProjectLiterature; path: string; close: () => void }) {
  return (
    <>
      <Button
        variant="ghost"
        size="inline"
        role="menuitem"
        disabled={!!data.progress}
        onClick={() => {
          close()
          void data.open([path])
        }}
      >
        {t("作为项目文献打开")}
      </Button>
      {data.openDock && (
        <Button
          variant="ghost"
          size="inline"
          role="menuitem"
          disabled={!!data.progress}
          onClick={() => {
            close()
            void data.openDock?.([path])
          }}
        >
          {t("在文献坞精读")}
        </Button>
      )}
      <Button
        variant="ghost"
        size="inline"
        role="menuitem"
        disabled={!!data.progress}
        onClick={() => {
          close()
          data.toggle(path)
        }}
      >
        {data.selection.includes(path) ? t("移出文献多选") : t("加入文献多选")}
      </Button>
      <div role="separator" />
    </>
  )
}
export function ProjectPaperActions({ data }: { data: ProjectLiterature }) {
  const count = data.selection.length
  if (!count && !data.progress) return null
  return (
    <div className="project-paper-actions">
      <span role="status" title={data.progress || data.selection.join("\n")}>
        {data.progress || tf("已选 {0} 篇", count)}
      </span>
      {!data.progress && (
        <>
          <Button variant="outline" size="xs" onClick={() => void data.open(data.selection)}>
            {t("打开所选文献")}
          </Button>
          {data.openDock && (
            <Button variant="outline" size="xs" onClick={() => void data.openDock?.(data.selection)}>
              {t("在文献坞精读")}
            </Button>
          )}
          {data.insert && (
            <Button size="xs" variant="ghost" onClick={data.insert}>
              {t("引用路径到会话")}
            </Button>
          )}
        </>
      )}
      <Button size="xs" variant="ghost" onClick={data.clear}>
        {data.progress ? t("取消") : t("清除选择")}
      </Button>
    </div>
  )
}
