# PDF Reading Memory Implementation Plan

> 使用 executing-plans 与 TDD 在原工作区逐项执行；用户已明确授权继续。不委派、不自动提交/合并。

**Goal:** 减少 PDF 解码临时内存，关闭释放内容并保证重开版本正确，获得可比较的桌面证据。

**Architecture:** 沿用既有文件预览协议、PDF.js worker 与阅读存储；只改解码器、App 关闭状态及页面清理。

**Tech Stack:** Electron, React, PDF.js, TypeScript, Vitest, Playwright。

- [x] 新建 e2e/pdf-reading-lifecycle.spec.ts：关闭期间替换源 PDF，点击旧草稿来源，必须重新读取并拒绝旧版本；旧实现红灯归档。
- [x] 同一基线运行 20 MiB PDF 的 3 次开/关，记录 worker/canvas、heap 与 working set、显式 GC；不以主进程 RSS 当作单个 PDF 内存。
- [x] tests/ui/pdf-bytes.test.ts：原生/兼容解码、全字节、padding、空白、边界块、非法输入；先确认红灯。实现 src/ui/pdf-bytes.ts 并接入 pdf-engine.ts。
- [x] App 收起 PDF 清空内容并失效读取票；pdf-page.tsx 卸载归零 canvas 缓冲；重开恢复位置与笔记，但按文件当前版本判定引文。
- [x] 定向单元、typecheck/build、实际 Electron 反例变绿；同夹具重复性能观测，保留较差样本。
- [x] 相关预览/阅读回归及完整 Node/UI；视检截图，更新使用说明、历史、路线专项与审查，核对 main 未改、临时状态清理。


2026-12-07 完成：定向 124 项及边界 8 项，完整 Node/UI 7824 通过/10 跳过；类型/构建、11 项相关 Electron、最后 2 项生命周期复验通过。正常关闭和显式 GC 样本均保留；不宣称长期内存或全量数据零留存。见[验收记录](../../reviews/2026-12-07-pdf-reading-memory.md)。
