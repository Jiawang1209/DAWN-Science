import { readFileSync } from "node:fs"
import { researchFingerprint } from "./research-tasks.js"

/**
 * Preserve the manifest's original UTF-8/JSON hash format. During a paired run,
 * compare fresh bytes to the exact snapshot hashed at entry. No mtime shortcut.
 */
export function freezeResearchFiles(paths: readonly string[], childPath: string) {
  const files = paths.map(path => ({ path, bytes: readFileSync(path) }))
  const child = readFileSync(childPath)
  const unchanged = (path: string, expected: Buffer) => {
    try { return readFileSync(path).equals(expected) }
    catch { return false }
  }
  return {
    sourceFingerprint: researchFingerprint(files.map(({ path, bytes }) => [path, bytes.toString("utf8")])),
    childBuildFingerprint: researchFingerprint(child.toString("utf8")),
    sourceUnchanged: () => files.every(({ path, bytes }) => unchanged(path, bytes)),
    childUnchanged: () => unchanged(childPath, child),
  }
}
