/** Shared by the creation dialog, file setup, permission gate and planning tools. */
export const 原始数据目录 = "data/raw"
export const 方案目录 = "analysis/plans"
export const 图目录 = "results/figures"
export const 旧图目录 = "figures"
export const 表目录 = "results/tables"
export const 脚本目录 = "analysis/scripts"
export const 科研目录 = [原始数据目录, "data/processed", 脚本目录, 图目录, 表目录] as const

export const 我们写的指令文件 = "AGENTS.md"
export const pi会读的指令文件 = [
  "AGENTS.override.md", 我们写的指令文件, "AGENTS.MD", "CLAUDE.md", "CLAUDE.MD",
] as const

export function 项目约定(plots: string = 图目录) {
  return `## 产物落位

请遵循本项目已有的路径约定。新文件按以下用途保存，缺少的目录在首次使用时创建。

- 原始输入放在 \`${原始数据目录}/\`，保留原件，禁止修改、移动或删除。外部只读数据可记录来源及版本，无需复制。
- 清洗、合并和转换后的数据放在 \`data/processed/\`。
- 可复用的分析脚本放在 \`${脚本目录}/\`，按运行顺序命名，使用相对路径。
- 图形放在 \`${plots}/\`，统计表放在 \`${表目录}/\`。
- 模型、报告、笔记本按需分别保存到 \`results/models/\`、\`results/reports/\`、\`analysis/notebooks/\`。
- 批准的方案由 DAWN 存入 \`${方案目录}/\`。文献工具使用 \`outputs/literature/\`，交付工具使用 \`outputs/delivery/\`。
- 远端下载按服务器放入 \`remote/<服务器>/\`。项目说明、环境和配置文件可放在根目录。

## 数据检查与复现

使用 inspect_data 或 R、Python 检查数据结构、缺失值与分布，避免用 read 将 CSV、TSV 或 Excel 原始数据整段读入对话。

正式分析请保留脚本。按实际执行记录更新 README.md 中的输入版本、字段与单位、运行命令、依赖版本、参数和随机种子，注明每份结果对应的输入与脚本。未经重跑核对的结果标为未验证。保留已有说明，未知信息不要推测。
`
}
export const 约定正文 = 项目约定()

export function 项目说明模板(plots: string = 图目录) {
  return `# 数据分析项目

## 研究目的

待补充研究问题、范围和分析单位。

## 数据来源与字典

原始数据保留在 \`${原始数据目录}/\` 或原有只读位置。衍生数据放在 \`data/processed/\`。
记录来源、版本或获取日期、使用限制和样本标识。原始数据请单独备份。

| 数据文件 | 字段 | 含义 | 单位 | 缺失值编码 |
| --- | --- | --- | --- | --- |

## 运行环境与执行步骤

记录实际使用的解释器、软件包版本和依赖文件。脚本放在 \`${脚本目录}/\`，从项目根目录运行。

| 顺序 | 输入与版本 | 脚本及运行命令 | 参数与随机种子 | 输出文件 |
| --- | --- | --- | --- | --- |

## 结果与验证

图形放在 \`${plots}/\`，统计表放在 \`${表目录}/\`。逐项记录生成脚本、检查方法和实际验证结果。

当前尚未记录复现验证。
`
}

// Review also finds ignored outputs in earlier layouts and optional directories.
export const 审阅目录 = [...科研目录, 旧图目录, "results/models", "results/reports", "analysis/notebooks", "literature", "outputs/literature", "outputs/delivery"] as const
