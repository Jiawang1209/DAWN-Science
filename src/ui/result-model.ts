import { 文件类按名字 } from "./file-kind.js"
import type { Artifact } from "../protocol/index.js"
import type { ArtifactList } from "./state/catalog.js"
import { t } from "./i18n/index.js"

export type ResultFileRef = Pick<Artifact, "path" | "kind"> & Partial<Artifact>
export type ResultCategory = "figures" | "tables" | "reports" | "scripts" | "all"
export const categories = (): Record<ResultCategory, string> => ({
  figures: t("图形"),
  tables: t("表格"),
  reports: t("报告"),
  scripts: t("脚本"),
  all: t("全部文件"),
})

export function resultCategory(file: ResultFileRef): ResultCategory {
  if (file.kind === "image") return "figures"
  if (file.kind === "table") return "tables"
  if (["markdown", "pdf"].includes(file.kind) || /\.(?:html?|docx?)$/i.test(file.path)) return "reports"
  if (
    ["shell", "notebook"].includes(file.kind) ||
    (file.kind === "code" && !/\.(json|toml|ya?ml|css|scss|bib|tex)$/i.test(file.path))
  )
    return "scripts"
  return "all"
}

export function fileRef(path: string): ResultFileRef {
  const kind = 文件类按名字(path.split("/").pop()!, "file")
  return { path, kind: kind === "dir" ? "other" : kind }
}

// A classification hint only. Never infer ownership or a source script from a filename.
export function resultStage(path: string): string {
  const name = path.toLowerCase()
  if (/(?:^|[^a-z])(?:pca|qc|fastqc|multiqc|correlation|quality)(?:[^a-z]|$)|质控|样本相关/.test(name))
    return t("样本质控")
  if (/(?:^|[^a-z])(?:go|gsea|kegg|enrich\w*)(?:[^a-z]|$)|富集/.test(name)) return t("功能富集")
  if (/volcano|deseq|(?:^|[^a-z])(?:deg[s]?|de|ma_plot)(?:[^a-z]|$)|火山图|差异表达/.test(name))
    return t("差异表达")
  if (/phylogen|phylo_tree|进化树|系统发育/.test(name)) return t("系统发育")
  if (/motif|domain|基序|结构域/.test(name)) return t("结构特征")
  if (/heatmap|heat_map|热图/.test(name)) return t("热图")
  return path.slice(0, path.lastIndexOf("/") + 1) || t("（工作区根）")
}

const stageOrder = () => [t("样本质控"), t("差异表达"), t("功能富集")]
export function compareStages(a: string, b: string) {
  const order = stageOrder()
  const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length)
  return rank(a) - rank(b) || a.localeCompare(b)
}

export function representativeFigures<T extends ResultFileRef>(files: T[]): T[] {
  const images = files.filter((f) => f.kind === "image" && f.exists !== false)
  if (images.length <= 4) return images
  const first = new Map<string, T>()
  for (const image of images) {
    const stage = resultStage(image.path)
    if (!first.has(stage)) first.set(stage, image)
  }
  const priority = stageOrder().flatMap((stage) => first.get(stage) ?? [])
  return [...new Set([...priority, ...first.values(), ...images])].slice(0, 3)
}

export function resultSource(data: ArtifactList, path: string) {
  return data.analysisSteps?.find((step) => step.outputs.includes(path))
}
