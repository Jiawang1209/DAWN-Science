import { useCallback, useRef, useState } from "react"
import { 安全文件名 } from "../files/attachment-names.js"
import { 扫引用 } from "../files/mentions.js"
import { 认内核快捷 } from "../kernel/shortcuts.js"
import type { ComposerFileAttachment } from "./state/view.js"

function uniqueToken(base: string, used: Set<string>) {
  const dot = base.lastIndexOf(".")
  const split = dot > 0 ? dot : base.length
  let token = base
  for (let i = 2; used.has(token) || 认内核快捷(token); i++) {
    token = base.slice(0, split) + "-" + i + base.slice(split)
  }
  used.add(token)
  return token
}

type ReturnedFiles = { text?: string | undefined; files: readonly ComposerFileAttachment[] }

// 同名或清洗后同名的文件要能单独移除。只区分草稿里的引用，落盘仍使用原名。
export function useComposerFiles(insert: (tokens: readonly string[]) => void) {
  const [files, setFiles] = useState<ComposerFileAttachment[]>([])
  // 一次粘贴可能连续给出多批文件，等不到下一次 render。
  const queue = useRef(files)
  const update = useCallback((next: ComposerFileAttachment[]) => {
    queue.current = next
    setFiles(queue.current)
  }, [])
  const enqueue = useCallback((inputs: readonly (File | string)[]) => {
    if (!inputs.length) return
    const next = [...queue.current]
    const used = new Set(next.map(f => f.令牌))
    const tokens = inputs.map(input => {
      const path = typeof input === "string" ? input : window.dawn?.pathForFile?.(input)
      if (path) {
        const known = next.find(f => f.源路径 === path)
        if (known) return known.令牌
      }
      const 名 = (typeof input === "string" ? input.split(/[\\/]/).pop() : input.name) || "未命名"
      const 令牌 = uniqueToken(安全文件名(名), used)
      const source = typeof input === "string" ? { 源路径: input } : path ? { 源路径: path } : { file: input }
      next.push({ 名, 令牌, 字节数: typeof input === "string" ? 0 : input.size, ...source })
      return 令牌
    })
    update(next)
    insert(tokens)
  }, [insert, update])
  // 发送失败可能晚于下一次粘贴，逐段还原，避免旧附件占用新草稿的同名引用。
  const restore = useCallback((returned: readonly ReturnedFiles[]) => {
    const used = new Set(queue.current.map(f => f.令牌))
    const recovered: ComposerFileAttachment[] = []
    const texts = returned.map(({ text, files }) => {
      const replacements = new Map<string, string>()
      for (const file of files) {
        const token = uniqueToken(file.令牌, used)
        recovered.push({ ...file, 令牌: token })
        if (token !== file.令牌) replacements.set(file.令牌, token)
      }
      return replacements.size ? rewriteReferences(text ?? "", replacements) : text ?? ""
    })
    if (recovered.length) update([...recovered, ...queue.current])
    return texts
  }, [update])
  return [files, update, enqueue, restore] as const
}

export function activeFiles(text: string | undefined, files: readonly ComposerFileAttachment[]) {
  if (!files.length || !text) return []
  const tokens = new Set(扫引用(text, { repeated: true }).map(ref => text.slice(ref.start + 1, ref.end)))
  return files.filter(file => tokens.has(file.令牌))
}

// 调用方只传草稿中仍被引用的文件。使用原文的位置改写，避免前缀误匹配、重复替换和 $ 转义。
export async function saveComposerFiles(text: string, files: readonly ComposerFileAttachment[], workspace: string | undefined, sessionId: string) {
  const save = window.dawn?.attachSave
  if (!save) throw new Error("这个环境里没有落盘通道，外部文件发不出去")
  if (!workspace) throw new Error("这段对话没有工作目录，外部文件没处放——先选择工作目录")
  const result = await save(workspace, sessionId, await Promise.all(files.map(async f => ({
    名: f.名,
    ...(f.源路径 ? { 源路径: f.源路径 } : { 字节: new Uint8Array(await f.file!.arrayBuffer()) }),
  }))))
  return rewriteReferences(text, new Map(files.map((f, i) => [f.令牌, result.相对路径们[i]])))
}

function rewriteReferences(text: string, paths: ReadonlyMap<string, string | undefined>) {
  let start = 0
  let rewritten = ""
  for (const ref of 扫引用(text, { repeated: true })) {
    const path = paths.get(text.slice(ref.start + 1, ref.end))
    if (!path) continue
    rewritten += text.slice(start, ref.start + 1) + path
    start = ref.end
  }
  return rewritten + text.slice(start)
}
