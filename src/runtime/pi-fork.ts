import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs"
import { parseSessionEntries, SessionManager, type SessionEntry } from "@earendil-works/pi-coding-agent"
import { UserFacingError } from "../errors.js"

export type ReplyFork = { source: string; entries: SessionEntry[] }

/** Snapshot the active ancestry once, before creating a task. Never fall back to a full or empty fork. */
export function readReplyFork(source: string | undefined, entryId: string): ReplyFork {
  if (!source) throw new UserFacingError("找不到原会话的记录，无法分支")
  // Reading in memory keeps SDK migrations and any branch changes away from the original file.
  const file = parseSessionEntries(readFileSync(source, "utf8"))
  const branch = SessionManager.inMemory(undefined, undefined, file).getBranch()
  const index = branch.findIndex(entry => entry.id === entryId)
  const end = branch[index]
  if (end?.type !== "message" || end.message.role !== "assistant" ||
      end.message.content.some(block => block.type === "toolCall") ||
      !end.message.content.some(block => block.type === "text" && block.text.trim()) ||
      branch[0]?.parentId != null) {
    throw new UserFacingError("这条回复已不在当前对话中，无法分支")
  }
  return { source, entries: branch.slice(0, index + 1) }
}

export function openFork(fork: string | ReplyFork, cwd: string, dir: string, id: string): SessionManager {
  if (typeof fork === "string") return SessionManager.forkFrom(fork, cwd, dir, { id })
  // branch() alone only changes the in-memory leaf. A restart would restore the last line,
  // so write only the selected path, keeping original IDs, images, tool results and compactions.
  const target = SessionManager.create(cwd, dir, { id, parentSession: fork.source })
  const path = target.getSessionFile()!
  const fd = openSync(path, "wx", 0o600)
  try {
    writeFileSync(fd, JSON.stringify(target.getHeader()) + "\n")
    for (const entry of fork.entries) writeFileSync(fd, JSON.stringify(entry) + "\n")
  } finally {
    closeSync(fd)
  }
  return SessionManager.open(path, dir, cwd)
}
