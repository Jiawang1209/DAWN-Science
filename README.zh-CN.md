<div align="center">

<img src="packaging/icon.png" width="82" alt="DAWN Science">

# DAWN Science v1.2.0

**面向科研的开源桌面工作台，支持 R、Python 和多智能体协作。**

把论文收进文献库，核对原文里的方法和图表，再用自己的数据做分析。从一张结果图，可以追溯到生成它的脚本与数据。

[English](README.md) · [官方网站](https://jiawang1209.github.io/DAWN-Science/) · [下载桌面版](https://github.com/Jiawang1209/DAWN-Science/releases) · [快速开始](https://jiawang1209.github.io/DAWN-Science/guide/start.html) · [使用手册](https://jiawang1209.github.io/DAWN-Science/guide/index.html) · [科研示例](https://jiawang1209.github.io/DAWN-Science/guide/biomass.html)

</div>

![DAWN Science 实机界面，左侧为项目，中间为研究会话，右侧为文件和图表预览](website/assets/workbench.png)

*实机界面。示例使用模拟样地数据和预设问答，图形由 Python 实际生成。*

## 第一次使用，先核对一个算得清的结果

1. [安装桌面版](https://github.com/Jiawang1209/DAWN-Science/releases)，通过首次引导或「设置 → 模型服务」连接模型。
2. 将[练习目录](website/examples/biomass/)中的两个 CSV 复制到新文件夹。在首页选择「打开项目」，选中这个文件夹。
3. 检查工作目录、工具权限和解释器，在会话中发送以下任务。

> 用 Python 读取 plots-a.csv，用 R 读取 plots-b.csv。分别统计 biomass 列的有效数、缺失数和平均生物量，单位为 g/m²。跳过 NA，保留真实零值。原表保持不变，另存两份脚本和结果表。

A 组有 2 条有效记录，均值为 **15 g/m²**。B 组有 4 条，均值为 **21 g/m²**。如果 A 组算出 10，先看缺失值有没有计入分母。[查看计算过程和参考脚本](website/guide/biomass.md)

## 文献库与深度解析

**图 1 中，为什么 A 组只有两个点？** [草地样地简报](website/examples/biomass/Grassland-biomass.pdf)写着 A 组布设了 3 个样方。第 1 页的方法段说明，缺测的样方不参与均值计算。脚本中 A 组的分母应当是 2。

![DAWN Science 文献模式，左侧按专题找论文，中间对照有效样方数，右侧高亮图 1 的图注](website/assets/literature.png)

| 你正在做什么 | 从哪里开始 |
| --- | --- |
| 整理课题文献 | 首页 → **文献模式**。导入 PDF、BibTeX 或 RIS，在[全部文献](website/assets/library.png)按列排序，查看摘要和全文状态，勾选论文加入专题。 |
| 精读一篇论文 | 双击题名，在中间提问。点击回答中的来源编号回到 PDF，用[深度解析](website/assets/literature-methods.png)找方法、参数和原句，核对页码后保存摘录。 |
| 准备综述或 Meta 分析 | 勾选多篇后点「跨篇提问」，比较设计和结论。用「对照提取」核对样本量、单位和误差类型，按研究分组后导出数据。 |
| 参考论文改自己的图 | 在项目「文件」中右键 PDF → **在文献坞精读**。框选图表，放在 IDE 旁，[对照当前脚本](website/assets/literature-revision.png)。先审阅 R 或 Python 代码的差异，再决定是否应用和运行。 |

![会话中的 Python 结果、绘图脚本和固定在 IDE 旁的原文图 1](website/assets/literature-project.png)

在[样地练习](website/examples/biomass/)中，先运行 [compare.py](website/examples/biomass/compare.py) 查看两种分母的影响，再用 [figure1.py](website/examples/biomass/figure1.py) 复画散点与均值线。用同一份 CSV，应该得到 **6 个点、两条均值线**。文献问答可跟随会话模型，也可单独选模型。建库、阅读、标注和运行参考脚本均可在本机完成。

[从建库到对照改图的完整练习](website/guide/literature.md) · [PDF 选文、翻译与标注](website/guide/reading.md)

## 按研究任务使用 DAWN

| 你想做什么 | 在工作台里怎么做 |
| --- | --- |
| [跟踪多步研究任务](website/guide/goals.md) | 在会话中核对任务清单，用 `/goal` 写清交付物和验收条件，暂停后可继续。 |
| [检查一段分析代码](website/guide/ide.md) | 从会话打开脚本，修改并运行选区。内核运行期间，可以在[笔记本](website/guide/notebook.md)里继续检查变量。 |
| [用 R 分析微生物网络](website/guide/network.md) | 在 ggNetView 中构建关联网络，找出连接最多的节点，调整相关阈值后复算。 |
| [用 Python 筛选模型](website/guide/iris.md) | 用五折交叉验证比较 15 个分类模型，再用留出的鸢尾花样本检验入选模型。 |
| [核对一条文献引用](website/guide/reading.md) | 选中 PDF 原文，把引文和页码带回会话，再回到原页核对数字、单位和研究条件。 |
| [安排多位成员协作](website/guide/team.md) | 在「团队」坞生成安排，回到会话的方案卡批准。跟踪并行执行、退回和复审，在原会话查看汇总。 |
| [交付可复查的结果](website/guide/results.md) | 查看执行记录，保留文件版本，整理分析脚本、图表和说明。 |
| [使用服务器计算](website/guide/remote.md) | 打开 SSH 项目，选择远端解释器，让计算在数据所在的服务器上运行。 |

**四角色科研协作**　Planner 根据依赖安排一条或两条分支。用户批准后，Orchestrator 调度 Worker，Reviewer 分支审阅并可要求返工。各角色默认沿用当前会话的模型，也可以单独指定。此流程中的隔离代码执行目前依赖 macOS 进程沙箱。

## 运行环境和数据

- 桌面版无需单独安装 Node.js。按[发行页](https://github.com/Jiawang1209/DAWN-Science/releases)列出的系统、处理器架构和签名说明选择安装包。
- 使用笔记本或从编辑器运行代码时，在对应环境安装 `ipykernel` 或 `IRkernel`。远端计算需要在服务器上准备相应环境。
- 本地项目的文件保存在本机。使用外部模型和在线工具时，消息、附件内容或工具结果可能发给相关服务。处理受限数据前，先检查[模型与权限](website/guide/models.md)。

## 参与开发

使用 Node.js 22.22.2 及以上的 22.x、24.15.0 及以上的 24.x，或 26 及以上版本。

```sh
git clone https://github.com/Jiawang1209/DAWN-Science.git
cd DAWN-Science
npm ci
npm run app
```

用 `npm run dev:mock` 启动隔离的模拟模型会话，用 `npm test` 运行自动化测试，用 `npm run test:e2e` 验证桌面流程。

[官网与手册源码](website/README.md) · [终端与 CLI](docs/CLI.md) · [Skills](docs/skills.md) · [MCP](docs/mcp.md) · [反馈问题](https://github.com/Jiawang1209/DAWN-Science/issues)

DAWN 取自 **Data Agent Workbench with Notebooks**。项目采用 Electron、React、TypeScript 和 [pi](https://github.com/earendil-works/pi) 智能体工具包。

Copyright © 2026 DAWN Science contributors · [AGPL-3.0-or-later](LICENSE)
