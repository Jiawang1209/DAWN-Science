# DAWN 第四轮检查 — 2026-12-11

## 范围与修复

分支 `codex/bug-audit-round4-20261211`，基准本地 main `72948cd5`。复查导出、文件命名及文件存档相关代码，确认一类数据覆盖缺陷，影响三个导出入口：对话 Markdown、Notebook Markdown 和 ipynb。检查不代表穷尽所有产品路径。

原来文件名只精确到秒，两个后端导出操作均使用默认 writeFile。同一秒内重复或并发导出会覆盖已有文件，包括用户已编辑的导出内容，也可能使多个请求返回同一路径。

修复共用 `writeUniqueExport`：以 wx 原子独占创建目标，遇到 EEXIST 加 `(1)`、`(2)` 后缀继续尝试，保留扩展名；其他 I/O 错误继续抛出。两个后端入口均返回实际成功写入的路径，原来的目录选择、格式序列化和时间戳规则不变。本修复不承诺磁盘故障时的完整事务写入。

## 复现与验证

证据根目录 `/Users/liuyue/.codex/worktrees/dawn-bug-audit-round4-20261211/`。

- 基线：3 个文件 / 23 项通过（`baseline.log`）。
- 固定 Date、真实后端/SQLite、临时文件：三种格式分别先导出，再把原文件改成用户内容，随后并发导出六次。原实现 **3 项均失败**，用户内容被覆盖（`red-export.log`）。测试注入确定性的 kernelOutput 转录以派生 Notebook cell，不运行真实模型或内核。
- 修复后：4 个文件 / **26 项通过**（`focused.log`）。每种格式均得到七个不同路径，用户内容不变，新文件可读取。
- `npm run typecheck` 和 `npm run build` 通过（`typecheck.log`、`build.log`）。
- 真实 Electron：**2 项通过**（`electron.log`，5.3 s），包括通过 IPC 并发导出且保留编辑内容，以及原有项目 docs 目录与导出提示。推理使用本地假模型；应用、IPC、文件写入为真实实现。
- 独立只读复核未发现阻塞问题，核对了 wx 原子占用、仅 EEXIST 重试、实际路径返回与三种格式的并发回归；未替代运行验证。完整 `npx vitest run --maxWorkers=4`：**848 个文件通过；8,021 项通过 / 11 项跳过 / 0 失败**（`full-vitest.log`，306.37 s）。

## 边界与隔离

所有命令由任务所属运行器隔离 DAWN config/DB/scratch/workspace/CLI/skills/memories/agents/downloads/TMPDIR，在成功或失败退出时清理临时根目录。Electron fixture 另行隔离 user-data 与测试数据库。正式 App 数据、配置、Keychain 和 EcoAI 不作测试材料。保留复现日志，跳过项单列；既有构建、PDF/canvas、Electron reload/teardown 警告不隐藏。

Windows/Linux 实机、真实远端模型/SSH、安装升级、签名与发布不在本轮验证范围。仅本地合并，不推送或替换正式 App。

## 集成

修复提交 `f1d1bd05` 已从 `72948cd5` fast-forward 合并到本地 main。主工作区 `/Users/liuyue/Desktop/Github_repos/dawn-science` 合并后复验：

- 类型检查与构建通过（`main-typecheck.log`、`main-build.log`）。
- 针对性测试：4 个文件 / 26 项通过（`main-focused.log`）。
- 真实 Electron：2 项通过（`main-electron.log`，5.2 s）。
- main 的 src/tests/e2e 与受测分支一致；最后仅补充本文记录并 fast-forward 集成。最终 main 与修复 worktree 均干净。

所有运行器记录的临时配置/数据库/TMPDIR 根目录已逐项核验删除；`evidence-summary.json` 保存结果与日志 SHA-256。保留源码 worktree、复现及验证日志。没有推送、发布、正式 App 替换或正式数据修改。
