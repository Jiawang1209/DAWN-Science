/**
 * 远端连接名单的读写（②-B · R3）。
 *
 * 作者要的形状：*「左边搞一个固定的『远端连接』，可以增加分组，
 * 分组里面是 ssh 的服务器，类似 XTerminal 的那种登陆效果。」*
 *
 * ## 这里**没有口令**
 *
 * 只有主机、端口、用户名、私钥路径、分组——那些不是秘密，而且**必须回显**：
 * 看不见自己配了什么等于没配（与两个解释器路径同一条理由）。
 * 口令与私钥 passphrase 进系统钥匙串，由 `CredentialsPort` 管，键是 `ssh:<id>`。
 *
 * 这条不是洁癖：**`models.json` 那次就是把 key 写进了明文文件**。
 * `tests/store/no-secret-columns.test.ts` 现在盯着它。
 *
 * ## 状态不在这里
 *
 * 「连着没有」是**此刻**的事实，不是配置。写进库里的话，
 * 应用崩一次，下次打开就会看到一台「连着」的服务器——而它并没有连着。
 * 状态归 `src/remote/connections.ts` 的管理器，进程内，随进程消失。
 */
import type Database from "better-sqlite3"

export interface ConnectionRecord {
  id: string
  label: string
  /** **缺省 = 没分组**，不是一个叫「未分组」的分组 */
  group?: string
  host: string
  port: number
  username: string
  privateKeyPath?: string
  sortOrder: number
  createdAt: string
  /**
   * **上一次连上是什么时候**（2026-08-19）。
   *
   * 作者：*「远端服务器也需要激活的时候 alive，非 alive 的话，就是显示时间。」*
   *
   * **缺省 = 从没连上过**（且账本里也没有任何会话在它上面干过活——
   * schema v14 用那个事实回填过一次）。不是「零时刻」，
   * 界面据此退回显示「加进来多久了」，但那个决定在界面那一层。
   */
  lastConnectedAt?: string
  /**
   * **这台服务器上的解释器路径**（远程内核，2026-09-03）。本机配的两条在服务器上没有意义——
   * 只配一门是常态，所以缺席不是「都没配」，是「这一门没配」。
   */
  interpreters?: { python?: string; r?: string }
}

interface Row {
  id: string
  label: string
  group_name: string | null
  host: string
  port: number
  username: string
  private_key_path: string | null
  sort_order: number
  created_at: string
  last_connected_at: string | null
  python_path: string | null
  r_path: string | null
}

const toRecord = (r: Row): ConnectionRecord => ({
  id: r.id,
  label: r.label,
  // **只在真有值时给这个字段**：null 与空串都读作「没分组」
  ...(r.group_name ? { group: r.group_name } : {}),
  host: r.host,
  port: r.port,
  username: r.username,
  ...(r.private_key_path ? { privateKeyPath: r.private_key_path } : {}),
  sortOrder: r.sort_order,
  createdAt: r.created_at,
  // **只在真有值时给这个字段**：缺席的意思是「从没连上过」，不是零时刻
  ...(r.last_connected_at ? { lastConnectedAt: r.last_connected_at } : {}),
  ...(r.python_path || r.r_path
    ? { interpreters: { ...(r.python_path ? { python: r.python_path } : {}), ...(r.r_path ? { r: r.r_path } : {}) } }
    : {}),
})

export class ConnectionStore {
  constructor(private readonly db: Database.Database) {}

