import type { ReactNode } from "react"
import type { DisplayedArtifact } from "./artifact-list.js"
import { ResultState } from "./result-progress-strip.js"
import { Reading, SavedReading } from "./conversation-code.js"
import { t, tf } from "./i18n/index.js"
import { Button } from "./primitives.js"
import { resultCategory } from "./result-model.js"
import type { resultSections } from "./result-sections.js"
import type { ResultLinks } from "./science-results.js"

export type ResultView = "steps" | "types" | "report" | "icons" | "details"

export function ResultViewButtons({ view, change }: { view: ResultView; change: (mode: ResultView) => void }) {
  const modes = { steps: t("按分析步骤"), types: t("按文件类型"), report: t("分析报告") }
  return (
    <nav className="result-views" aria-label={t("结果视图")}>
      {(Object.keys(modes) as (keyof typeof modes)[]).map((mode) => (
        <Button key={mode} variant="ghost" size="sm" aria-pressed={mode === view} onClick={() => change(mode)}>
          {modes[mode]}
        </Button>
      ))}
      <span className="result-layout-divider" aria-hidden="true" />
      {(["icons", "details"] as const).map((mode) => {
        const label = mode === "icons" ? t("图标视图") : t("详细列表")
        return (
          <Button key={mode} variant="ghost" size="icon" aria-pressed={mode === view}
            aria-label={label} data-tooltip={label} onClick={() => change(mode)}>
            <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor"
              strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              {mode === "icons" ? [3, 11.5].flatMap(x => [3, 11.5].map(y =>
                <rect key={x + "," + y} x={x} y={y} width="5.5" height="5.5" rx="1.2" />
              )) : <path d="M3 5h1m4 0h9M3 10h1m4 0h9M3 15h1m4 0h9"/>}
            </svg>
          </Button>
        )
      })}
    </nav>
  )
}

type Sections = ReturnType<typeof resultSections>
type ViewProps = {
  sections: Sections
  onRevealRun?: ((itemId: string) => void) | undefined
  galleryFor: (cells: Sections[number]["cells"]) => ReactNode
  kernelPlotCount: number
  thumbnails: (files: DisplayedArtifact[]) => ReactNode
  rows: (files: DisplayedArtifact[], dir?: string) => ReactNode
}

const number = (index: number) => String(index + 1).padStart(2, "0")

function StepStatus({ section }: { section: Sections[number] }) {
  return section.progress ? <ResultState state={section.progress.state} /> : null
}

function StepDetails({ section, reveal }: { section: Sections[number]; reveal: ViewProps["onRevealRun"] }) {
  const { progress, step } = section
  const detail = progress?.detail
  const itemId = progress?.itemId
  return (
    <>
      {detail && detail !== step?.summary && (
        <p className="result-error-detail" data-authored="1">
          {detail}
        </p>
      )}
      {itemId && reveal && (
        <Button size="xs" variant="text" onClick={() => reveal(itemId)}>
          {t("查看运行记录")}
        </Button>
      )}
    </>
  )
}

export function ResultSteps({
  sections,
  galleryFor,
  onRevealRun,
  thumbnails,
  rows,
  expanded,
  toggle,
}: ViewProps & {
  expanded: Record<string, boolean>
  toggle: (id: string, open: boolean) => void
}) {
  return (
    <div className="result-steps">
      {sections.map((section, i) => {
        const { id, step, files, images, title, kernel, progress } = section
        if (kernel) return <div key={id}>{galleryFor(section.cells)}</div>
        const expandable = Boolean(
          section.cells.length ||
            files.length ||
            step ||
            progress?.summary ||
            progress?.detail ||
            (progress?.state !== "done" && progress?.itemId && onRevealRun),
        )
        const open =
          expandable &&
          (expanded[id] ??
            (i < 2 ||
              progress?.state === "failed" ||
              progress?.state === "blocked" ||
              (!progress && sections.length <= 4)))
        const full = expanded["images:" + id] ?? false
        const scripts = step ? files.filter((file) => resultCategory(file) === "scripts") : []
        const rest = files.filter((file) => file.kind !== "image" && (!step || resultCategory(file) !== "scripts"))
        const showScripts = expanded["scripts:" + id] ?? (!images.length && !rest.length)
        return (
          <section className="artifacts-group result-step" key={id} data-state={progress?.state}>
            {progress?.extra && !sections[i - 1]?.progress?.extra && <p className="hint">{t("其他执行记录")}</p>}
            {!progress && (!i || sections[i - 1]?.progress) && <p className="hint">{t("按文件名和目录分组")}</p>}
            <h4>
              <Button
                size="inline"
                variant="ghost"
                disabled={!expandable}
                aria-expanded={expandable ? open : undefined}
                onClick={() => toggle(id, !open)}
              >
                <span className="result-chevron" aria-hidden="true">
                  {expandable ? "›" : ""}
                </span>
                <span className="result-number">{progress?.extra ? "·" : number(i)}</span>
                <span className="result-step-label" data-authored="1">
                  {title}
                </span>
                <StepStatus section={section} />
                {files.length > 0 && <span className="count">{files.length}</span>}
              </Button>
            </h4>
            {open && (
              <>
                {step && progress?.state !== "running" && (!files.length || step.failed) && (
                  <p className="result-summary" data-authored="1">
                    {step.summary}
                  </p>
                )}
                {progress?.summary && (
                  <p className="result-summary" data-authored="1">
                    {progress.summary}
                  </p>
                )}
                {(progress?.detail || (!step && progress?.state !== "done") || step?.failed) && (
                  <StepDetails section={section} reveal={onRevealRun} />
                )}
                {galleryFor(section.cells)}
                {thumbnails(images.length > 4 && !full ? images.slice(0, 2) : images)}
                {images.length > 4 && (
                  <Button
                    variant="text"
                    size="xs"
                    aria-expanded={full}
                    onClick={() => toggle("images:" + id, !full)}
                  >
                    {full ? t("收起图形") : tf("查看全部 {0} 张图", images.length)}
                  </Button>
                )}
                {rows(rest, !step && !title.endsWith("/") ? "" : undefined)}
                {!!scripts.length && (
                  <>
                    <Button
                      variant="ghost"
                      size="xs"
                      className="result-scripts"
                      aria-expanded={showScripts}
                      onClick={() => toggle("scripts:" + id, !showScripts)}
                    >
                      <span className="result-chevron" aria-hidden="true">
                        ›
                      </span>
                      {tf("相关脚本 · {0}", scripts.length)}
                    </Button>
                    {showScripts && rows(scripts)}
                  </>
                )}
              </>
            )}
          </section>
        )
      })}
    </div>
  )
}

