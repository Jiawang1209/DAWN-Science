# 回复过程与模型 Logo 统一验证

本文件记录最初分支开发阶段；后续合并前审查与 main 复验见 `2026-12-05-unified-response-process-main-verification.md`。

日期：2026-12-05。分支：`codex/unified-response-process`。基线：`main` / `758a09f0`。

## 最终行为

每个用户轮次按「模型身份 → 一个可折叠过程 → 回答」呈现。过程按真实思考片段和工具锚点排序，工具参数/结果可单独展开。回答、案例卡片、方案和产物不随过程折叠隐藏。失败摘要可见。历史中没有记录的思考不补造。

会话与桌面终端使用同一套本地 ServiceMark 资源。模型身份按轮次保存，切换模型不改写已有记录。纯文本终端保留字符标记。只有正在思考时右侧电路线条流光；左侧脑形与品牌 Logo 静止，执行和结束后恢复静态。

## P1 · 会话对齐

移除过程入口的额外缩进，以及按钮默认透明边框带来的 1px 偏移。Logo/脑形同一左边缘，模型名/过程文字同一文本列，正文沿文本列开始。最终可见开发窗口实测 Logo 与脑形的 x 均为 394、宽均为 22 CSS px。

## P2 · 终端间距

模型行与过程行之间增加一个空白终端行。坞终端、首页终端均检查 Logo 与脑形的行距、点击整体展开/收起、单条工具明细、Tab 展开，以及展开前后输入草稿保留。

## 图标与字号

用户确认当前截图的字体大小合适，保留该文字档。会话 Logo 与脑形均为 22 CSS px；模型名和过程入口使用 sub 字号档，型号及统计使用 meta 字号档，模型名 medium 字重。当前用户界面缩放后两个主标签均为 15.8667px，图标大于文字。终端图标沿终端网格绘制，随终端字号缩放。

## 验证结果

- 基线相关测试：184 通过。
- 功能完整后的 Vitest 相关回归：292 文件、2988 项通过，0 跳过（字号/间距微调前）。
- 字号/间距调整后相关回归：6 文件、174 项通过。
- TypeScript 检查与完整 Electron/CLI/UI 构建通过；最后 1px 边框修正后重新构建 UI 通过。
- 原有相关 Electron 测试：24 项通过。
- 扩展回归暴露 3 个旧层级契约：案例卡片与搜索仍指向旧过程入口；终端 Tab 用例仍预期父过程关闭时显示子工具。更新入口和展开契约后这 3 项均通过，保留原来的卡片、搜索和明细功能断言。
- 最终 `unified-response-process.spec.ts`：真实 Electron/PTY 的会话、坞终端、首页终端 3 项全部通过（32.1 秒）。包含对齐、图标比例、字号、间距、动态/静态、思考与工具顺序、整体/单条折叠、草稿保留、暗色与窄窗检查。
- 原 `thinking-process-ui.spec.ts` 的旧布局用例由新的上述 3 个集成场景替代；未更新视觉基准。

最初回归失败及修复日志保留在 worktree 父目录：`events-red.log`、`ui-red.log`、`cli-red.log`、`history-red.log`、`model-decoration-red.log`、`p1-alignment-red.log`、`p2-spacing-red.log`。最终日志包括 `regression-final.log`、`spacing-final-tests.log`、`spacing-final-electron.log`、`spacing-typecheck.log`、`spacing-build.log`、`spacing-ui-build.log`。这些运行日志不纳入产品源码。

## 实际展示

截图位于 `artifacts/unified-response-process/`，包括会话思考中/展开、暗色窄窗、坞终端和首页终端。已人工查看最终会话和暗色窄窗终端截图。

可交互分支窗口标题：`DAWN Science · 回复过程与 Logo · 分支预览`。演示后端独立常驻，配置、DB、工作目录、Electron userData 均位于隔离临时目录。用户已在该窗口实际提问查看；最后样式更新保留当前页面和输入内容。

## 边界

本次是 macOS 下真实 Electron/PTY 与本地模拟推理服务验证；没有声称完成真实云模型、远端服务器或 Windows/Linux 验证。未修改正式 App 配置与数据，未替换已安装 App，未推送/发布。main 保持原状，本次成果留在功能分支等待用户查看。

构建仍有既有的 direct-eval / 大 chunk 提示，jsdom 有 canvas 提示。未因此更新无关视觉截图；测试生成的其他功能截图已还原为 HEAD 内容。
