# Literature Reading Upgrade Implementation Plan

> 用户随后明确纠正交互：PDF 提问/截图直接进入中间原会话，阅读坞精简单行工具。A/C 的早期内嵌问题卡已由[当前计划](2026-12-07-pdf-conversation-first.md)替代；解析、章节、来源、OCR 与后台预算继续沿用。

> 用户已明确授权五方面升级；使用 writing-plans / executing-plans / TDD 单线逐项实现，不委派、不自动提交或合并。前轮原始证据与未提交成果保留。

**Goal:** 文献阅读覆盖可追溯的文字/截图提问、版面/章节理解、同引擎坐标、扫描件识别及有界后台处理。

**Architecture:** 保留 PDF.js 浏览器阅读器；共享纯布局模型，Node worker 使用同版 PDF.js；现有草稿/附件承载 AI 问题；系统 OCR 助手和显式视觉服务入口只提供识别，不建立另一套会话。

**Tech Stack:** Electron, React, TypeScript, PDF.js 6.4.299, Node worker_threads, macOS Vision helper (Swift), Zod, Vitest, Playwright。

## A · 完成文字选段提问

Files: `src/ui/pdf-selection-question.tsx`, `pdf-reader.tsx`, `pdf-reading-context.tsx`, `state/selection-quotes.ts`, `App.tsx`; tests `tests/ui/pdf-selection-question.test.tsx`, `pdf-question-context.test.ts`, `pdf-selection.test.ts`, `state/selection-quotes.test.ts`, `e2e/pdf-selection-ask.spec.ts`。

- [x] 写选段卡/原草稿/引用容量/跨页/空选/忙态/IME 反例，保留缺入口与旧测试选择器证据。
- [x] 接入问题卡、解释/翻译/要点草稿、主/侧来源与目标聚焦；不自动发送。
- [x] 修正窄窗滚动条反馈重画和文字层层级；真实主/侧提问、取消和来源回跳通过，截图视检。

## B · 共享版面解析与同版 PDF.js 工具读取

Create: `src/protocol/pdf-layout.ts`, `src/files/pdf-analysis.ts`, `src/files/pdf-analysis-worker.ts`; modify `src/tools/office/pdf.ts`, `shape.ts`, `index.ts`, `scripts/build-electron.mjs`, `scripts/build-cli.mjs`, `src/ui/pdf-page.tsx`, `pdf-reader.tsx`。
Tests: `tests/files/pdf-analysis.test.ts`, `tests/ui/pdf-layout.test.ts`, existing PDF source tests; `e2e/pdf-layout-reading.spec.ts`。

- [x] 先生成双栏/跨栏标题/多行/混合页尺寸的合成 PDF，测试段落阅读顺序、数值符号/单位、实际物理页、布局推断标记；新模型缺实现红灯。
- [x] 共享文字项/行/段落/标题和归一化框；布局仅推断，保留原始文字与坐标。
- [x] Node worker 使用同版 PDF.js，hash 与解析同快照；只遍历指定页段并按输出目标停止。增加 abort、错误与 worker 释放，显式 external/copy worker 构建。
- [x] pdf_read 保留名和原开关，输出实际段落、页范围/推断标题和可点击来源；读中替换仍绑定旧快照。
- [x] UI 复用布局数据，提供按页渐进结构分析与章节导航，点标题定位块；不因对话 token 重新解析/重画。
- [x] 实际 Node/Electron 检查同页同文同坐标、双栏顺序、取消与旧文档迟到结果，原文献表格流程回归。

## C · 图表截图向 AI 提问

Files: new `src/ui/pdf-crop.ts` / `pdf-region-selector.tsx`; extend `src/protocol/pdf-reading.ts`, `pdf-selection-question.tsx`, `pdf-reader.tsx`, `pdf-page.tsx`, `pdf-reading-context.tsx`, `state/selection-quotes.ts`, existing draft-image bridge; protocol version additive minor。
Tests: crop geometry/size/cancel/source serialization and draft preservation, `e2e/pdf-region-ask.spec.ts`。

- [x] 先写裁剪比例/DPR/边界/区域回跳与图片草稿容量失败测试。
- [x] 单页框选矩形，像素与 PNG 字节有界，显示预览及问题卡；取消和点击空区域不生成假截图。
- [x] 复用原图片草稿和现有视觉通路；主/侧都携带图片+文件版本/页/区域，图片不是虚构文字引文。
- [x] 真实鼠标框选→草稿图片预览→未自动发送→显式发送的实际请求含 image→回答来源回跳原区域；原图片失败恢复不回归。

