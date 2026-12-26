import { useContext } from "react"
import type { BundledLanguage } from "shiki"
import { t } from "./i18n/index.js"
import { CodeEditingContext } from './code-editing-context.js'
import { Button } from './primitives.js'
import { CodeLines, useScriptHighlight } from "./code-lines.js"
import { CODE_LANGUAGES } from "./code-languages.js"

const languages: Record<string, BundledLanguage> = {
  r: "r", py: "python", pyw: "python", js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "jsx",
  ts: "typescript", tsx: "tsx", json: "json", ipynb: "json", yaml: "yaml", yml: "yaml",
  html: "html", htm: "html", css: "css", sh: "bash", bash: "bash", zsh: "shellscript",
  sql: "sql", toml: "toml", jl: "julia",
}
const mediaLanguages: Record<string, BundledLanguage> = {
  "text/x-r": "r", "text/x-python": "python", "text/javascript": "javascript",
  "text/typescript": "typescript", "application/json": "json", "text/yaml": "yaml", "text/html": "html",
}

/** 两个坞入口共用的只读脚本预览：异步上色，原文始终可读。 */
export function ScriptPreview({ path, text, mediaType, wrap = true }: { path: string; text: string; mediaType: string; wrap?: boolean }) {
  const editing = useContext(CodeEditingContext)
  const extension = path.split(/[\\/]/).pop()?.split(".").pop()?.toLowerCase() ?? ""
  const language = languages[extension] ?? mediaLanguages[mediaType]
  const numbered = !!language || (!["log", "md", "markdown", "csv", "tsv"].includes(extension)
    && CODE_LANGUAGES.some(id => id === extension))
  const current = useScriptHighlight(text, language)
  return <>
    {editing ? <div className="script-edit-entry"><Button variant="ghost" size="sm" onClick={() => editing.openFile(path)}>{t("编辑脚本")}</Button></div> : null}
    <pre className="preview-text preview-code" role="region" aria-label={path} data-language={language} data-highlighted={Boolean(current?.tokens)} data-wrap={wrap} style={{ whiteSpace: wrap ? "pre-wrap" : "pre", wordBreak: wrap ? "break-word" : "normal", overflowWrap: wrap ? "anywhere" : "normal" }} tabIndex={0}>
      <code>{numbered ? <CodeLines text={text} tokens={current?.tokens} /> : text}</code>
    </pre>
    {current?.failed ? <p className="hint">{t("语法高亮暂不可用，已显示原文。")}</p> : null}
  </>
}
