import type Database from "better-sqlite3"
import { join, posix, relative, isAbsolute } from "node:path"
import type { TranscriptItem } from "../protocol/events.js"
import { FileContentSchema } from "../protocol/file-content.js"
import { UserFacingError } from "../errors.js"

/** Preview rows are disposable. They are never model input, evidence or a substitute for source files. */
export class ProjectRecoveryStore {
  constructor(private readonly db: Database.Database) {}

  rememberTurns(id: string, items: readonly TranscriptItem[]) {
    const turns: TranscriptItem[] = []
    let remaining = 2 * 1024 * 1024
    for (let i = items.length - 1; i >= 0; i--) {
      const row = items[i]!
      if (row.type !== "turn" || row.progress || !row.text) continue
      const turn = {
        type: row.type,
        id: row.id,
        who: row.who,
        text: row.text,
        final: true,
        ...(row.at ? { at: row.at } : {}),
      }
      remaining -= Buffer.byteLength(JSON.stringify(turn))
      if (remaining < 0) break
      turns.push(turn)
    }
    this.put(id, "turns", "", JSON.stringify(turns.reverse()))
  }

  hasTurns(id: string) {
    return !!this.db
      .prepare("SELECT 1 FROM session_previews WHERE session_id=? AND kind='turns' AND payload<>'[]'")
      .get(id)
  }

  turns(id: string): TranscriptItem[] {
    return JSON.parse(this.get(id, "turns", "") ?? "[]")
  }

  private put(id: string, kind: string, path: string, payload: string) {
    this.db
      .prepare("INSERT OR REPLACE INTO session_previews(session_id,kind,path,payload) VALUES(?,?,?,?)")
      .run(id, kind, path, payload)
  }
  private get(id: string, kind: string, path: string) {
    return (
      this.db
        .prepare("SELECT payload FROM session_previews WHERE session_id=? AND kind=? AND path=?")
        .get(id, kind, path) as { payload: string } | undefined
    )?.payload
  }

  rememberPaths(id: string, paths: string[]) {
    if (paths.length) this.put(id, "paths", "", JSON.stringify([...new Set(paths)].slice(0, 2000)))
  }

  rememberFile(id: string, path: string, value: unknown) {
    const parsed = FileContentSchema.safeParse(value)
    if (!parsed.success || parsed.data.kind === "pdf" || parsed.data.kind === "other") return
    const payload = JSON.stringify(parsed.data)
    if (Buffer.byteLength(payload) > 1024 * 1024) return
    this.db.transaction(() => {
      this.put(id, "file", path, payload)
      this.db
        .prepare(
          "DELETE FROM session_previews WHERE rowid IN (SELECT rowid FROM session_previews WHERE session_id=? AND kind='file' ORDER BY rowid DESC LIMIT -1 OFFSET 12)",
        )
        .run(id)
    })()
  }

  paths(id: string): string[] {
    return JSON.parse(this.get(id, "paths", "") ?? "[]")
  }

  files(id: string, path?: string) {
    const saved = this.db
      .prepare("SELECT path FROM session_previews WHERE session_id=? AND kind='file' ORDER BY rowid DESC")
      .all(id) as { path: string }[]
    const paths = [...new Set([...saved.map((r) => r.path), ...this.paths(id)])]
    const preview = path && this.get(id, "file", path)
    return { paths, ...(preview ? { preview: JSON.parse(preview) } : {}) }
  }

  /** Move references in one transaction. Neither the old nor the new folder is written. */
  relocate(from: string, to: string, ids: readonly string[], connectionId?: string) {
    const db = this.db
    const oldScope = connectionId ? JSON.stringify([connectionId, from]) : from
    const newScope = connectionId ? JSON.stringify([connectionId, to]) : to
    const conflict = () => {
      throw new UserFacingError("项目目录已变化或目标已属于其他项目，请刷新后重试")
    }
    db.transaction(() => {
      if (connectionId) {
        if (db.prepare("SELECT 1 FROM remote_projects WHERE connection_id=? AND path=?").get(connectionId, to))
          conflict()
        if (
          !db
            .prepare("UPDATE remote_projects SET path=? WHERE connection_id=? AND path=?")
            .run(to, connectionId, from).changes
        )
          conflict()
      } else {
        if (db.prepare("SELECT 1 FROM projects WHERE workspace=?").get(to)) conflict()
        const project = db.prepare("SELECT id FROM projects WHERE workspace=? AND temporary=0").get(from) as
          | { id: string }
          | undefined
        if (!project) return conflict()
        db.prepare("UPDATE projects SET workspace=? WHERE id=?").run(to, project.id)
        db.prepare("UPDATE tasks SET workspace=? WHERE workspace=? AND connection_id IS NULL").run(to, from)
        db.prepare(
          "UPDATE schedules SET workspace=?,revision=revision+1 WHERE workspace=? AND connection_id IS NULL",
        ).run(to, from)
        db.prepare("UPDATE artifact_files SET workspace=? WHERE project_id=? AND workspace=?").run(
          to,
          project.id,
          from,
        )
        db.prepare(
          "UPDATE artifact_observations SET workspace=?,payload=json_set(payload,'$.workspace',?) WHERE project_id=? AND workspace=?",
        ).run(to, to, project.id, from)
      }
      const paths = connectionId ? posix : { relative, isAbsolute, join }
      const rebase = (value: string) => {
        if (!paths.isAbsolute(value)) return value
        const rel = paths.relative(from, value)
        return rel === ".." || rel.startsWith("../") || rel.startsWith("..\\") || paths.isAbsolute(rel)
          ? value
          : paths.join(to, rel)
      }
      for (const id of ids) {
        if (connectionId) {
          const row = db
            .prepare("SELECT remote_cwd FROM sessions WHERE id=? AND connection_id=? AND remote_project_path=?")
            .get(id, connectionId, from) as { remote_cwd: string | null } | undefined
          if (!row) return conflict()
          const cwd = row.remote_cwd ? rebase(row.remote_cwd) : to
          db.prepare("UPDATE sessions SET remote_project_path=?,remote_cwd=? WHERE id=?").run(
            to,
            cwd === to || cwd.startsWith(to + "/") ? cwd : to,
            id,
          )
        } else {
          if (
            !db
              .prepare(
                "UPDATE sessions SET workspace=?,session_dir=? WHERE id=? AND workspace=? AND connection_id IS NULL",
              )
              .run(to, join(to, ".dawn", "sessions", id), id, from).changes
          )
            conflict()
        }
        const runs = db
          .prepare("SELECT id,files_read,files_written,files_created FROM runs WHERE session_id=?")
          .all(id) as Array<{
          id: string
          files_read: string | null
          files_written: string | null
          files_created: string | null
        }>
        const moved = (json: string | null) =>
          json === null ? null : JSON.stringify((JSON.parse(json) as string[]).map(rebase))
        for (const row of runs)
          db.prepare("UPDATE runs SET files_read=?,files_written=?,files_created=? WHERE id=?").run(
            moved(row.files_read),
            moved(row.files_written),
            moved(row.files_created),
            row.id,
          )
      }
      db.prepare(
        "UPDATE artifact_executions SET payload=json_set(payload,'$.workspace',?) WHERE json_extract(payload,'$.workspace')=? AND json_extract(payload,'$.sessionId') IN (SELECT value FROM json_each(?))",
      ).run(newScope, oldScope, JSON.stringify(ids))
    })()
  }
}
