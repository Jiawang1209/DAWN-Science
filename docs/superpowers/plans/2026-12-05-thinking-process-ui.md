# 思考图标与执行步骤 Implementation Plan

> Execute inline with superpowers:executing-plans. User approved the interactive design and requested implementation on a new branch.

**Goal:** 会话与桌面终端使用单色脑形电路，只有右侧线路在真实思考时流光；工具步骤可逐组与逐条展开收起。

**Architecture:** 复用现有思考和工具事件。React 共用一个本地图标；CLI 用视口坐标 OSC 描述图标位置，桌面 xterm 以 React portal 渲染相同图标。终端步骤沿 pi-tui 的鼠标分发处理，保留 Tab、复制、搜索、草稿与 Shell 行为。普通外部终端保留文字状态。

**Tech Stack:** TypeScript, React, CSS, xterm, pi-tui, Vitest, Electron/Playwright.

## 已确认设计

- 左侧脑形固定；右侧线路流动，思考结束立即恢复实线。支持 reduced-motion。
- 禁止彩色脑图、emoji 与图片回退；不依赖远程图标加载。
- 思考与工具步骤分别折叠。工具组标题含完成数、工具类别和失败信息；展开状态不被流式更新重置。
- 保留标准/简洁过程展示设置、搜索定位与最终答复。
- 历史没有返回思考内容时不编造内容。仅在收到真实 thinking 事件后显示思考。
- 思考行出现后隐藏旧等待动画与秒数，同一时刻只显示一个思考状态。

## Task 1 · 分支与基线

- [x] 建立 codex/thinking-process-ui 独立 worktree，复用本机依赖。
- [x] 运行已有 thinking-progress、tool-group-view、turn-process-view、CLI TUI 基线：54 passed。

## Task 2 · 会话图标和步骤

- [x] 先补测试：思考期间图标 active，正文/结束后静态；左脑与线路独立组；折叠内容与流式状态保持。
- [x] 新增 src/ui/brain-circuit.tsx，共享本地 SVG，样式只动画 circuit paths。
- [x] 修改 ThinkingBlock / TranscriptRow 与 ToolGroupRow，更新中英文标题和工具组样式。
- [x] 验证现有简洁模式与工具失败、搜索测试。

## Task 3 · 终端思考与鼠标折叠

- [x] 先补 CLI 测试：真实 thinking 增量、结束事件、组/单条鼠标折叠、输出中保留展开状态与草稿。
- [x] CliTranscript 增加思考节点、工具组和行坐标命中表；CliTui 将鼠标交给 transcript。
- [x] agent.ts 接入 thinking delta，工具/正文/turn_end/idle/权限或提问时停止思考。
- [x] 新增 terminal-thinking-decoration.ts，验证坐标、限制数量、清理 resize/切换 Shell/退出/卸载；TerminalPane 用 portal 绘制本地图标。
- [x] 添加 decoration 测试与设计契约，禁止 emoji 回退与左脑动画。

## Task 4 · 实际构建验收

- [x] typecheck、相关 UI/CLI 测试、完整构建。
- [x] 更新现有 Electron 思考/工具用例；补终端思考+点击步骤、静态恢复与主题/窄窗视觉证据。
- [x] 用隔离 DAWN_CONFIG / DAWN_DB 与假模型跑真实 Electron/PTY；保留截图和验证记录。
- [x] 自我审查 diff，记录实际通过项与未覆盖边界；只留在开发分支，不推送、不替换正式 App。

## Task 5 · 用户截图反馈

- [x] P1：为图标与标题分别增加真实像素对齐断言，修复正文缩进干扰；验证窄窗口。
- [x] P2：确认默认收起，子命令与输出缩进到汇总内；展开时移除重复参数。
- [x] 167 项相关测试、类型检查、构建、3 项 Electron 用例与新截图验证。

## Task 6 · 终端 Token 底栏

- [x] 移除底栏“（跟随默认）”后缀，保留实际权限及继承行为。
- [x] 桌面底栏优先单行 Token 与上下文，宽度不足时省略重复元数据；保留方案状态和统计真实性。
- [x] 88 项相关测试、宽窗断言、类型检查、构建和 5 项 Electron 用例通过，更新窄窗截图。

## Task 7 · 本地集成与合并后复验（用户追加授权）

- [x] 审查功能差异并重新执行设计契约，定位 main 既有的按钮名称冲突。
- [x] 独立修复分支 codex/fix-terminal-find-label 修正可及名称，并通过原失败测试。
- [x] 不跳过条目的 UI / CLI / 协议回归、类型检查、构建与真实 Electron 展示检查。
- [x] 合并本地 main，重新构建、运行相关回归与真实窗口检查。
- [x] 如有新缺陷，开修复分支解决后再次合并与复验；记录最终证据。

最终源码验收点 `b4415c28`：main 283 文件 / 2887 项相关测试无跳过通过，类型检查与完整构建通过，3 个真实会话/终端展示场景通过。合并前 34 场景、首次合并后 9 场景亦通过。独立修复分支处理按钮名称冲突与多段流式思考累计时长丢失；证据见专项验证记录。仅本地集成。
