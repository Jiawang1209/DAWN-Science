# DAWN 第三轮遗漏检查 — 2026-12-10

## 范围与结论

隔离分支 `codex/bug-audit-round3-20261210`，基于干净的本地 main `351fa410`。本轮重点复查文件搜索、外部附件从草稿到落盘再到模型引用的完整链路，并检查相关项目创建与引用规则；全量检查进一步暴露并复现了终端 socket 长路径边界。确认并修复下列五处问题；这不代表所有产品路径均已穷尽。

| 触发条件 | 修复前 | 修复后 |
| --- | --- | --- |
| macOS 大小写不敏感文件系统，同批附件分别为 `DATA.csv` 和 `data.csv` | 源路径复制静默覆盖前一份，两个返回路径读取到相同内容；字节写入则整批 EEXIST 失败；marker 大小写变体也会使发送失败 | 使用大小写不敏感占用键并检查目标文件系统实际存在性；重名加后缀，每份内容与原名均保留。复制使用 `COPYFILE_EXCL`，不覆盖已有目标 |
| 附件文件名包含 `@`、中文括号/逗号、尾随英文逗号或零宽粘贴标记 | 文件已经保存，引用识别却只认到部分名称或完全忽略，模型收不到完整 workspace-reference | UI 草稿令牌与磁盘命名共用纯模块；字符允许范围由现有引用识别正则推导，并复用原有尾随标点规则，消毒后能完整引用；清单继续记录原名 |
| 空态输入卡发送第一句，附件名含 `$&` | String.replace 把附件路径当替换模式，`report$&.csv` 变为 `report@report$&.csv.csv`；已有会话的同一操作正确 | 空态也使用函数返回替换值，路径按原样写入，与已有会话一致 |
| 搜索等待目录返回期间已超时或被取消，或一个大目录处理期间超过预算 | 仍收集迟到结果；最后一个目录还可能不报告超时 | 目录返回、条目遍历以及读目录异常后重新检查时间/取消预算。保留此前有效结果，超时明确标记为 time |
| 临时目录使本地终端 socket 路径超过 POSIX 字节长度限制 | ASCII 长路径可能在 chmod 报 ENOENT，中文长路径可能报 EILSEQ；桌面终端、CLI 历史与选区引用不能建立连接 | 非 Windows 按 UTF-8 字节检查实际地址，超限时移除刚创建的空目录，改建独占私有短目录；继续执行原来的认证、700/600 权限与 dispose 清理。短路径保留原 TMPDIR |

搜索修复不宣称能够中断底层仍未返回的文件系统/SFTP 请求；它限制的是返回后的收集和继续遍历。本轮没有改变引用语法、搜索预算默认值或历史附件中的原有文件。

## 复现与证据

证据根目录：`/Users/liuyue/.codex/worktrees/dawn-bug-audit-round3-20261210/`。

- 基线针对性检查：4 个文件 / 55 项通过（`baseline-focused.log`）。基线构建通过（`baseline-build.log`）。
- 新单元回归先失败：**2 个文件，11 项失败 / 16 项通过**（`red-files.log`）。复制碰撞的实际读取为 `[content-1, content-1]`，期望 `[content-0, content-1]`；字节/marker 碰撞分别报 EEXIST；五种特殊文件名不能完整引用；三项搜索预算断言失败。
- 真实 Electron 对照：**空态失败、已有会话通过**（`red-home-electron.log`，6.3 s）。失败截图中可见被改写的 `report@report$&.csv.csv`，截图及 trace 保留在 `electron-red/`，已查看截图核实。
- 修复后首批针对性检查：6 个文件 / 166 项通过（`green-focused.log`）。补齐实际复制中途失败的回滚与源目录保留检查后，**6 个文件 / 167 项通过**（`focused-final.log`）。
- `npm run typecheck` 通过（`typecheck.log`）；`npm run build` 通过（`build.log`，Electron/CLI/UI）。
- 真实 Electron：**12 项通过**（`electron-focused.log`，23.4 s），包括两种发送入口、特殊名称与碰撞内容保留、粘贴/拖拽、发送才落盘、删除 chip 不落盘、附件清理及引用高亮。
- 独立只读审查覆盖全部生产差异、新模块、相关单元测试与新增 E2E，未发现阻塞问题或必要测试缺口；未替代实际运行检查。`git diff --check` 通过。

