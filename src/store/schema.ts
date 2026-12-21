/**
 * SQLite 表结构与迁移。
 *
 * 选 SQLite 而非 JSONL：pi-crew 为 JSONL 付出了跨进程锁、手写轮转、流式读、
 * 增量读器、序列号缓存、以及用 worker 线程绕开一个疑似 event-loop 竞态共六项工程代价，
 * 而本项目自带 Electron 运行时、可以携带需编译的原生依赖，用 WAL 后这六项全部不存在。
 * 见规格 7.32。
 *
 * **纪律（自 ①-A 沿用）**：CHECK 约束是第二道防线。应用层的 TypeScript 联合类型
 * 与 zod schema 只在各自的边界有效，挡不住迁移脚本或将来其它写入方直接写库。
 * v2 把协议层 `superRefine` 的三条约束在数据库层各配了一道 CHECK——
 * 同一条规则，两处独立强制。
 */
import type Database from "better-sqlite3"

export const SCHEMA_VERSION = 23

function currentVersion(db: Database.Database): number {
  const has = db
    .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='schema_meta'`)
    .get()
  if (!has) return 0
  const row = db.prepare(`SELECT value FROM schema_meta WHERE key='version'`).get() as
    | { value: string }
    | undefined
  return row ? Number(row.value) : 0
}

function hasColumn(db: Database.Database, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  return cols.some((c) => c.name === column)
}

export function migrate(db: Database.Database): void {
  db.pragma("journal_mode = WAL")
  db.pragma("foreign_keys = ON")
  // **整个迁移一个事务**（2026-08-23 审查抓的）：v? 那一步先建 `_new` 表再换名，中途崩了下次会撞 `already exists`，应用永远起不来
  db.transaction(() => 迁移步骤(db))()
}

function 迁移步骤(db: Database.Database): void {
  const from = currentVersion(db)

  // ── v1：会话表 ────────────────────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id          TEXT PRIMARY KEY,
      agent_id    TEXT NOT NULL,
      workspace   TEXT NOT NULL,
      session_dir TEXT NOT NULL,
      state       TEXT NOT NULL CHECK (state IN ('starting','alive','exited')),
      pid         INTEGER,
      exit_code   INTEGER,
      created_at  TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_state ON sessions(state);
  `)

  // ── v2：项目 / Run / 溯源 ──────────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      -- 一个文件夹只能对应一个项目：再次打开同一目录应命中同一项目，
      -- 而不是每次都新建一个，那会让历史被切成碎片
      workspace  TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS runs (
      id            TEXT PRIMARY KEY,
      project_id    TEXT NOT NULL REFERENCES projects(id),
      session_id    TEXT NOT NULL,
      parent_run_id TEXT REFERENCES runs(id),
      origin        TEXT NOT NULL CHECK (origin IN ('user','agent','system')),
      -- 开放字符串：①-B 只有 agent_turn，②-A 会加 execute_r / execute_py
      request_type  TEXT NOT NULL,
      status        TEXT NOT NULL CHECK (status IN ('running','completed','failed','cancelled')),
      started_at    TEXT NOT NULL,
      finished_at   TEXT,
      terminal_reason TEXT,
      has_error     INTEGER NOT NULL CHECK (has_error IN (0,1)),
      artifact_count INTEGER,

      -- 这一次调用改了/读了哪些文件（JSON 数组）。**不变式 5 的物理载体**。
      -- NULL = **不知道**（非 git 仓库、只读工具、快照失败），
      -- 与「空数组」（确认没改任何文件）是两回事——把"不知道"写成"没有"就是编造
      files_written TEXT,
      files_read    TEXT,
      -- 可能混入作者自己的改动。与 agent 共用工作目录时无法区分谁改的
      may_include_user_edits INTEGER CHECK (may_include_user_edits IN (0,1)),

      -- 退出码是**结构化字段，不是日志文本里的一行**。
      -- 冻结点八项之一：阶段 ④ 要回答「测试过没过」，它必须能直接读，
      -- 不能靠解析输出。NULL = 尚未结束或该类 Run 没有退出码概念
      exit_code     INTEGER,

      -- 成本。cost_visible 为 NULL 表示「尚未记录」，与「不可见」是两回事
      cost_visible           INTEGER CHECK (cost_visible IN (0,1)),
      cost_input_tokens      INTEGER,
      cost_output_tokens     INTEGER,
      cost_cache_read_tokens INTEGER,
      cost_total_usd         REAL,
      cost_invisible_reason  TEXT,

      -- 这一轮**实际是谁答的**（形如 deepseek/deepseek-v4-flash，S21，2026-08-16）。
      -- 取自 provider 回执，不是我们设的那个：中途换过模型时两者不一样，
      -- 而账要算在真答的那个头上。NULL = **不知道**（老数据、或回执里没有），
      -- 与「某个模型」不是一回事——「用量」那一屏把它单列成「未记录」
      model         TEXT,

      -- 进行中不得有结束时间；已结束必须有。自相矛盾的记录在这里就被拒
      CHECK (
        (status = 'running'  AND finished_at IS NULL) OR
        (status <> 'running' AND finished_at IS NOT NULL)
      ),

      -- 「不可见」与「零」必须是两种东西（协议层 CostSchema 的同一条约束）。
      -- 不可见时不得有金额，可见时必须有——否则 UI 会把「拿不到」显示成「免费」
      CHECK (
        cost_visible IS NULL OR
        (cost_visible = 1 AND cost_total_usd IS NOT NULL AND cost_invisible_reason IS NULL) OR
        (cost_visible = 0 AND cost_total_usd IS NULL     AND cost_invisible_reason IS NOT NULL)
      )
    );
    CREATE INDEX IF NOT EXISTS idx_runs_project  ON runs(project_id, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_runs_session  ON runs(session_id);
    CREATE INDEX IF NOT EXISTS idx_runs_status   ON runs(status);

    CREATE TABLE IF NOT EXISTS provenance (
      resource_id             TEXT PRIMARY KEY,
      producing_run_id        TEXT REFERENCES runs(id),
      environment_snapshot_id TEXT,
      source_path             TEXT,
      provenance_complete     INTEGER NOT NULL CHECK (provenance_complete IN (0,1)),
      incomplete_reason       TEXT,

      -- 溯源链不完整必须写明原因——不隐藏、不留白（规格 7.33）。
      -- 与协议层 ProvenanceLinkSchema 的 superRefine 是同一条规则，两处独立强制
      CHECK (provenance_complete = 1 OR incomplete_reason IS NOT NULL),
      CHECK (provenance_complete = 0 OR incomplete_reason IS NULL)
    );
  `)

  // 从 v1 升级：sessions 补 project_id。
  // **老数据的 project_id 留空**——它们产生时还没有项目概念，
  // 编一个归属等于伪造事实（不变式 5）。
  if (!hasColumn(db, "sessions", "project_id")) {
    db.exec(`ALTER TABLE sessions ADD COLUMN project_id TEXT REFERENCES projects(id)`)
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_id)`)

  // 从 v2 升级：runs 补 exit_code。
  // **老数据留 NULL**——它们产生时没记退出码，补一个等于伪造事实（不变式 5）。
  // NULL 的含义是「不知道」，而「不知道」与「成功退出」必须是两种东西
  if (!hasColumn(db, "runs", "exit_code")) {
    db.exec(`ALTER TABLE runs ADD COLUMN exit_code INTEGER`)
  }

  // 从 v3 升级：runs 补文件事实三列。
  // **老数据留 NULL** —— 它们产生时没记，补一个空数组等于宣称"确认没改文件"
  /**
   * 从 R5 之前升级：runs 补**这次运行是在什么环境里跑的**（②-B · R5，2026-08-13）。
   *
   * 此前环境快照只挂在溯源链上（资源 → 产出它的 run → 环境），
   * **Run 自己指不到自己的环境**——于是 ②-B 那条判据
   * 「两次运行都留下可查的 Run 记录，**且记录里有环境快照**」
   * 连内核运行都不成立，不只是远端。
   *
   * **老数据留 NULL**，与 `files_written` 同一条口径：
   * 它们产生时没记，补一个上去就是拿今天的环境冒充当时的（不变式 5）。
   * NULL 读作**不知道**，不读作「没有环境」。
   */
  if (!hasColumn(db, "runs", "environment_snapshot_id")) {
    db.exec(
      `ALTER TABLE runs ADD COLUMN environment_snapshot_id TEXT REFERENCES environment_snapshots(id)`,
    )
  }

  /**
   * 这一轮是谁答的（S21，2026-08-16）。
   *
   * **老数据留 NULL**，与上面那条同一口径：它们产生时没记这件事，
   * 拿会话「现在」用的模型补上去，就是用今天的事实冒充当时的（不变式 5）。
   * 「用量」那一屏据此把它们单列成「未记录」，而不是摊进某个模型里。
   */
  if (!hasColumn(db, "runs", "model")) {
    db.exec(`ALTER TABLE runs ADD COLUMN model TEXT`)
  }

  if (!hasColumn(db, "runs", "files_written")) {
    db.exec(`ALTER TABLE runs ADD COLUMN files_written TEXT`)
    db.exec(`ALTER TABLE runs ADD COLUMN files_read TEXT`)
    db.exec(`ALTER TABLE runs ADD COLUMN may_include_user_edits INTEGER`)
  }

  /**
   * 从 v4 升级：sessions 补 `cli_thread_id`（①-C · C3/C4）。
   *
   * **codex 的会话续接凭据。** 它一轮一个进程，多轮全靠
   * `codex exec resume <thread_id>`——**丢了等于会话断了**，
   * 所以它是会话记录，不是内存状态。
   *
   * **老数据留 NULL**：它们产生时还没有这个概念，编一个等于伪造事实。
   * NULL 的含义是「这个会话没有可续接的线程」，claude 会话恒为 NULL（它用不上）。
   */
  if (!hasColumn(db, "sessions", "cli_thread_id")) {
    db.exec(`ALTER TABLE sessions ADD COLUMN cli_thread_id TEXT`)
  }

  /**
   * ACP 的会话续接（A3，2026-08-16）。**两列，缺一不可。**
   *
   * - `acp_session_id`：对面那边的会话 id。重开应用后靠它 `session/load`。
   * - `acp_fingerprint`：**当时是用什么命令起的**（命令 + 参数 + 工作目录）。
   *
   * ## 为什么必须有指纹
   *
   * 人随时会改配置里的 `command`（换个适配器、换个版本）。
   * 拿旧的 session id 去 load 一个**不同的 agent**，轻则报错，
   * 重则接上一段风马牛不相及的历史——**而那种错没有任何提示**。
   * 指纹对不上就重新开一段，并说清楚为什么。
   *
   * **老数据留 NULL**：它们产生时还没有这个概念（不变式 5：不编造）。
   */
  if (!hasColumn(db, "sessions", "acp_session_id")) {
    db.exec(`ALTER TABLE sessions ADD COLUMN acp_session_id TEXT`)
    db.exec(`ALTER TABLE sessions ADD COLUMN acp_fingerprint TEXT`)
  }

  /**
   * 会话标题（2026-08-10）。
   *
   * 作者当天的话：*「我的会话，会话的 ID 怎么都是一个呢？我很难辨别具体是哪个会话了。」*
   * 侧栏此前只画 `agentId`——**同一个 agent 建出来的会话长得一模一样**。
   *
   * **老记录留 NULL，界面显示「新会话」**。编一个标题等于伪造事实：
   * 那些会话产生时没有这个概念，我们不知道它们讲的是什么。
   */
  if (!hasColumn(db, "sessions", "title")) {
    db.exec(`ALTER TABLE sessions ADD COLUMN title TEXT`)
  }

  /**
   * 会话的置顶与排序（2026-08-10）。
   *
   * 作者：*「要模仿一下 codex app 或者 claude app，就是可以置顶，
   * 可以挪动对话的顺序，可以重命名，可以删除。」*
   *
   * ## 为什么每一条都有显式的 `sort_order`
   *
   * 「手动排过的按手动来，没排过的按创建时间来」听着自然，实现起来是笔烂账：
   * 两种序混在一个列表里，**插入一条新的该放哪**没有确定答案，
   * 而人一旦挪过一次，剩下那些「还没排过的」会开始漂。
   *
   * 所以**建的时候就给一个位置**（比当前最大的再大一档，新的在最上面），
   * 之后只有人挪它才会变。列表永远是一种序，没有例外分支。
   *
   * `pinned` 只是分组，不是另一种序：置顶的和没置顶的**各自按 `sort_order` 排**。
   */
  if (!hasColumn(db, "sessions", "pinned")) {
    db.exec(`ALTER TABLE sessions ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0`)
  }
  /**
   * **v9（2026-08-11）：项目分「你打开的」与「临时的」。**
   *
   * 作者：*「会话其实更倾向于，没有设置工作路径的、或者没有设置项目的临时会话。」*
   *
   * 一个临时会话仍然要有工作区——agent 得在某处读写、跑命令，而且
   * **作者选的是「每个临时会话一个独立目录」**。所以它照旧是一条项目记录，
   * 只是打上标记：界面据此把它放在上面那一列（「会话」），
   * 而不是下面那一列（「项目」）。
   *
   * **不靠工作区路径前缀去猜**：那是推断，改一次目录名就全错了，
   * 而且没有任何迹象。显式一列，贵不了什么。
   */
  if (!hasColumn(db, "projects", "temporary")) {
    db.exec(`ALTER TABLE projects ADD COLUMN temporary INTEGER NOT NULL DEFAULT 0`)
  }

  if (!hasColumn(db, "sessions", "sort_order")) {
    db.exec(`ALTER TABLE sessions ADD COLUMN sort_order INTEGER`)
    /**
     * **老数据按创建时间回填**，而不是留 NULL。
     * 留 NULL 就等于把上面那笔烂账原样搬进来。
     */
    db.exec(`
      UPDATE sessions SET sort_order = (
        SELECT COUNT(*) FROM sessions AS s2 WHERE s2.created_at <= sessions.created_at
      ) WHERE sort_order IS NULL
    `)
  }

  /**
   * 环境快照（②-B · S17，2026-08-10）。
   *
   * `provenance.environment_snapshot_id` **早就有这一列，却没有它指向的表**——
   * 一个悬空的外键比没有更糟：它看起来是有出处的。
   *
   * ## 为什么主键是内容指纹
   *
   * 同一个环境反复开会话应当**指向同一行**。用自增 id 的话，一天下来
   * 躺着几十份逐字节相同的 JSON，而「这两次运行的环境一样吗」
   * 还得靠比对内容来回答——**而那正是主键该替我们回答的**。
   *
   * ## `payload` 入库即冻结
   *
   * 学自 Rho 的 admission snapshot：**不得回头探测当前库**。
   * 比对只解析这一列里那份不可变 JSON，永不重新去问解释器。
   * `captured_at` 只是「第一次见到这个环境是什么时候」，
   * **不参与指纹**（§3.6：摘要必须确定性且排除时间戳）。
   */
  db.exec(`
    CREATE TABLE IF NOT EXISTS environment_snapshots (
      id          TEXT PRIMARY KEY,
      kind        TEXT NOT NULL CHECK (kind IN ('kernel','shell')),
      language    TEXT,
      captured_at TEXT NOT NULL,
      payload     TEXT NOT NULL
    );
  `)

  /**
   * 从 R5 之前升级：这张表原来是 `language TEXT NOT NULL`，没有 `kind`（2026-08-13）。
   *
   * **shell 快照没有语言**——一台机器不是 Python 也不是 R。所以那条 NOT NULL
   * 必须放宽，而 SQLite 放宽约束只能重建表（`ALTER TABLE` 改不了）。
   *
   * 老行一律补成 `kernel`：**这个默认值是可证的，不是猜的**——
   * R5 之前这张表里只可能有内核快照。`compareEnvironments` 读老行时
   * 用的是同一条理由，两处必须一致，否则同一行会被两处读成两种东西。
   *
   * **id 一个字节都不动**：它是内容指纹，也是 Run 指过来的那个引用。
   * 重建表是为了放宽一条约束，不是重新计算证据。
   */
  if (!hasColumn(db, "environment_snapshots", "kind")) {
    const n = (
      db.prepare(`SELECT COUNT(*) AS n FROM environment_snapshots`).get() as { n: number }
    ).n
    db.exec(`
      CREATE TABLE environment_snapshots_new (
        id          TEXT PRIMARY KEY,
        kind        TEXT NOT NULL CHECK (kind IN ('kernel','shell')),
        language    TEXT,
        captured_at TEXT NOT NULL,
        payload     TEXT NOT NULL
      );
      INSERT INTO environment_snapshots_new (id, kind, language, captured_at, payload)
        SELECT id, 'kernel', language, captured_at, payload FROM environment_snapshots;
      DROP TABLE environment_snapshots;
      ALTER TABLE environment_snapshots_new RENAME TO environment_snapshots;
    `)
    // 迁移是事实，应当可见——静默升级会让「这些 kind 哪来的」无从追溯
    if (n > 0) console.log(`[store] 环境快照表升级：${n} 份老快照标记为 kernel`)
  }

  /**
   * 应用级设置（②-A 后续，2026-08-10）。
   *
   * 目前只装两样：**Python 与 R 的解释器路径**。
   *
   * ## 为什么不放 `providers.yaml`
   *
   * 那个文件是**用户手写的**，而且第一行就承诺「DAWN 不会覆盖它」。
   * 界面里改的东西写进一个我们承诺不碰的文件，是自相矛盾。
   *
   * ## 为什么不走凭证那条（safeStorage）
   *
   * **路径不是密钥。** 凭证那条有两条显示纪律（绝不回显、如实告知加密状态），
   * 而路径恰恰**必须回显**——看不见自己配了什么，等于没配。
   */
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `)

  /**
   * **v10（2026-08-11）：远端连接名单**（②-B · R3）。
   *
   * 作者要的形状：*「左边搞一个固定的『远端连接』，可以增加分组，
   * 分组里面是 ssh 的服务器，类似 XTerminal 的那种登陆效果。」*
   *
   * ## 这张表里**没有口令**，而且不能有
   *
   * 只有主机、端口、用户名、私钥路径、分组——那些不是秘密。
   * 口令与私钥 passphrase 进系统钥匙串（`ssh:<id>`），与模型 key 同一套。
   * **这是 `models.json` 那次的直接延伸**：明文落盘的密钥等于没有密钥。
   * `tests/store/no-secret-columns.test.ts` 盯着这一条——
   * 可判定的规则配扫描测试，不靠记性（准入规则 2）。
   *
   * ## 分组是一列字符串，不是一张表
   *
   * 它只是个标签。做成表就要处理「空分组」——而空分组不该存在：
   * 最后一台移走了，那个分组也就没有了，留着只是一排空壳。
   */
  db.exec(`
    CREATE TABLE IF NOT EXISTS remote_connections (
      id               TEXT PRIMARY KEY,
      label            TEXT NOT NULL,
      group_name       TEXT,
      host             TEXT NOT NULL,
      port             INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
      username         TEXT NOT NULL,
      private_key_path TEXT,
      sort_order       INTEGER NOT NULL,
      created_at       TEXT NOT NULL
    );
  `)

  /**
   * **v11（2026-08-11）：会话可以长在一台远端服务器上**（②-B · R4′）。
   *
   * `remote_cwd` 是**此刻**的当前目录，随模型 `cd` 变。落库的理由不是持久化
   * （会话本来就活不过重启），而是**列表要显示它**：侧栏那一行的副行写的就是它。
   */
  if (!hasColumn(db, "sessions", "connection_id")) {
    db.exec(`ALTER TABLE sessions ADD COLUMN connection_id TEXT`)
    db.exec(`ALTER TABLE sessions ADD COLUMN remote_cwd TEXT`)
  }

  /**
   * **归档（2026-08-22，学自 dsh-archive-manager）：藏，不是删。**
   * `archived_at` 非空 = 归档了：项目列表不列它，`sort_order` / `pinned` 原样留着——
   * 取消归档时它回到原来的位置。没有「归档目录」，不搬文件。
   */
  if (!hasColumn(db, "sessions", "archived_at")) {
    db.exec(`ALTER TABLE sessions ADD COLUMN archived_at TEXT`)
  }

  /**
   * **v12（2026-08-12）：任务**——把项目 / 项目下的会话 / 临时会话收成一样东西。
   *
   * 作者：*「改成 workbuddy 的新建任务……可以在任务的对话框里面设置工作路径。
   * 如果在任务里面不设置任何工作目录的话，那么其实就是我们的普通对话。」*
   *
   * ## 现在有三样东西表达同一件事
   *
   * 项目、项目下的会话、临时会话——**它们的区别只有一个：工作路径是谁给的**。
   * 收成一条之后：**任务 = 一段对话 + 一个可选的工作路径**。
   *
   * ## `workspace` 可空，而且空得有意义
   *
   * **空 = 这是一段普通对话**（服务端仍会给一个 scratch 目录，
   * 但那是实现细节，不进界面）。
   * **不要拿空串表示「没设」**——空串会被读成「设了一个空路径」，
   * 那是本项目反复强调的那条：**缺失不等于相同，缺失也不等于支持**。
   *
   * ## 老数据一条都不动
   *
   * `projects` / `sessions` 原样留着——**账本挂在上面**（`runs.project_id`）。
   * 迁移只是**照着它们生成任务**：每段会话变成一个任务，
   * 把它所在项目的 workspace 抄过来。删老表是 T4 的事，而且大概率不删。
   */
  db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id            TEXT PRIMARY KEY,
      title         TEXT,
      -- NULL = 没设工作目录 = 普通对话。**不用空串**
      workspace     TEXT,
      -- 远端任务：活儿在哪台机器上（②-B · R3）。NULL = 本地
      connection_id TEXT,
      -- 这个任务是从哪段老会话迁过来的。**只为迁移可追溯**，新任务为 NULL
      from_session  TEXT,
      pinned        INTEGER NOT NULL DEFAULT 0,
      sort_order    INTEGER NOT NULL,
      created_at    TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_order ON tasks(pinned DESC, sort_order DESC);
  `)

  /**
   * **加列要排在迁移前面**（2026-08-13 调的顺序）。
   *
   * 它原本排在下面那条迁移之后——而迁移的幂等判据现在要读 `session_id`
   * （否则 `createTask` 建的任务每次启动都会被再插一条）。
   * 排在后面的话，第一次升级会当场 `no such column`。
   *
   * **列的存在是迁移的前提，不是迁移的结果。**
   */
  if (!hasColumn(db, "tasks", "session_id")) {
    db.exec(`ALTER TABLE tasks ADD COLUMN session_id TEXT`)
  }

  /**
   * **把已有的会话迁成任务**（幂等：`from_session` 撞了就不再插）。
   *
   * 判据（写进计划的那条）：**升级一个装着老数据的库，
   * 老会话仍然打得开、账本一条不少**。所以这里只**新增**，一个字都不改。
   *
   * `workspace` 取会话自己的那个——它已经是「这段对话在哪儿干活」的准确答案
   * （临时会话是自己的 scratch 目录，项目会话是项目目录），
   * **比再去查一次项目更直接，也不会因为项目被改名而错**。
   */
  const 待迁 = db
    .prepare(
      `SELECT s.id, s.title, s.workspace, s.connection_id, s.pinned, s.sort_order, s.created_at,
              p.temporary AS tmp
         FROM sessions s
         LEFT JOIN projects p ON p.id = s.project_id
        WHERE NOT EXISTS (
                SELECT 1 FROM tasks t
                 WHERE t.from_session = s.id OR t.session_id = s.id)`,
    )
    .all() as {
    id: string
    title: string | null
    workspace: string
    connection_id: string | null
    pinned: number
    sort_order: number | null
    created_at: string
    tmp: number | null
  }[]

  if (待迁.length > 0) {
    const 插 = db.prepare(
      `INSERT INTO tasks (id, title, workspace, connection_id, from_session, session_id, pinned, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const 批 = db.transaction((行: typeof 待迁) => {
      for (const r of 行) {
        /**
         * **临时会话迁过来时不带工作路径。**
         *
         * 它的目录是我们分配的 scratch，**不是用户选的**——
         * 按新模型那正是「普通对话」。带上它会让界面显示一个
         * 用户从没见过、也不关心的路径。
         */
        const ws = r.tmp ? null : r.workspace
        插.run(
          `task-${r.id}`,
          r.title,
          ws,
          r.connection_id,
          r.id,
          // **`session_id` 与 `from_session` 同时写**（2026-08-13 修）
          r.id,
          r.pinned,
          r.sort_order ?? 0,
          r.created_at,
        )
      }
    })
    批(待迁)
    // 迁移是事实，应当可见——静默升级会让「这些任务哪来的」无从追溯
    console.error(`[store] 已把 ${待迁.length} 段会话迁成任务（老记录一条都没动）`)
  }

  /**
   * **v13（2026-08-12）：任务记住它是哪段会话**（T3 的前置）。
   *
   * 任务要能点开，就得知道点开的是什么。**与 `from_session` 分开**：
   * 那一列记的是「这个任务是从哪段老会话迁过来的」（只为迁移可追溯），
   * 而这一列记的是「它现在跑的是哪段」——**两件事，将来会分岔**
   * （比如清掉会话重开一段，`from_session` 不该跟着变）。
   *
   * 迁移过来的任务：两者一开始是同一个值，所以直接回填。
   */
  /**
   * **先收影子，再回填**（2026-08-13 补，顺序不能反）。
   *
   * 上面那条迁移在幂等判据修好之前，已经给一部分**由 `createTask` 建出来的
   * 会话**额外插过一条任务：那条只有 `from_session`，而真的那条只有
   * `session_id`，两者指着同一段对话。
   *
   * 光做下面那句回填的话，两条都会拿到同一个 `session_id`——
   * **于是「点不进去」变成了「侧栏上同一段对话出现两行」**。
   * 后者未必更好：作者删掉一条，另一条还在，看起来像是删不掉。
   * （作者真实的库里正有两段是这样，dry run 当场量出来的。）
   *
   * 删的判据很窄：**它有 `from_session`，而那段会话已经被另一条任务
   * 用 `session_id` 认领了**。也就是说它是一条影子记录，
   * 不是任何一段对话的唯一入口。
   *
   * **会话本身一个字都不动**——删的只是任务表里那条多出来的行。
   */
  const 影子 = db
    .prepare(
      `SELECT COUNT(*) c FROM tasks a
        WHERE a.from_session IS NOT NULL
          AND EXISTS (SELECT 1 FROM tasks b
                       WHERE b.id <> a.id AND b.session_id = a.from_session)`,
    )
    .get() as { c: number }
  if (影子.c > 0) {
    db.exec(
      `DELETE FROM tasks WHERE id IN (
         SELECT a.id FROM tasks a
          WHERE a.from_session IS NOT NULL
            AND EXISTS (SELECT 1 FROM tasks b
                         WHERE b.id <> a.id AND b.session_id = a.from_session))`,
    )
    // **删了东西就要出声**（规格 7.5）：静默清理会让「我的任务怎么少了」无从追溯
    console.error(`[store] 清掉了 ${影子.c} 条重复的任务记录（同一段对话被记了两次，会话本身没动）`)
  }

  /**
   * **每次启动都补一遍，不只在加列那一次**（2026-08-13 修，作者报的：
   * *「会话里面有几个……我点不进去。」*）。
   *
   * 上一版这句话写在 `if (!hasColumn(...))` 里面——**只在列刚加出来那一次跑**。
   * 而上面那条「会话迁成任务」的迁移**每次启动都会跑**，且它只写
   * `from_session` 不写 `session_id`。两者一凑：
   * **列加过之后再迁进来的任务，`session_id` 永远是 NULL。**
   *
   * 那种任务在侧栏上长得和别的一样，点下去却只弹一句提示——
   * 作者数出来是五条。它们的 `from_session` 指的会话**全都还在**，
   * 也就是说这些对话一直是好的，只是任务这一侧断了那根线。
   *
   * 放在 `if` 外面、且用 `from_session IS NOT NULL` 兜住：
   * **它是一句修复，不是一次升级**——每次启动都该有效。
   */
  db.exec(
    `UPDATE tasks SET session_id = from_session
      WHERE session_id IS NULL AND from_session IS NOT NULL`,
  )

  /**
   * **v14（2026-08-19）：这台服务器上一次连上是什么时候。**
   *
   * 作者：*「远端服务器也需要激活的时候 alive，非 alive 的话，就是显示时间。」*
   *
   * 会话那一列的时间是从账本反推的（`runs` 里本来就记着每一次动作）。
   * **连接没有账本**——「连上过」这件事此前哪儿都没留痕，所以得新加一列。
   *
   * ## 但新列不必是空的：**它能从已有的事实回填**
   *
   * 一段会话跑在这台服务器上、且账本上记着它在 T 时刻干了活，
   * 那么 **T 时刻我们必然连着这台机器**。这不是猜，是推论——
   * 所以下面那句回填写的是事实，不是编造的默认值。
   *
   * 不回填的话，作者现有的每一台服务器都会显示「加进来多久了」，
   * 而那个数与「上次用它是什么时候」可以差上好几周——
   * **一个看起来很确定的错数，比留白更坏。**
   *
   * `WHERE last_connected_at IS NULL`：**只补空的**。真连过一次之后
   * 那一列是准的，不该被这句推论覆盖回去。
   */
  if (!hasColumn(db, "remote_connections", "last_connected_at")) {
    db.exec(`ALTER TABLE remote_connections ADD COLUMN last_connected_at TEXT`)
  }
  db.exec(
    `UPDATE remote_connections SET last_connected_at = (
       SELECT MAX(COALESCE(r.finished_at, r.started_at))
         FROM runs r JOIN sessions s ON s.id = r.session_id
        WHERE s.connection_id = remote_connections.id
     )
     WHERE last_connected_at IS NULL`,
  )

  /**
   * **每台服务器各配一份解释器路径**（远程内核，2026-09-03）。本机的路径在服务器上没有意义；
   * 只配一门是常态，所以两列都可空。路径不是秘密，回显是必须的（与本机两条同一理由）。
   */
  // 两列各自守：两条 ALTER 之间崩一次，只守第一列的话第二列就永远补不上了
  if (!hasColumn(db, "remote_connections", "python_path")) {
    db.exec(`ALTER TABLE remote_connections ADD COLUMN python_path TEXT`)
  }
  if (!hasColumn(db, "remote_connections", "r_path")) {
    db.exec(`ALTER TABLE remote_connections ADD COLUMN r_path TEXT`)
  }

  /**
   * **v15（2026-08-22）：定时任务**（学自 dsh-automation）。两张表：定义与运行。
   * `schedule` 是 JSON（四种计划，见 `schedule/recurrence.ts`）；定义改一次 `revision` +1，
   * 运行记录带着当时的 revision 与任务说明快照——**计划只表达未来意图**，改了定义不动已排队的那次。
   * `occurrence_key` 唯一：同一次到期只造一条记录（at-most-once）。
   */
  db.exec(`
    CREATE TABLE IF NOT EXISTS schedules (
      id            TEXT PRIMARY KEY,
      revision      INTEGER NOT NULL DEFAULT 1,
      name          TEXT NOT NULL,
      prompt        TEXT NOT NULL,
      status        TEXT NOT NULL CHECK (status IN ('active','paused')),
      schedule      TEXT NOT NULL,
      agent_id      TEXT NOT NULL,
      workspace     TEXT,
      connection_id TEXT,
      permission    TEXT NOT NULL,
      created_at    TEXT NOT NULL,
      updated_at    TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS schedule_runs (
      id             TEXT PRIMARY KEY,
      schedule_id    TEXT NOT NULL,
      revision       INTEGER NOT NULL,
      occurrence_key TEXT NOT NULL UNIQUE,
      trigger        TEXT NOT NULL CHECK (trigger IN ('schedule','manual')),
      scheduled_for  TEXT NOT NULL,
      status         TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','skipped','cancelled')),
      prompt         TEXT NOT NULL,
      session_id     TEXT,
      started_at     TEXT,
      finished_at    TEXT,
      summary        TEXT,
      error_code     TEXT,
      error_message  TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_schedule_runs_schedule ON schedule_runs(schedule_id, scheduled_for DESC);
  `)

  /**
   * v16（2026-08-26，产物）：这一次**新建**了哪些文件（JSON 数组，NULL = 不知道），
   * 以及这条 tool_call Run 对应 pi 的 toolCallId——界面靠它把产物挂到对话里的那一轮。
   * 老 run 两列都留 NULL：它们产生时没记这件事（不变式 5：不用今天的事实冒充当时的）。
   *
   * **两列各自判等**（审查修，2026-08-26）：半升级过的库——比如上一次
   * 加列加到一半就崩了——只补缺的那一列，而不是靠一个联合判据整体跳过，
   * 那样会让 `tool_call_id` 永远补不回来。
   */
  if (!hasColumn(db, "runs", "files_created")) {
    db.exec(`ALTER TABLE runs ADD COLUMN files_created TEXT`)
  }
  if (!hasColumn(db, "runs", "tool_call_id")) {
    db.exec(`ALTER TABLE runs ADD COLUMN tool_call_id TEXT`)
  }

  // v17: Bot identities, historical session bindings and durable dispatch/outbox.
  db.exec(`
    CREATE TABLE IF NOT EXISTS bots (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL CHECK (length(trim(name)) > 0),
      role TEXT NOT NULL CHECK (length(trim(role)) > 0),
      instructions TEXT NOT NULL CHECK (length(trim(instructions)) > 0),
      model TEXT CHECK (model IS NULL OR json_valid(model)),
      enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      archived_at TEXT,
      CHECK (archived_at IS NULL OR enabled = 0)
    );
    CREATE TABLE IF NOT EXISTS bot_session_bindings (
      session_id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL REFERENCES bots(id),
      scope_key TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('direct','team')),
      team_id TEXT NOT NULL DEFAULT '',
      owner_session_id TEXT,
      current INTEGER NOT NULL CHECK (current IN (0,1)),
      created_at TEXT NOT NULL,
      CHECK ((kind = 'direct' AND team_id = '') OR
             (kind = 'team' AND length(team_id) > 0 AND owner_session_id IS NOT NULL))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_bot_binding_current
      ON bot_session_bindings(bot_id, scope_key, kind, team_id) WHERE current = 1;
    CREATE INDEX IF NOT EXISTS idx_bot_binding_history ON bot_session_bindings(bot_id, scope_key, created_at);
    CREATE TABLE IF NOT EXISTS bot_dispatches (
      request_id TEXT PRIMARY KEY,
      owner_session_id TEXT NOT NULL,
      bot_id TEXT NOT NULL REFERENCES bots(id),
      scope_key TEXT NOT NULL,
      instruction TEXT NOT NULL CHECK (length(trim(instruction)) > 0),
      status TEXT NOT NULL CHECK (status IN ('pending','dispatched','completed','failed','cancelled')),
      team_id TEXT,
      task_id TEXT,
      member_session_id TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bot_dispatch_owner ON bot_dispatches(owner_session_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_bot_dispatch_task ON bot_dispatches(team_id, task_id);
    CREATE TABLE IF NOT EXISTS bot_results (
      result_id TEXT PRIMARY KEY,
      request_id TEXT REFERENCES bot_dispatches(request_id),
      owner_session_id TEXT NOT NULL,
      bot_id TEXT NOT NULL REFERENCES bots(id),
      team_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      attempt_id TEXT NOT NULL,
      member_session_id TEXT,
      status TEXT NOT NULL CHECK (status IN ('completed','failed','cancelled')),
      summary TEXT NOT NULL,
      artifacts TEXT NOT NULL CHECK (json_valid(artifacts)),
      created_at TEXT NOT NULL,
      delivered_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_bot_results_pending ON bot_results(owner_session_id, created_at) WHERE delivered_at IS NULL;
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS session_previews (
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, path TEXT NOT NULL, payload TEXT NOT NULL,
      PRIMARY KEY(session_id,kind,path)
    );
    CREATE TABLE IF NOT EXISTS artifact_files (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), workspace TEXT NOT NULL, path TEXT NOT NULL, UNIQUE(project_id,workspace,path));
    CREATE TABLE IF NOT EXISTS artifact_versions (id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES artifact_files(id), sha256 TEXT NOT NULL CHECK(length(sha256)=64), bytes INTEGER NOT NULL CHECK(bytes>=0), UNIQUE(file_id,sha256));
    CREATE TABLE IF NOT EXISTS artifact_observations (id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES artifact_files(id), version_id TEXT REFERENCES artifact_versions(id), project_id TEXT NOT NULL REFERENCES projects(id), workspace TEXT NOT NULL, path TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)));
    CREATE INDEX IF NOT EXISTS idx_artifact_observations_scope ON artifact_observations(project_id,workspace,path);
    CREATE INDEX IF NOT EXISTS idx_artifact_observations_execution ON artifact_observations(project_id,json_extract(payload,'$.executionId'));
    CREATE TABLE IF NOT EXISTS artifact_executions (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), payload TEXT NOT NULL CHECK(json_valid(payload)));
    CREATE TABLE IF NOT EXISTS artifact_retention_requests (project_id TEXT NOT NULL REFERENCES projects(id), request_id TEXT NOT NULL, fingerprint TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','ready','failed','interrupted')), result_id TEXT, request_payload TEXT NOT NULL CHECK(json_valid(request_payload)), temp_key TEXT, PRIMARY KEY(project_id,request_id));
    CREATE TABLE IF NOT EXISTS artifact_retained (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), payload TEXT NOT NULL CHECK(json_valid(payload)));
  `)

  if (!hasColumn(db, 'projects', 'description')) db.exec("ALTER TABLE projects ADD COLUMN description TEXT NOT NULL DEFAULT ''")
  if (!hasColumn(db, 'projects', 'favorite')) db.exec('ALTER TABLE projects ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0 CHECK(favorite IN (0,1))')

  // v20: retain the configuration of each queued run. Existing rows deliberately
  // stay NULL; today's definition cannot reconstruct their historical settings.
  if (!hasColumn(db, 'schedule_runs', 'definition_snapshot')) {
    db.exec('ALTER TABLE schedule_runs ADD COLUMN definition_snapshot TEXT CHECK(definition_snapshot IS NULL OR json_valid(definition_snapshot))')
  }

  // v21: display-history retention must never make an occurrence eligible again.
  // Keep claims independent of receipts and definitions, and preserve legacy receipts.
  db.exec(`
    CREATE TABLE IF NOT EXISTS schedule_occurrences (
      occurrence_key TEXT PRIMARY KEY
    );
    INSERT OR IGNORE INTO schedule_occurrences (occurrence_key)
      SELECT occurrence_key FROM schedule_runs;
  `)

  // v22: An explicitly chosen server project survives shell cd and session resume.
  if (!hasColumn(db, 'sessions', 'remote_project_path')) {
    db.exec('ALTER TABLE sessions ADD COLUMN remote_project_path TEXT')
  }

  // v23: keep explicitly selected folders even after the last conversation moves away.
  db.exec(`
    CREATE TABLE IF NOT EXISTS remote_projects (
      connection_id TEXT NOT NULL REFERENCES remote_connections(id) ON DELETE CASCADE,
      path TEXT NOT NULL,
      name TEXT,
      description TEXT,
      PRIMARY KEY (connection_id, path)
    );
  `)
  if (from < 23) db.exec(`
    INSERT OR IGNORE INTO remote_projects (connection_id, path)
      SELECT s.connection_id, s.remote_project_path FROM sessions s
      JOIN remote_connections c ON c.id = s.connection_id
      WHERE s.remote_project_path IS NOT NULL AND s.remote_project_path <> '/';
  `)

  db.prepare(`INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('version', ?)`).run(
    String(SCHEMA_VERSION),
  )

  if (from > 0 && from < SCHEMA_VERSION) {
    // 迁移是事实，应当可见。静默升级会让「为什么多了几张表」无从追溯
    console.error(`[store] schema 已从 v${from} 升级到 v${SCHEMA_VERSION}`)
  }
}