export function ResultReport({
  sections,
  galleryFor,
  onRevealRun,
  kernelPlotCount,
  thumbnails,
  rows,
  title,
  links,
  chapter,
  select,
}: ViewProps & {
  title?: string | undefined
  links?: ResultLinks | undefined
  chapter: string | undefined
  select: (id: string) => void
}) {
  const index = Math.max(
    0,
    sections.findIndex((section) => section.id === chapter),
  )
  const current = sections[index]
  if (!current) return <p className="hint">{t("首个结果就绪后会显示在这里。")}</p>
  const { step, files, images, kernel } = current
  const cover = images.find((file) => file.exists !== false)
  const related = files.filter((file) => file !== cover)
  const figureCount = sections.reduce((sum, section) => sum + section.images.length, kernelPlotCount)
  const tableCount = sections.reduce(
    (sum, section) => sum + section.files.filter((file) => file.kind === "table").length,
    0,
  )
  return (
    <article className="result-report">
      <header>
        <h3 data-authored="1">{title || t("分析报告")}</h3>
        <p className="hint">
          {tf("{0} 个章节 · {1} 张图 · {2} 份表格", sections.length, figureCount, tableCount)}
        </p>
        {sections.length > 1 && (
          <select
            className="control"
            aria-label={t("报告章节")}
            value={current.id}
            onChange={(event) => select(event.target.value)}
          >
            {sections.map((s, i) => (
              <option key={s.id} value={s.id}>
                {number(i)}　{s.title}
              </option>
            ))}
          </select>
        )}
      </header>
      <h4>
        <span className="result-number">{number(index)}</span>
        <span data-authored="1">{current.title}</span> <StepStatus section={current} />
      </h4>
      {step?.method && (
        <p>
          <strong>{t("分析方法")}</strong>
          <span data-authored="1">{step.method}</span>
        </p>
      )}
      {galleryFor(current.cells)}
      {cover && <div className="result-report-cover">{thumbnails([cover])}</div>}
      {(step || current.progress?.summary) && (
        <p className="result-summary">
          <strong>{t("运行摘要")}</strong>
          <span data-authored="1">{step?.summary ?? current.progress?.summary}</span>
        </p>
      )}
      {!step && !kernel && !!files.length && <p className="hint">{t("仅有文件清单，未找到对应的运行摘要。")}</p>}
      {(current.progress?.itemId || current.progress?.detail) && (
        <StepDetails section={current} reveal={onRevealRun} />
      )}
      {step &&
        current.progress?.state === "done" &&
        !step.failed &&
        !step.stale &&
        (links?.conversation ? <Reading step={step} links={links} inReport /> : <SavedReading step={step} />)}
      {!!related.length && (
        <section>
          <h5>{t("相关文件")}</h5>
          {rows(related)}
        </section>
      )}
      {sections.length > 1 && (
        <footer>
          <Button size="sm" variant="ghost" disabled={index === 0} onClick={() => select(sections[index - 1]!.id)}>
            {t("上一章")}
          </Button>
          <span className="hint">
            {index + 1} / {sections.length}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={index === sections.length - 1}
            onClick={() => select(sections[index + 1]!.id)}
          >
            {t("下一章")}
          </Button>
        </footer>
      )}
    </article>
  )
}
