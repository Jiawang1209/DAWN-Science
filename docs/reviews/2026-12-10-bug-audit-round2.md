# DAWN 第二轮缺陷检查 — 2026-12-10

## 范围

隔离分支 `codex/bug-audit-round2-20261210`，基于干净的本地 main `262c9081`。本轮复查会话/编辑器状态、文件读取和定时执行边界，修复两个已复现的问题。检查与合并仅涉及本地源码，不推送、不发布、不替换正式 App。

## 已确认的问题与修复

| 触发条件 | 修复前 | 修复后 |
| --- | --- | --- |
| 自动任务完成后，同一任务的较新手动运行使旧自动记录被历史保留策略删除；仍在该次到期的补跑窗口内 | 去重查询只查展示历史，调度器可能再次执行同一次到期任务。运行后自动 pump 还可能继续重复 | schema v21 新增只保存 occurrence key 的 `schedule_occurrences`；去重凭据独立于展示历史、任务定义保留。凭据与 receipt 在同一事务写入，历史清理不会撤销凭据 |
| 审阅超过 8 MiB 的 CSV 或按内容分类的 TXT 表格 | 虽然分类器要求前缀读取，回调仍先 `readFileSync` 整个当前文件再截断；TXT 嗅探与预览可能各读一次整个文件 | 复用本地预览已有的有界读取。审阅显式传入 20,000 行比较上限；超过字节/行上限仍明确返回“没比”，不能用部分表格宣称完整差异 |

v21 为增量迁移：在原有迁移事务内创建凭据表，并从仍存在的历史 receipt 幂等回填。升级前已经被清理的历史无法重建；本修复不声称恢复了那些凭据。为保持 at-most-once，凭据不会随展示历史过期，表中仅保存键值。

工作区当前文件的有界读取不等于对整个审阅请求的总内存使用作出 8 MiB 保证；HEAD 内容仍走原来的有界 Git 读取实现。

## 失败证据与回归覆盖

证据根目录：`/Users/liuyue/.codex/worktrees/dawn-bug-audit-round2-20261210/`。

- 开始前针对性基线：4 个文件 / 48 项通过（`baseline-focused.log`）。
- 首批新回归：2 个文件，6 项失败 / 10 项通过（`red-regressions.log`）。真实 SQLite 数据库关闭再打开后，同一次自动任务实际执行了两次；v20 三种终态回填后清理历史仍失去去重；CSV 出现一次整文件读取，TXT 出现两次。
- 修复后首批针对性测试：11 个文件 / 216 项通过（`green-focused.log`）。补齐六种状态迁移及事务回滚后：11 个文件 / 220 项通过（`focused-final.log`）。
- 覆盖真实调度器/磁盘 SQLite 重开、六种状态的 v20 回填、重复迁移、保留策略仍只留指定条数、删除定义不撤销凭据、receipt 写入失败回滚凭据；真实 Git 文件的 CSV/TXT I/O 观测，以及第 499 行的变化仍参与比较。
- 独立只读复核未发现阻塞问题；另行运行 3 个文件 / 57 项通过。
- 初次类型检查发现测试对 Node `readSync` 重载参数的观测类型不正确（`typecheck.log`）；修正观测类型后 `npm run typecheck` 通过（`typecheck-final.log`）。生产读取逻辑未因该类型修正改变。
- `npm run build` 通过（Electron、CLI、UI，`build.log`）；`git diff --check` 通过。

## 最终验证

- 真实 Electron：**13 项通过**（`electron-round2.log`，50.4 s）。包括真正关闭/重开应用后的去重回归、真实大表格审阅 IPC、CSV 预览、旧排队记录与既有定时任务的创建/立即运行/状态筛选/回合结算/取消路径。模型使用本地确定性假服务器。
- 全量 `npx vitest run --maxWorkers=4`：**846 个文件通过；8,003 项通过 / 11 项跳过 / 0 失败**（`full-vitest.log`，303.63 s）。最终源码与新增回归已包含在这次执行中。
- 所有已结束命令的记录路径逐一核验（包括全量测试）：临时配置/数据库根目录均已删除（含最初未通过的类型检查）；运行记录 `.json` 与日志保留。

## 隔离与验证边界

运行器为每次命令创建独立临时根目录，指定 DAWN config/database/scratch/workspace/CLI/skills/memories/agents/downloads，移除常见模型 key 环境覆盖，在 `finally` 等效的上下文退出流程中清理。Electron fixture 另行隔离 user-data、数据库、会话与假模型；本地磁盘、Git、SQLite、应用进程及 IPC 均为真实实现。正式 App 数据、配置、解释器设置、系统 Keychain 和 EcoAI 不作为测试材料。

构建既有 bundle/eval/PDF 导入警告、Electron reload/teardown 的 `ERR_ABORTED (-3)` 及测试日志原样保留。只将实际退出成功的检查计为通过，跳过项单列。Windows/Linux 设备、真实远端推理/SSH/集成、签名公证、安装包升级与正式环境运行不属于本轮验证。

## 本地集成

修复提交 `1e966a34` 已从 `262c9081` fast-forward 合并到本地 main。主工作区为 `/Users/liuyue/Desktop/Github_repos/dawn-science`，合并前确认 main 干净且未偏移。合并后从该目录复验：

- `npm run typecheck`：通过（`main-typecheck.log`）。
- `npm run build`：通过（`main-build.log`）。
- 针对性 Vitest：11 个文件 / 220 项通过（`main-focused.log`）。
- 本轮新增 Electron 回归：2 项通过（`main-electron.log`，7.2 s），实际重启去重和大表格审阅 IPC 再次通过。
- main 与修复分支的 `src`、`tests`、`e2e` 完全一致；后续记录提交只更新本文。最终主工作区在 main 且干净。

所有运行器记录的临时状态根目录已核验删除；`evidence-summary.json` 保存结果与日志 SHA-256。源码 worktree、回归测试及简明日志/进程退出诊断保留供审阅。没有远端推送、发布、正式 App 替换或正式数据修改。
