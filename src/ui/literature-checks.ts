import { t } from "./i18n/index.js"

// Review cues, not a statistical validator. Never infer an estimator from a
// caption alone. Preserve the user's convention and require an explicit check.
export function literatureChecks(text: string, figure = false) {
  const checks: string[] = []
  if (/as follows\s*[:：]|公式如下/i.test(text)) checks.push(t("若摘录只说“公式如下”却缺少公式，请注明哪些定义有原文支持、哪些是需回看原页的常用约定。"))
  if (/Shannon|Simpson|Pielou|香农|辛普森|均匀度/i.test(text)) {
    checks.push(
      t(
        "多样性：先检查总丰度。Shannon 只对正比例取对数，零项贡献为 0。区分 D = Σp²、1−D 和 1/D，逐列核对名称与公式。物种数不足 2 时标记 Pielou 未定义。",
      ),
    )
  }
  if (/\b(?:random forest|RandomForest\w*|cross[- ]validation)\b|随机森林|交叉验证/i.test(text)) {
    checks.push(t("模型验证：检查重复样点与分组泄漏。变量选择与调参应在训练折内完成，区分训练集和独立验证指标。"))
  }
  if (figure)
    checks.push(t("图形：用项目观测重新计算拟合与误差。确认分组、缺失值和每组样本数，区分 SD、SE 与置信区间。"))
  return checks
}
export function reviewCue(code: string, figure: boolean) {
  // A recognizable unmasked product deserves a specific warning. Show raw
  // expression concerns as questions, since masking may occur in earlier code.
  if (/\b([a-zA-Z_]\w{0,64})\s*\*\s*(?:np\.|numpy\.)?log\s*\(\s*\1\s*\)/.test(code))
    return t(
      "发现 p × log(p) 写法。请核对是否先排除了零比例，否则 Shannon 可能变成 NaN。另请核实 Simpson 列使用 D、1−D 还是 1/D。",
    )
  if (figure && /(?:==|!=)\s*['"][^'"\n]+['"]/.test(code))
    return t("检测到固定的分组取值。请与项目数据核对，避免空分组或漏掉观测；建议由数据动态获取类别。")
  return (
    literatureChecks(code, figure).join(" ") ||
    t("请核对原文参数、单位、输入数据和输出路径，确认没有直接沿用论文中的结果。")
  )
}
