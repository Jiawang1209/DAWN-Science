import { memo, useState, useEffect, type CSSProperties, type ReactNode } from "react"
import type { BundledLanguage, ThemedTokenWithVariants } from "shiki"

/** 只读代码按源文件分行，换行符留在原行内。行号只由 CSS 绘制，不进入选择、查找和复制。 */
export const CodeLines = memo(function CodeLines({ text, tokens = [] }: {
  text: string
  tokens?: readonly ThemedTokenWithVariants[] | undefined
}) {
  let start = 0, tokenIndex = 0
  const lines = Array.from(text.matchAll(/\r\n?|\n|$/g), (match, index) => {
    const end = match.index
    const parts: ReactNode[] = []
    // 高亮只决定颜色。按原文偏移单向遍历，保留空白、CRLF、末尾空行和跨行 token。
    while (tokenIndex < tokens.length) {
      const token = tokens[tokenIndex]!
      if (token.offset >= end) break
      const limit = token.offset + token.content.length
      if (limit > start) {
        if (token.offset > start) parts.push(text.slice(start, token.offset))
        parts.push(<span key={tokenIndex} data-code-token="" style={{
          "--preview-code-light": token.variants.light?.color,
          "--preview-code-dark": token.variants.dark?.color,
        } as CSSProperties}>{text.slice(Math.max(start, token.offset), Math.min(end, limit))}</span>)
        start = Math.min(end, limit)
      }
      if (limit > end) break
      tokenIndex++
    }
    const next = end + match[0].length
    const tail = text.slice(start, next)
    start = next
    return <span key={index} className="dawn-code-line" data-line={index + 1}>{parts}{tail}</span>
  })
  const width = Math.max(2, String(lines.length).length)
  return <span className="dawn-code-lines" style={{ "--code-line-digits": `${width}ch` } as CSSProperties}>{lines}</span>
})

/** 脚本快照还包含路径、执行信息和指令。保留完整原文，只给生成的围栏内源码编号。 */
export const ScriptSnapshot = memo(function ScriptSnapshot({ text }: { text: string }) {
  const parts: ReactNode[] = []
  let start = 0
  for (const match of text.matchAll(/^((`{3,})[\w+.-]*\n)([\s\S]*?)^\2$/gm)) {
    const offset = match.index + match[1]!.length
    const code = match[3]!.replace(/\r?\n$/, "")
    parts.push(text.slice(start, offset), <code key={offset}><CodeLines text={code} /></code>)
    start = offset + code.length
  }
  return <pre data-wrap="true">{parts}{text.slice(start)}</pre>
})

/** 同一个高亮器服务文件预览与会话。正在流式输出或尚未进入视口时不加载语法。 */
export function useScriptHighlight(text: string, language: BundledLanguage | undefined) {
  const [result, setResult] = useState<{ text: string; language: string; tokens?: ThemedTokenWithVariants[]; failed?: boolean }>()
  useEffect(() => {
    if (!language) return
    let active = true
    void import("./script-highlighter.js").then(({ highlightScript }) => highlightScript(text, language)).then(tokens => {
      if (active) setResult({ text, language, tokens: tokens.flat() })
    }).catch((error: unknown) => {
      if (active) {
        console.error("[script-preview]", error)
        setResult({ text, language, failed: true })
      }
    })
    return () => { active = false }
  }, [text, language])

  return result?.text === text && result.language === language ? result : undefined
}