  /** 全部，**按分组再按次序**——同一分组的挨在一起，界面才不用自己重排 */
  list(): ConnectionRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM remote_connections
         ORDER BY (group_name IS NULL) DESC, group_name ASC, sort_order ASC`,
      )
      .all() as Row[]
    return rows.map(toRecord)
  }

  // Archived sessions can be reopened and still refer to this server's project paths.
  hasSessions(id: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM sessions WHERE connection_id = ? LIMIT 1").get(id)
  }

  projects(id: string) {
    const rows = this.db.prepare("SELECT path, name, description FROM remote_projects WHERE connection_id = ? ORDER BY rowid").all(id) as
      { path: string; name: string | null; description: string | null }[]
    return rows.map(({ path, name, description }) => ({ path, ...(name ? { name } : {}), ...(description ? { description } : {}) }))
  }

  rememberProject(id: string, path: string) {
    this.db.prepare("INSERT OR IGNORE INTO remote_projects (connection_id, path) VALUES (?, ?)").run(id, path)
  }

  hasProject(id: string, path: string) {
    return !!this.db.prepare("SELECT 1 FROM remote_projects WHERE connection_id = ? AND path = ?").get(id, path)
  }

  updateProject(id: string, path: string, name: string, description: string) {
    this.db.prepare("UPDATE remote_projects SET name = ?, description = ? WHERE connection_id = ? AND path = ?")
      .run(name, description || null, id, path)
  }

  // Filing a conversation never changes its working directory or touches server files.
  assignProject(id: string, sessionId: string, path: string | null, expected: string | null) {
    return this.db.transaction(() => {
      const result = this.db.prepare(`UPDATE sessions SET remote_project_path = ?
        WHERE connection_id = ? AND id = ? AND remote_project_path IS ?`).run(path, id, sessionId, expected)
      if (path && result.changes) this.rememberProject(id, path)
      return result.changes > 0
    })()
  }

  projectSessions(id: string, path: string) {
    return this.db.prepare("SELECT id FROM sessions WHERE connection_id = ? AND remote_project_path = ?")
      .all(id, path) as { id: string }[]
  }

  removeProject(id: string, path: string) {
    this.db.transaction(() => {
      this.db.prepare("UPDATE sessions SET remote_project_path = NULL WHERE connection_id = ? AND remote_project_path = ?").run(id, path)
      this.db.prepare("DELETE FROM remote_projects WHERE connection_id = ? AND path = ?").run(id, path)
    })()
  }

  get(id: string): ConnectionRecord | undefined {
    const row = this.db.prepare(`SELECT * FROM remote_connections WHERE id = ?`).get(id) as
      | Row
      | undefined
    return row ? toRecord(row) : undefined
  }

  insert(rec: ConnectionRecord): void {
    this.db
      .prepare(
        `INSERT INTO remote_connections
           (id, label, group_name, host, port, username, private_key_path, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        rec.id,
        rec.label,
        rec.group ?? null,
        rec.host,
        rec.port,
        rec.username,
        rec.privateKeyPath ?? null,
        rec.sortOrder,
        rec.createdAt,
      )
  }

  /**
   * 覆盖式更新。**改完之后那条记录就是传进来的样子**——
   * 「不传的字段保持原样」那种半更新语义，会让「清掉私钥路径」无从表达。
   *
   * **例外：`interpreters` 与 `lastConnectedAt` 这里不动**（远程内核，2026-09-03）。
   * 它们不是连接信息，各有自己的写入口（`setInterpreter` / `记下连上`）；
   * 传进来也会被忽略——别指望靠这里改它们。
   */
  update(rec: ConnectionRecord): void {
    const r = this.db
      .prepare(
        `UPDATE remote_connections
            SET label = ?, group_name = ?, host = ?, port = ?, username = ?,
                private_key_path = ?, sort_order = ?
          WHERE id = ?`,
      )
      .run(
        rec.label,
        rec.group ?? null,
        rec.host,
        rec.port,
        rec.username,
        rec.privateKeyPath ?? null,
        rec.sortOrder,
        rec.id,
      )
    // **改不到就出声**：静默的 0 行更新会让界面显示「已保存」，而库里什么都没变
    if (r.changes === 0) throw new Error(`没有这台服务器：${rec.id}`)
  }

  /**
   * **刚连上了。** 盖一个时间戳，供侧栏那一行在没连着时显示「上次是多久前」。
   *
   * 每一次连上都盖——包括「开一段远端对话」顺手连的那次
   * （`造远端参数` 走的也是同一个管理器）。**盖在状态变成 `ready` 的那一刻**，
   * 而不是「按下连接按钮」的那一刻：按了没连上不算连上过。
   */
  记下连上(id: string, iso: string): void {
    this.db.prepare(`UPDATE remote_connections SET last_connected_at = ? WHERE id = ?`).run(iso, id)
  }

  /** 设这台服务器某门语言的解释器路径。**`null` = 清除**。`update()` 故意不碰这两列——它改的是连接信息 */
  setInterpreter(id: string, language: "python" | "R", path: string | null): void {
    const col = language === "python" ? "python_path" : "r_path"
    const r = this.db.prepare(`UPDATE remote_connections SET ${col} = ? WHERE id = ?`).run(path, id)
    if (r.changes === 0) throw new Error(`没有这台服务器：${id}`)
  }

  remove(id: string): void {
    this.db.prepare(`DELETE FROM remote_connections WHERE id = ?`).run(id)
  }

  /** 下一个排序号。**同分组内接着排** */
  nextSortOrder(group: string | undefined): number {
    const row = this.db
      .prepare(
        `SELECT MAX(sort_order) AS m FROM remote_connections
          WHERE (group_name IS ?) OR (group_name = ?)`,
      )
      .get(group ?? null, group ?? "") as { m: number | null }
    return (row.m ?? 0) + 1
  }
}