## 最终验证

- 初次全量（前四处修复后，TMPDIR 深层隔离）：**842 个文件通过 / 4 个文件失败；7,969 项通过 / 46 项失败 / 11 项跳过**（`full-vitest.log`，302.01 s）。失败均属于 DesktopCliHost 长路径导致的终端/CLI/选区链路；原始记录保留。
- 独立最小复现：既有 CLI 单项在深层隔离目录下报 chmod ENOENT（`socket-red-existing.log`，1 项失败、18 项因过滤未执行）。新增路径测试在原实现下 ASCII/中文长目录失败，短路径通过（`socket-regression-red.log`，2 失败 / 1 通过）。
- 修复后 socket/CLI/终端历史/选区组：**5 个文件 / 49 项通过**（`socket-green.log`）。新增真实认证 socket 测试验证两个同时存活的 host、会话隔离、UTF-8 字节上限、短目录保持、私有权限与退出清理。
- 第五处修复后重新执行 `npm run typecheck`、`npm run build`：均通过（`typecheck-final.log`、`build-final.log`）。独立追加审查未发现阻塞问题。
- 重建后最终 Electron 回归：**5 项通过**（`electron-final.log`，19.2 s），覆盖两种附件发送入口、碰撞/标点内容保留，以及原生终端实际命令执行、Shell 返回与尺寸同步。最终完整 `npx vitest run --maxWorkers=4`：**847 个文件通过；8,018 项通过 / 11 项跳过 / 0 失败**（`full-vitest-final.log`，300.83 s），包括全部五处最终修复及新增长路径回归。

## 隔离与清理

所有运行器命令使用独立 DAWN config/database/scratch/workspace/CLI/skills/memories/agents/downloads，移除常见模型 key 环境覆盖。本轮进一步将 TMPDIR 放入相同任务临时根目录，整个根目录在成功或失败退出时清理。Electron 另行隔离 user-data、配置、数据库和工作区，模型为本地确定性假服务器；文件系统、IPC、应用进程与 SQLite 均为真实实现。

基线首次运行发现旧附件单元测试未自行移除五个临时夹具。本轮为该测试增加 afterEach 清理，并对本次基线的五个确切路径逐一核对创建时刻、夹具内容与文件哈希后删除；`baseline-fixture-cleanup.json` 留存白名单证据。没有扫描删除其他历史临时目录。

正式 App 数据/配置、系统 Keychain、解释器设置及 EcoAI 未作为测试材料。既有构建 bundle/eval/PDF 警告、Electron reload/teardown ERR_ABORTED (-3) 日志、Vitest PDF/canvas 警告原样保留；跳过项单列。Windows/Linux 实机、真实远端推理/SSH/集成、签名公证、安装升级与正式环境不属于本轮验证。

## 本地集成

修复提交 `e199a75b` 已从 `351fa410` fast-forward 合并到本地 main；合并前确认主工作区干净、HEAD 未偏移。合并后从 `/Users/liuyue/Desktop/Github_repos/dawn-science` 复验：

- `npm run typecheck`：通过（`main-typecheck.log`）。
- `npm run build`：通过（`main-build.log`）。
- 本轮针对性合并组：**11 个文件 / 216 项通过**（`main-focused.log`，14.35 s）。
- 附件与真实原生终端 Electron：**5 项通过**（`main-electron.log`，17.7 s）。
- main 与修复分支的 `src`、`tests`、`e2e` 完全一致。最后的记录提交仅更新本文，并继续 fast-forward 集成；最终 main 与修复 worktree 均干净。

所有运行器记录的临时配置/数据库/TMPDIR 根目录已逐项核验删除；CLI 私有短目录在回归中实际验证退出删除。`evidence-summary.json` 留存运行结果和日志 SHA-256。源码 worktree 与必要日志/失败截图/trace/退出诊断保留供审阅。没有推送、发布、替换正式 App 或修改正式 App 数据。
