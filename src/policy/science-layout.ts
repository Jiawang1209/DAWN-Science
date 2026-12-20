/** Shared by the creation dialog, file setup, permission gate and planning tools. */
export const 原始数据目录 = "data/raw"
export const 方案目录 = "analysis/plans"
export const 图目录 = "results/figures"
export const 旧图目录 = "figures"
export const 表目录 = "results/tables"
export const 脚本目录 = "analysis/scripts"
export const 报告目录 = "results/reports"
export const 科研目录 = [原始数据目录, "data/processed", 脚本目录, 图目录, 表目录, 报告目录] as const

export const 我们写的指令文件 = "AGENTS.md"
export const pi会读的指令文件 = [
  "AGENTS.override.md", 我们写的指令文件, "AGENTS.MD", "CLAUDE.md", "CLAUDE.MD",
] as const

export function 项目约定(plots: string = 图目录, publishing = true) {
  return `## 产物落位

请遵循本项目已有的路径约定。新文件按以下用途保存，缺少的目录在首次使用时创建。

- 原始输入放在 \`${原始数据目录}/\`，保留原件，禁止修改、移动或删除。外部只读数据可记录来源及版本，无需复制。
- 清洗、合并和转换后的数据放在 \`data/processed/\`。
- 可复用的分析脚本放在 \`${脚本目录}/\`，按运行顺序命名，使用相对路径。
- 图形放在 \`${plots}/\`，统计表放在 \`${表目录}/\`。
- 模型、笔记本按需分别保存到 \`results/models/\`、\`analysis/notebooks/\`。
- 批准的方案由 DAWN 存入 \`${方案目录}/\`。文献工具使用 \`outputs/literature/\`，交付工具使用 \`outputs/delivery/\`。
- 远端下载按服务器放入 \`remote/<服务器>/\`。项目说明、环境和配置文件可放在根目录。

## 数据检查与复现

使用 inspect_data 或 R、Python 检查数据结构、缺失值与分布，避免用 read 将 CSV、TSV 或 Excel 原始数据整段读入对话。

正式分析请保留脚本。多步分析使用 run_code 的 analysisStep 指定步骤名称和顺序，提供 inputPaths。每步用简短注释写明目的、方法和参数，打印可公开的样本量、统计量、单位及检查结果，避免打印原始明细、隐私或凭据。脚本和图表用稳定文件名。
R 和 Python 脚本只计算和输出统计结果、表格及图形。不要把结果解读、结论或局限性写进脚本打印。根据实际运行结果在对话中解读。
${publishing ? 'DAWN 记录实际执行。仅在用户点击「生成报告」后，DAWN 才更新 README.md 的分析进度和 results/reports/ 下的分步报告、分析总报告。只在自动区外补充研究问题、数据字典、依赖版本、方法依据、解读与限制。不要将未验证的结果写为已复现，未知信息不要推测。' : '在 README.md 中记录实际完成的分析步骤与复现命令，报告放入 results/reports/。不要将未验证的结果写为已复现。'}
`
}
export const 约定正文 = 项目约定()

export function 项目说明模板(plots: string = 图目录, publishing = true) {
  return `# 数据分析项目

## 研究目的

待补充研究问题、范围和分析单位。

<!-- dawn:analysis:start -->
## 分析进度

${publishing ? '点击「生成报告」后，这里将列出分析步骤和总报告。' : '记录实际执行的分析步骤、复现命令和报告路径。'}
<!-- dawn:analysis:end -->

## 数据来源与字典

原始数据保留在 \`${原始数据目录}/\` 或原有只读位置。衍生数据放在 \`data/processed/\`。
记录来源、版本或获取日期、使用限制和样本标识。原始数据请单独备份。

| 数据文件 | 字段 | 含义 | 单位 | 缺失值编码 |
| --- | --- | --- | --- | --- |

## 运行环境与复现说明

补充实际使用的依赖文件、软件包版本和必要配置。脚本放在 \`${脚本目录}/\`，从项目根目录运行。

图形放在 \`${plots}/\`，统计表放在 \`${表目录}/\`。在报告的自动区外补充结果解读和独立复现结论。
`
}

// Review also finds ignored outputs in earlier layouts and optional directories.
export const 审阅目录 = [...科研目录, 旧图目录, "results/models", "analysis/notebooks", "literature", "outputs/literature", "outputs/delivery"] as const
