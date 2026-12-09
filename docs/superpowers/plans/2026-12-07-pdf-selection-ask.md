# PDF Selection Ask Implementation Plan

> 在已有独立分支使用 TDD 和 executing-plans 单线实施；用户已授权，不自动提交/合并/发布。

**Goal:** PDF 选段可以先写问题、携带页码来源回到主或侧边 AI 草稿，并保留原有内容。

**Architecture:** 独立 PdfSelectionQuestion 组件、既有 selection-quotes/drafts、App 导航和 PDF 来源；复用现有模型会话。

**Tech Stack:** Electron, React, TypeScript, PDF.js, Vitest, Playwright。

- [ ] 先补红灯：state/selection-quotes 的原草稿追加与失败原子性；PdfSelectionQuestion 的输入/快捷问题/取消/失败/防重复/IME；DOM 选择同页、跨页/空选/超长。
- [ ] 实现问题卡、source 草稿追加函数、quotePdf 可选 question 和主对话回调；App 统一聚焦导航，侧边复用异步目标守卫。
- [ ] PdfReader 接入向 AI 提问按钮和选区验证，取消/错误保持上下文；样式/英文目录与设计契约检查。
- [ ] e2e/pdf-selection-ask.spec.ts：真实鼠标选字、主/侧草稿与焦点、不自动发送、手动问答与来源回跳、跨页及 Escape、暗色窄窗。先保留缺入口反例。
- [ ] 类型/构建、相关桌面/文献/来源回归、完整 Node/UI；视检截图和单线自审，更新用户说明/历史/路线/验收，核对 main 和临时根收尾。
