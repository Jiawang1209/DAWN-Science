# PDF Tool Sources Implementation Plan

> 使用 TDD 与 executing-plans 在原分支逐项执行。用户已授权继续，默认单线，不自动提交/合并。

**Goal:** 模型通过 pdf_read 实际读取论文后，返回版本绑定的页码来源，可点击回答回到共用阅读器。

**Architecture:** 宿主执行上下文 + 单一字节快照 + PdfLocation 编码；保留文本工具契约和 UI 原导航。

**Tech Stack:** TypeScript, pdf-parse, PDF.js, Electron, Vitest, Playwright。

- [x] tests/tools/pdf-source-links.test.ts 先红：页段物理页/同字节 hash/实际短摘、替换版本、参数不能伪造身份、空页、远端不冒充、截断范围。
- [x] OfficeTool execute 增加可选宿主上下文，包装器传 workspace 与 remote；native 工具装配传 remote，不改模型参数 schema。
- [x] pdf_read 单次 readFileSync，parse 与 hash 共用字节，返回真实来源；定向 Office/浏览器/文献工具测试。
- [x] 隔离确定性推理 fixture 读取实际 pdf_read 输出，回答保留链接；e2e/pdf-tool-sources.spec.ts 真实打开、定位、切文档回跳及版本变化。
- [x] 类型/构建、完整 Node/UI、相关 Electron、截图视检与源码自审；更新技能/使用说明/历史/路线/证据并保护 main。


2026-12-07 完成：定向 23 项、完整 Node/UI 7831 通过/10 跳过，类型/完整构建、最终来源/文献 5/5 桌面通过。重启选择器曾失败，原始证据保留；最终流程含真重启、跨文档回跳及替换拒绝。见[验收记录](../../reviews/2026-12-07-pdf-tool-sources.md)。仍为未提交/未合并状态。
