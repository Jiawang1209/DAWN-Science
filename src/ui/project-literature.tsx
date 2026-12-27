import { useLayoutEffect, useRef, useState } from "react"
import { projectPaperBytes, projectPaperLimit, type ProjectPapers } from "../protocol/literature-window.js"
import { 扫引用, 护住粘贴的艾特 } from "../files/mentions.js"
import { relativeFilePath } from "./file-navigation.js"
import type { FileContent, 行操作 } from "./files.js"
import { usePdfReadingContext } from "./pdf-reading-context.js"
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
): Promise<ProjectPapers> {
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
  const files: ProjectPapers["files"] = []
  let bytes = 0
  for (const [i, path] of paths.entries()) {
    signal.throwIfAborted()
    const name = leaf(path) || "paper.pdf"
    progress(name, i + 1)
    const content = await read(path)
    if (content.kind !== "pdf") throw Error(tf("无法读取为 PDF：{0}", name))
    const { range } = content
    try {
      signal.throwIfAborted()
      bytes += range?.length ?? content.bytes
      if (bytes > projectPaperBytes) throw Error(t("所选 PDF 总计超过 100 MiB，请分批打开，或在文献库直接导入"))
      let base64 = content.base64
      if (range) {
        if (!client) throw Error(t("请在文献窗口直接导入这份大型 PDF"))
        // Multiple of three: each intermediate base64 block is unpadded.
        const chunks: string[] = [],
          block = 768 * 1024
        for (let begin = 0; begin < range.length; begin += block) {
          signal.throwIfAborted()
          const end = Math.min(begin + block, range.length)
          const { data } = await client.get<{ data: string }>("readPdfRange", { token: range.token, begin, end })
          if (data.length !== 4 * Math.ceil((end - begin) / 3)) throw Error(tf("无法读取为 PDF：{0}", name))
          chunks.push(data)
        }
        base64 = chunks.join("")
      }
      if (!base64) throw Error(tf("无法读取为 PDF：{0}", name))
      files.push({ name, base64 })
    } finally {
      if (range && client) await client.get("closePdfRange", { token: range.token }).catch(() => {})
    }
  }
  signal.throwIfAborted()
  return { label, key, files }
}

export function useProjectLiterature({ identity, root, read, paths, insert, note }: OpenOptions) {
  const context = usePdfReadingContext()
  const owner = JSON.stringify([identity, root, context?.sessionId])
  const [selection, select] = useState<string[]>([])
  const [progress, inform] = useState("")
  const active = useRef<AbortController | undefined>(undefined)
  useLayoutEffect(() => {
    select((rows) => (rows.length ? [] : rows))
    inform("")
    return () => {
      active.current?.abort()
      active.current = undefined
    }
  }, [owner])
  const host = window.literatureHost
  if (!host || !read || !root || !paths) return
  function toggle(path: string) {
    if (active.current) return
    if (selection.includes(path)) select(selection.filter((p) => p !== path))
    else if (selection.length >= projectPaperLimit) note(t("请在当前项目内选择 1 到 20 篇 PDF"))
    else select([...selection, path])
  }
  async function open(batch: string[]) {
    if (active.current || !host || !read) return
    const controller = new AbortController()
    active.current = controller
    try {
      const projectPapers = await projectPaperBundle(
        identity,
        root,
        batch,
        read,
        context?.client,
        controller.signal,
        (name, i) => inform(tf("准备文献 {0}/{1} · {2}", i, batch.length, name)),
      )
      controller.signal.throwIfAborted()
      await host.open({ projectPapers, origin: context?.origin })
      if (!controller.signal.aborted && batch === selection) select([])
    } catch (e) {
      if (!controller.signal.aborted) note(e instanceof Error ? e.message : String(e))
    } finally {
      if (active.current === controller) {
        active.current = undefined
        inform("")
      }
    }
  }
  return {
    selection,
    toggle,
    open,
    progress,
    allows: (path: string) => projectPdf(root, path),
    clear: () => {
      if (active.current) active.current.abort()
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
