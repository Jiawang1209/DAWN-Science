import { constants } from "node:fs"
import { lstat, open } from "node:fs/promises"
import { join } from "node:path"
import { structuredPatch } from "diff"

// Only read bounded, immutable checkpoint objects. The workspace may already
// be on a different revision when the user opens a historical conversation.
export const turnTextLimit = 512 * 1024

/** `对象名()` 起出来的只会是这个样子；别的（被人改过的存档）不认——`../x` 会读到存档外面去 */
export const 对象名合法 = (n: unknown): n is string => typeof n === "string" && /^\d+-\d+-[\d_e+-]+$/.test(n)

async function readObject(root: string, id: string) {
  if (!对象名合法(id)) throw new Error("Invalid checkpoint id")
  const file = join(root, id)
  if (!(await lstat(root)).isDirectory() || !(await lstat(file)).isFile()) throw new Error("Missing checkpoint")
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size !== Number(id.split("-")[0]) || stat.size > turnTextLimit) throw new Error("Invalid checkpoint size")
    const buffer = await handle.readFile()
    if (buffer.length !== stat.size) throw new Error("Incomplete checkpoint")
    return buffer
  } finally {
    await handle.close()
  }
}

export async function turnDiff(root: string, before: string, after: string) {
  const [a, b] = await Promise.all([readObject(root, before), readObject(root, after)])
  if (a.equals(b)) return { kind: "same" } as const
  if (a.includes(0) || b.includes(0)) return { kind: "binary" } as const
  const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
  let oldText: string, newText: string
  try {
    oldText = utf8.decode(a)
    newText = utf8.decode(b)
  } catch {
    return { kind: "binary" } as const
  }
  const patch = structuredPatch("", "", oldText, newText, undefined, undefined, {
    context: 3, timeout: 80, maxEditLength: 5000,
  })
  if (!patch) return { kind: "limit" } as const
  let added = 0, removed = 0
  const lines: string[] = []
  for (const h of patch.hunks) {
    lines.push(`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`)
    for (const line of h.lines) {
      if (line.startsWith("+")) added++
      if (line.startsWith("-")) removed++
      lines.push(line)
    }
  }
  return { kind: "text", added, removed, diff: lines.join("\n") } as const
}