## D · OCR 当前页兜底

Create `src/files/image-ocr.ts`, saved native `scripts/pdf-ocr.swift`, build helper script; new protocol OCR operation and backend wiring; UI native/OCR text origin state/layer; app-private result cache。
Tests: actual macOS system engine on code-generated scanned text, malformed input/timeout/cache/version/engine unavailable; local fake vision service; `e2e/pdf-ocr-reading.spec.ts`。

- [x] 先写无文字页、版本隔离、矩形/置信度校验及 provider unavailable 反例；保留生成图片与脚本。
- [x] 构建 macOS Vision helper 到 dist，Node 以固定参数/临时根调用，timeout/abort/finally 清理；打包使用现有 asar:false，macOS helper 编为 arm64/x86_64 universal。
- [x] 显式 UI 本机识别；可选现有配置视觉服务识别并说明发送当前页，不读正式配置或实际付费请求。
- [x] 识别行层可选字/提问，来源明确 OCR，缓存按内容版本/页/图像身份，切文件/取消不应用旧结果；缺引擎或识别为空显示原因。
- [x] 本机真实 OCR 实测与 Electron 扫描页→识别→选段→草稿/来源；其他平台如实未验证，不以 stub 声称可用。

## E · 后台处理、缓存与整体验收

Files: bounded render/text/analysis caches and worker lifecycle; `e2e/pdf-reading-performance.spec.ts`, `pdf-reading-lifecycle.spec.ts`, new cancellation/long-document cases。

- [x] 栅格与文本缓存同时按数量/字节约束，活动页不被清掉，回收路径与并发队列测试；分析缓存不保留整份原 PDF。
- [x] 可取消的按页结构/搜索/OCR进度，document generation 守卫；关闭换文档释放 canvas、worker、pending 工作。
- [x] 300 页、双栏混合尺寸、图像页、20 MiB 级输入、千文件检索、流式 AI 同期与多次开关实测；反馈 p95 50ms、缓存跳转 100ms，滚动帧目标 16.7ms；达不到则定位，不调宽阈值掩盖。
- [x] 单线源码审查、相关真实 Electron、完整 Node/UI、typecheck/build；记录真实系统 OCR 与 mock 模型/服务边界，视检截图。
- [x] 更新 docs/PDF_READING.md、DEVELOPMENT_HISTORY、长期路线专项和统一验收；临时数据根清理、源码 hash/退出记录、main/正式 App 不变。

## 执行台账

| 阶段 | 状态 | 证据/下一项 |
|---|---|---|
| A 文字提问 | 已实现 | 按用户最终反馈改为中间原会话提问，旧内嵌卡撤除；原草稿、容量、焦点及意图守卫保留 |
| B 版面与同引擎 | 已实现 | 同版 Node worker、共享版面和浏览器章节 worker；真实章节定位/取消及工具来源桌面已通过 |
| C 截图提问 | 已实现 | 框选直接进入中间图片草稿和区域来源；快捷问题与发送都在中间输入卡，实际请求和回跳通过 |
| D OCR | 已实现 | 真实 macOS 扫描识别/选字提问/来源回跳/关闭取消通过；视觉服务为本机隔离 HTTP 验收 |
| E 缓存与综合 | 功能通过，帧目标 OPEN | 类型/构建、135 定向、22 桌面及 7910 全量通过/11 跳过；滚动帧 p95 17.5 ms，16.7 ms 目标尚未普遍达到 |

最终实际测试归并在 `e2e/pdf-literature-upgrade.spec.ts`，覆盖 B/C/D 及章节/OCR 取消；焦点竞态新增 `src/ui/focus-quoted-composer.ts` 与 3 条回归单测。23 项综合桌面通过后，最后交互/卸载更改又以 11 项桌面补验及焦点场景连续 5 次验证，完整源码冻结回归运行中。

Current acceptance: 7910 tests passed / 11 skipped; 22 Electron cases passed; 768 production-source hashes unchanged. Final interaction: main conversation composer. Scroll-frame target remains OPEN (17.5 ms observed vs 16.7 ms target).
