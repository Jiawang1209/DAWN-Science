# PDF Reading Implementation Plan

> 使用 superpowers:executing-plans，在当前会话内逐项实现；用户已明确授权本轮开发，不重复请求执行确认。默认不委派，不自动 commit/merge/push。

**Goal:** 在现有文件预览中提供可选字、标注、引用定位和有界连续阅读，并用真实桌面证据验收。

**Architecture:** PDF.js worker / 独立页面组件 / 覆盖标注层；应用私有元数据 CAS；复用当前草稿、侧边会话、Markdown 链接和文件导航。

**Tech Stack:** Electron, React, TypeScript, PDF.js, Zod, Vitest, Playwright。

## Task 1：协议、保存与匹配模型

Files: `src/protocol/pdf-reading.ts`, `src/protocol/selection-quotes.ts`, `src/files/pdf-reading.ts`, `src/ui/pdf-reading-model.ts`, `src/protocol/operations.ts`, `src/workbench/backend.ts`, `src/protocol/version.ts`。

- [x] 先写 `tests/files/pdf-reading.test.ts`：临时目录，读取空记录、CAS 写入、重开读回、冲突、非法 key、超限、相同路径不同版本隔离；原 PDF 哈希不变。
- [x] 先写 `tests/ui/pdf-reading-model.test.ts`：分页虚拟窗口与有界缓存；精确/空白归一/部分/缺失原句；`p<0.05` 与 `p>0.05` 必须不匹配，负数与正数不同。
- [x] 运行新测试确认缺实现红灯，再实现 Zod 数据定义、串行异步保存与原子替换、纯计算函数。
- [x] 添加 metadata 读写操作与协议 minor，接入 configPath 同级独立目录；配置未装配时如实拒绝。
- [x] 定向 Vitest、typecheck。

例如行为判据：
```ts
expect(matchPdfQuote('p < 0.05', 'p > 0.05').state).toBe('missing')
expect(matchPdfQuote('alpha\n beta', 'alpha beta').state).toBe('found')
```

## Task 2：阅读器与标注

Files: `src/ui/pdf-canvas.tsx`, `src/ui/pdf-page.tsx`, `src/ui/pdf-reading-context.tsx`, `src/ui/pdf-annotations.tsx`, `src/ui/pdf-engine.ts`, `src/ui/styles.css`, `src/ui/i18n/en.ts`。

- [x] 补组件和桌面行为验证：工具栏即时响应、标注不重画、保存失败回退、快速关闭刷新位置；旧文档的迟到结果由 alive / epoch 守卫，已源码复核。
- [x] 运行红灯。接入 PDF.js TextLayer，保留现有 canvas 预览属性；页面与文字坐标统一。
- [x] 实现页面尺寸/缩放、连续阅读虚拟窗口、单页模式和页码跳转；查找逐页 yield，可取消并列出实际页码，不预先宣称完整扫描。
- [x] 实现选区矩形采集、高亮/划线、标注列表与笔记编辑、阅读位置异步保存；文件版本 key 不变才恢复。
- [x] 定向 Node/UI、design-contract、i18n、typecheck。

## Task 3：提问、证据与分栏

Files: `src/ui/App.tsx`, `src/ui/markdown.tsx`, `src/ui/visual-file-preview.tsx`, `src/ui/state/selection-quotes.ts`, `skills/literature-review/SKILL.md`。

- [x] 先补 PDF source schema、草稿引用、Markdown PDF 链接与导航作用域测试并运行红灯。
- [x] PDF 引用携带 scope/path/fingerprint/page/quote，沿用既有添加草稿和侧边提问，不自动发送。
- [x] Markdown 明确 PDF 链接发出受限导航请求，当前工作区不符/文件版本不符提示失败；可查原句不等于科学结论已验证。
- [x] 扩展阅读使用非模态分栏，保留主对话可输入；分隔线支持鼠标和键盘调整。
- [x] 说明技能生成真实已读 PDF 链接，不猜造文件身份或页码。
- [x] 定向测试和构建。

## Task 4：真实运行验收、性能与审查

Files: `e2e/pdf-reading.spec.ts`, `docs/reviews/2026-12-07-pdf-reading.md`。

- [x] 在夹具项目内代码生成 3 页、混合尺寸及 300 页 PDF，保存原文件 SHA-256。
- [x] 实际选字、加入草稿、取消/侧边提问、高亮/划线/保存笔记、切文件重开、点击引用检查原文。
- [x] 查找跨页词句；验证数值符号不被归一丢失；连续滚动验证 canvas 数量有界；放大缩小、分栏和窗口尺寸变化。
- [x] AI 流式回复并行测输入/点击反馈；记录缓存跳转、帧间隔、内存与文档切换资源释放。截图逐张检查。
- [x] 定向回归之后运行全量 Node/UI、typecheck/build；必要时补真实内核邻接回归；不无目的重复全套。
- [x] 源码自审与用户范围逐项核对，修复发现后复验；记录首轮失败、实际指标与未覆盖平台。
- [x] 关闭隔离运行、清理登记的临时根；确认主 checkout 与正式配置未改；交付分支和实际截图，不自动合并。


## 执行结果与范围说明

2026-12-07：本轮实现和适用检查已完成，待用户验收；未提交或合并。完整结果、反例、命令和实际指标见 [验收与源码自审](../../reviews/2026-12-07-pdf-reading.md)。

- Node/UI 797 文件、7816 通过、10 跳过；类型与完整构建通过。
- 16 项相关桌面回归、修正后的 6 项复验、最终 5 项专项；实际新增图片压力 PDF 和鼠标选字验证。
- 25 MiB 以上、OCR、千文献全文索引、跨平台/低配机、真正 OS 冷启动、进程总体内存优化尚未验收；保持规格定义的限制。没有必要重跑真实内核，因为未改执行器。
- 并非计划中每个潜在竞态都单独做延迟注入；旧文档结果隔离按源码自审及文件切换桌面流程验证，不把它说成穷尽并发测试。
