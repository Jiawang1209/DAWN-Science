# PDF 选段操作归位实施计划

使用 executing-plans，在现有隔离分支串行执行；不自动提交、合并或替换正式 App。

**目标：** 右侧选字后选择提问、翻译、提炼，中间原会话接收带来源的问题草稿。

**方案：** 复用 PdfReader 的浮条、quotePdf 的 question 参数及既有 draft/source 桥接。移除中间的重复快捷按钮与已无用途的替换状态。

- [x] 修改 `e2e/pdf-selection-ask.spec.ts`，覆盖右侧直接翻译与提炼、保留草稿、无自动发送、无中间快捷按钮；运行并确认原实现失败。
- [x] 修改 `src/ui/pdf-reader.tsx` 中的浮条；清理 `src/ui/views.tsx`、旧组件测试及 CSS；无会话时禁止提问及快捷操作。高亮、划线改为有可访问名称和提示的图标。
- [x] 验证类型、构建、UI/i18n/引用单测；153 项单测和 10 个真实 Electron 场景通过，检查明暗与窄宽截图。浮条高度在两种布局中均不超过 44px。
- [x] 更新阅读指南与验收记录，保留真实证据及已知性能边界，见 `docs/reviews/2026-12-08-pdf-context-actions.md`。
