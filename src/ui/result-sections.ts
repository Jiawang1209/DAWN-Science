import type { Cell } from "../protocol/notebook-cells.js"
import type { DisplayedArtifact } from "./artifact-list.js"
import type { ProgressRow } from "./result-progress.js"
import type { AnalysisStep } from "./conversation-code.js"
import { compareStages, resultStage } from "./result-model.js"
import { t } from "./i18n/index.js"

export type ResultSection = {
  id: string
  title: string
  step?: AnalysisStep | undefined
  progress?: ProgressRow
  files: DisplayedArtifact[]
  kernel?: boolean
}

const naturalOrder = new Intl.Collator(undefined, { numeric: true })

// Only the session ledger can associate a script, summary or interpretation
// with its outputs. Untracked files stay in explicitly labelled fallback groups.
export function resultSections(
  entries: DisplayedArtifact[],
  rows: readonly ProgressRow[],
  plots: readonly Cell[],
) {
  const sections: ResultSection[] = []
  const remaining = new Map(entries.map((file) => [file.path, file]))
  for (const progress of rows) {
    const { step, id, title } = progress
    const files: DisplayedArtifact[] = []
    for (const path of step?.outputs ?? []) {
      const file = remaining.get(path)
      if (file) files.push(file)
      remaining.delete(path)
    }
    sections.push({ id, title, step, files, progress })
  }
  // An output used as a script later is still owned by the producing step.
  for (const section of sections) {
    const script = section.step?.script
    if (!script) continue
    const file = remaining.get(script)
    if (file) section.files.push(file)
    remaining.delete(script)
  }
  // A scoped tool id or route id can place a file even without a project report index.
  const byTool = new Map<string, ResultSection>(),
    byRoute = new Map<string, ResultSection>()
  for (const section of sections) {
    const progress = section.progress
    if (progress?.routeStep) byRoute.set(progress.routeStep, section)
    if (!section.step) for (const id of progress?.tools ?? []) byTool.set(id, section)
  }
  for (const file of remaining.values()) {
    const owner =
      "bornToolCallId" in file && file.bornToolCallId
        ? byTool.get(file.bornToolCallId)
        : "stepIds" in file && file.stepIds.length === 1
          ? byRoute.get(file.stepIds[0]!)
          : undefined
    if (!owner) continue
    owner.files.push(file)
    remaining.delete(file.path)
  }
  const fallback = new Map<string, ResultSection>()
  for (const file of remaining.values()) {
    const title = resultStage(file.path)
    const group = fallback.get(title) ?? { id: "path:" + title, title, files: [] as DisplayedArtifact[] }
    group.files.push(file)
    fallback.set(title, group)
  }
  sections.push(...[...fallback.values()].sort((a, b) => compareStages(a.title, b.title)))
  // Link unsaved plots by execution identity. The file-type view keeps the full gallery.
  const cellOwner = new Map<string, string>()
  for (const section of sections) {
    const { progress } = section
    if (progress?.itemId) cellOwner.set(progress.itemId, section.id)
    if (progress?.routeStep) for (const id of progress.tools ?? []) cellOwner.set(id, section.id)
  }
  const bySection = new Map<string, Cell[]>()
  for (const cell of plots) {
    const id = cellOwner.get(cell.id) ?? "kernel"
    const group = bySection.get(id) ?? []
    group.push(cell)
    bySection.set(id, group)
  }
  if (bySection.has("kernel")) sections.push({ id: "kernel", title: t("会话图形"), files: [], kernel: true })
  return sections.map((section) => ({
    ...section,
    cells: bySection.get(section.id) ?? [],
    images: section.files
      .filter((file) => file.kind === "image")
      .sort((a, b) => naturalOrder.compare(a.path, b.path)),
  }))
}
