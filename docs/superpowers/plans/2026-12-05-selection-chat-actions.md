# Selection Chat Actions Implementation Plan

> Use superpowers:subagent-driven-development for the terminal host task; execute the tightly coupled React integration inline. User approved implementation and preview; no new approval gate is needed.

**Goal:** 会话和终端选区双按钮、引用卡、侧边提问，并加强输入边框。

**Architecture:** 共享纯文本引用契约，按 sessionId 的 UI 状态；DOM 与 xterm 分别采集选区。会话发送合并引用，终端使用桌面宿主的待发队列合并；App 统一路由。终端后端可独立实施，UI 集成顺序执行。

**Tech Stack:** TypeScript, React, nanostores, Electron, xterm, Vitest, Playwright.

## 1 · 合同与终端宿主

- [x] 先补失败回归：绑定 session 校验、最多 5 个引用、每项最多 20000 字符、下一条用户输入合并来源及全文、失败不丢、Normal 模式拒绝待发引用。
- [x] 新建 src/protocol/selection-quotes.ts：SelectionQuoteSchema {id,text,source:{kind,sessionId?,itemId?,terminalId?,label}}；formatSelectionQuotes(quotes,instruction) 生成来源标题、逐行 blockquote 及原问题。
- [x] src/cli/desktop-quotes.ts 保存待发引用；desktop-host.ts 受控 get/update 引用，writeToSession 合并且成功后消费快照；并发添加保留。
- [x] 在 protocol/operations.ts、workbench/backend.ts、electron 装配和 mock 接上 getTerminalAgentQuotes / updateTerminalAgentQuotes；协议小版本递增及契约测试。

## 2 · 选区与引用状态

- [x] tests/ui/selection-actions.test.tsx 和 state/selection-quotes.test.ts 先红：忽略编辑区、清除/ESC、点击保留选区、按会话隔离、限额、失败恢复。
- [x] 新建 src/ui/state/selection-quotes.ts：add/remove/take/restore、来源跳转请求；重置入口与其他 UI 状态一致。
- [x] 新建 src/ui/selection-actions.tsx：DOM Range 和显式 xterm 选区共用双按钮浮层；定位 clamp 到视口，异步按钮防重复并显示错误。
- [x] 新建 src/ui/selection-quote-cards.tsx：来源按钮、原文预览、可移除引用；组件沿用现有 Button、主题令牌、i18n。

## 3 · 会话与侧边路由

- [x] ConversationView 挂载选区采集与引用卡；手动发送时 formatSelectionQuotes，失败合回快照，保持纯文字草稿/附件生命周期。
- [x] App 通过当前 scope 的 sessionId 把引用带入侧边草稿，已有侧边段保留；没挂会话时复用另开流程，不发送、不改变主任务。
- [x] 来源导航复用消息搜索定位；终端来源复用终端选择和查找请求，无法定位明确提示。
- [x] 加强 composer-card 常态边框；扫描/组件验证且保持 focus/hover。

## 4 · 终端 UI

- [x] TerminalPane 使用 xterm.getSelection / getSelectionPosition / onSelectionChange；浮层按钮不向 PTY 写字节。
- [x] TerminalImageShell 轮询宿主引用快照、添加/删除并绘制卡片；状态绑定终端和 DAWN session，Normal 不接收待发引用。
- [x] Dock / 首页统一传入侧边提问回调和来源；Normal 无关联会话时添加操作说明进入 DAWN 后可引用。

## 5 · 验收与预览

- [x] 相关 Vitest、typecheck 和 build；代码审查先规范后质量；修复发现并重验。
- [x] e2e/selection-chat-actions.spec.ts 真实 Electron / PTY 检查会话、坞、首页终端的操作条、引用、来源、草稿、发送、Normal 不写 PTY、明暗窄窗与输入框边框。
- [x] 保存实际截图和 docs/reviews/2026-12-05-selection-chat-actions-verification.md；本地分支提交、main 不变。
- [x] 独立常驻预览 runner，临时配置和 DB，启动可交互开发版供用户查看。
