# 2026-12-12 脚本编辑回归

[使用说明](../脚本编辑-怎么用.md)

本轮测试在 macOS 上使用独立的 HOME、DAWN_CONFIG、DAWN_DB 和临时项目。Electron 从仓库构建启动。Python 和 R 使用本机 Jupyter 内核。模型由测试服务固定回复，检查请求内容、交互和变更范围，无法据此判断真实模型的质量、延迟或费用。

| 场景 | 检查内容 |
|---|---|
| 行内预测和局部改写 | 手动与自动预测、Tab 接受、Esc 取消、选区前后文保留 |
| 双栏和版本 | 两侧输入、主编辑区切换、符号定位、历史对比与恢复、导出与读回 |
| 多文件审阅 | 勾选文件及变更块、保留未采纳的原文、只改草稿。状态测试另查编号越界、重复编号、过期草稿和换行符 |
| Python 和 R | 同一内核按函数、行和段执行，检查内核对象、定位错误、审阅修复 |
| 既有路径 | 原稿对话、连续关联、生成插入、撤销、查找替换、换行、长脚本阅读、绘图及导出 |

## 发现和处理

- 选区修改时，延迟聚焦可能重置已存在的选择，导致输入框重复带入脚本。保留用户已有的焦点和选区，并在发送前检查重复请求。回归见 `tests/ui/focus-quoted-composer.test.ts`、`tests/ui/code-editor-state.test.ts` 和 `e2e/code-editor-ai.spec.ts`。
- 打开控制台时诊断栏曾重复显示错误。现在控制台显示原始信息，诊断栏保留定位和修复操作。回归见 `tests/ui/kernel-plot.test.tsx` 和 `e2e/code-studio.spec.ts`。

## 复测方式

在隔离的测试环境准备 Python 和 R 内核，执行 `npm run typecheck` 和 `npm run build`。用 `npx vitest run tests/ui/code-studio.test.ts tests/ui/code-editor-state.test.ts tests/ui/focus-quoted-composer.test.ts tests/ui/kernel-plot.test.tsx` 检查状态和界面，再用 `npx playwright test e2e/code-studio.spec.ts e2e/code-editor-ai.spec.ts --workers=1` 检查编辑流程。跨平台、真实模型和大项目长期内存占用仍需单独验证。

## 协同编程布局复测

- 单文件顶部保留一行，测试断言代码起始位置距离面板顶部小于 60 CSS 像素。双文件在 1280 × 808 窗口、2 倍像素比例下对比同一项目和脚本。三栏初版与精简版截图中，左侧脚本首行关键字的起始纵坐标分别为 739 和 299 像素，代码可用高度增加约 220 CSS 像素。
- 右栏和左栏同时选中时，从右栏带入对话，再切换到左栏并尝试重复带入，验证重复操作被拦截。发送原有请求后，审阅和应用只更新右栏。另测手动破坏已附上下文后不会追加另一份脚本。
- Python 与 R 真实内核验证输出进入对话可视区。R 绘图另测图片已加载、对话中可见、图形历史切换、放大及 PNG 和 SVG 导出。
- 本轮 16 个界面测试文件共 324 项通过。7 个桌面测试文件共 23 个不同场景，按场景合并修复后复测。范围包括脚本生成与修改、补全、换行、布局、关联和真实运行。未测试真实模型服务和其他操作系统。
