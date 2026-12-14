import { readRules, ruleKey, maxRules, type ResearchRule } from "./research-rules.js"
import { useContext, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { CodeEditingContext } from "./code-editing-context.js"
import { AnalysisMemory } from "./analysis-memory.js"
import { Button } from "./primitives.js"
import { t } from "./i18n/index.js"

export function ProjectNotes({ closeMenu }: { closeMenu: () => void }) {
  const links = useContext(CodeEditingContext)?.results
  const [open, setOpen] = useState<string>()
  const [showRules, setShowRules] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState("")
  const key = links?.projectKey
  useLayoutEffect(() => {
    const el = dialog.current
    if (!el || !open) return
    el.showModal()
    return () => el.close()
  }, [open, key])
  if (!key || !links?.insertNote) return null
  return (
    <>
      <Button
        variant="ghost"
        size="inline"
        role="menuitem"
        tabIndex={-1}
        onClick={() => {
          closeMenu()
          setError("")
          setShowRules(false)
          setOpen(key)
        }}
      >
        {t("项目研究笔记")}
      </Button>
      {open === key &&
        createPortal(
          <dialog
            ref={dialog}
            className="project-notes"
            aria-label={t("项目研究笔记")}
            onKeyDown={(event) => event.stopPropagation()}
            onCancel={() => setOpen(undefined)}
          >
            <div className="studio-row">
              <div className="note-switch">
                <Button size="sm" variant="ghost" aria-pressed={!showRules} onClick={() => setShowRules(false)}>
                  {t("项目研究笔记")}
                </Button>
                <Button size="sm" variant="ghost" aria-pressed={showRules} onClick={() => setShowRules(true)}>
                  {t("项目研究规则")}
                </Button>
              </div>
              <Button
                size="sm"
                variant="ghost"
                aria-label={t("关闭项目笔记")}
                onClick={() => setOpen(undefined)}
              >
                ×
              </Button>
            </div>
            <div hidden={showRules}>
              <AnalysisMemory
                key={key}
                session={key}
                project
                cells={links.cells ?? []}
                labels={new Map(links.store.$runs.get().map((r) => [r.cellId ?? "", r.label]))}
                ask={(text) => {
                  if (links.insertNote?.(text)) setOpen(undefined)
                  else setError(t("请先处理输入框中的脚本或结果请求"))
                }}
              />

              {error && <p role="alert">{error}</p>}
            </div>
            <div hidden={!showRules}>
              <ProjectRules key={key + "-rules"} project={key} />
            </div>
          </dialog>,
          document.body,
        )}
    </>
  )
}

function ProjectRules({ project }: { project: string }) {
  const [rules, setRules] = useState(() => readRules(project))
  const [index, setIndex] = useState<number | undefined>()
  const [text, setText] = useState("")
  const [source, setSource] = useState("")
  const [auto, setAuto] = useState(false)
  const [notice, setNotice] = useState("")
  function edit(i?: number) {
    setIndex(i)
    const rule = i === undefined ? undefined : rules[i]
    setText(rule?.text ?? "")
    setSource(rule?.source ?? "")
    setAuto(rule?.auto ?? false)
    setNotice("")
  }
  function store(next: ResearchRule[]) {
    if (next.length > maxRules) {
      setNotice(t("研究规则已达上限，请精简后保存"))
      return
    }
    try {
      if (JSON.stringify(readRules(project)) !== JSON.stringify(rules)) {
        setNotice(t("项目规则已在其他窗口修改，请重新打开笔记"))
        return
      }
      if (next.length) localStorage.setItem(ruleKey(project), JSON.stringify(next))
      else localStorage.removeItem(ruleKey(project))
      setRules(next)
      edit()
    } catch {
      setNotice(t("无法写入本机存储"))
    }
  }
  return (
    <div className="project-rules">
      {index === undefined && (
        <>
          {rules.map((r, i) => (
            <div key={i}>
              <strong>{r.text}</strong>
              <div className="hint">
                {r.source} · {new Date(r.at).toLocaleDateString()} ·{" "}
                {r.auto ? t("自动附带已开启") : t("仅保存到本机")}
              </div>
              <Button size="sm" variant="ghost" onClick={() => edit(i)}>
                {t("调整此规则")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => store(rules.filter((_, n) => n !== i))}>
                {t("移除此规则")}
              </Button>
            </div>
          ))}
          {rules.length < maxRules && (
            <Button size="sm" variant="ghost" onClick={() => edit(-1)}>
              + {t("新增约定")}
            </Button>
          )}
        </>
      )}
      {index !== undefined && (
        <>
          <input
            className="control"
            aria-label={t("分组、单位或分析约定")}
            placeholder={t("分组、单位或分析约定")}
            maxLength={300}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <input
            className="control"
            aria-label={t("规则来源（可选）")}
            placeholder={t("规则来源（可选）")}
            maxLength={80}
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
          <label>
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            {t("本项目主对话的普通消息自动附带此规则")}
          </label>
          <Button
            size="sm"
            disabled={!text.trim()}
            onClick={() => {
              const next = rules.slice()
              next[index === -1 ? next.length : index] = {
                text: text.trim(),
                source: source.trim(),
                auto,
                at: Date.now(),
              }
              store(next)
            }}
          >
            {index < 0 ? t("记录研究规则") : t("更新研究规则")}
          </Button>

          <Button size="sm" variant="ghost" onClick={() => edit()}>
            {t("放弃规则更改")}
          </Button>
        </>
      )}
      {notice && <p role="alert">{notice}</p>}
    </div>
  )
}
