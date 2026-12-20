/** Preflight failures are distinct from write failures. No files have changed yet. */
export class LayoutPreviewError extends Error {
  constructor(readonly conflicts: readonly string[]) {
    super(conflicts.length
      ? "路径冲突，未写入任何内容。请检查 " + conflicts.join("、")
      : "项目内容已变化，请重新预览。")
  }
}

export function checkLayoutPreview(plan: { conflicts: readonly string[]; revision: string }, expected: string) {
  if (plan.conflicts.length || plan.revision !== expected) throw new LayoutPreviewError(plan.conflicts)
}
