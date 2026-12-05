# Unified response process implementation plan

> Execute inline using superpowers:executing-plans. The user approved the interactive design and implementation on a branch.

**Goal:** 会话和桌面终端统一模型 Logo、模型在上、过程收纳、回答在外的层级。

**Architecture:** 在兼容转录字段上保存思考片段位置，纯函数构造按用户轮次归属的过程，React 复用 ServiceMark / ToolRow。CLI 保留原始顺序节点，增加每轮身份与统一过程入口；桌面通过本地装饰呈现同一 Logo。

**Tech Stack:** TypeScript, React, xterm, pi-tui, Vitest, Electron / Playwright.

## Task 1 · 基线和隔离

- [x] 从 main 758a09f0 建 codex/unified-response-process 独立 worktree，复用依赖。
- [x] 基线事件、CLI、会话过程和 Logo 相关 184 项通过。

## Task 2 · 真实过程与模型元数据

Files: src/protocol/events.ts, src/protocol/version.ts, src/workbench/events.ts, tests/workbench/events.test.ts, tests/protocol/*.test.ts.

- [x] 补失败回归：thinking → tool → 多个 thinking 增量 → output；检查片段位置、累计时长和模型身份。
- [x] 扩展兼容字段 thinkingSegments / model，按最近工具记录片段锚点，吸收思考时带上片段。
- [x] 保持累计文本和 thinkingActive，协议小版本递增，并验证 schema / 事件回归。

## Task 3 · 会话回复结构

Files: src/ui/response-process.ts, src/ui/response-process-view.tsx, src/ui/views.tsx, src/ui/styles.css, src/ui/i18n/en.ts, tests/ui/response-process*.test.tsx.

- [x] 补失败回归：模型在最前，过程只一个，思考工具顺序正确，回答始终可见。
- [x] 纯函数按用户轮次归属过程；真实片段通过工具锚点排序，旧历史保持已有位置。
- [x] 新过程组件复用 BrainCircuitIcon、ServiceMark、单条工具渲染；原行隐藏重复身份和思考。
- [x] 搜索命中自动打开所属过程；预算外的过程不被隐藏；保留结果/方案/产物及权限交互。
- [x] 更新旧层级测试，跑 UI / 设计契约 / i18n 回归。

## Task 4 · CLI 与桌面 Logo

Files: src/cli/tui-transcript.ts, src/cli/tui.ts, src/cli/agent.ts, src/ui/terminal-thinking-decoration.ts, src/ui/terminal.tsx, tests/cli/tui.test.ts, tests/ui/terminal-thinking-decoration.test.ts.

- [x] 补失败回归：每轮模型在上、统一过程包含思考/工具、回答不被折叠，历史身份不变。
- [x] CLI 记录身份快照，过程从用户到下一用户归组；保留工具与思考原始顺序及单条明细。
- [x] OSC 品牌坐标只承载有界字符串和几何，本地 ServiceMark 绘制；清理路径与思考装饰一致。
- [x] 验证鼠标点击、Tab、草稿、搜索、缩放、截断输出与历史恢复。

## Task 5 · 实际展示与收尾

Files: e2e/unified-response-process.spec.ts, existing affected e2e specs, docs/reviews/2026-12-05-unified-response-process-verification.md.

- [x] typecheck / build 与相关 UI、CLI、协议、事件回归通过。
- [x] 隔离配置真实 Electron / PTY：会话、坞终端、首页终端，亮暗主题与窄窗，采集截图。
- [x] 自审最终差异与实际截图，保存失败及修复证据；本地分支提交，main 保持原状。
- [x] 启动可交互分支开发版供用户查看，保持演示后端独立常驻。
