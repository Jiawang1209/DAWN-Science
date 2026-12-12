import type { Cell } from '../protocol/notebook-cells.js'
import { stripAnsi } from './ansi.js'
import { t } from './i18n/index.js'

export function runSummary(cell: Cell) {
  const lines: string[] = []
  let remaining = 4000
  for (const { output: o } of cell.outputs) {
    const value =
      o.kind === 'stream'
        ? o.text
        : o.kind === 'error'
          ? o.ename + ' ' + o.evalue
          : o.mediaType === 'text/plain' && !o.tooLarge
            ? o.data
            : '[' + o.mediaType + ']'
    lines.push(stripAnsi(value.slice(0, remaining)))
    remaining -= value.length + 1
    if (remaining <= 0 || lines.length >= 50) {
      lines.push('…')
      break
    }
  }
  return lines.join('\n')
}

export function auditScript(text: string, language: string) {
  const notes: string[] = []
  if (/["'](?:\/|[a-z]:[\\/]|~\/)/i.test(text)) notes.push(t("存在绝对路径，换机器后可能失效"))
  const python = language === 'python'
  if (
    (python ? /\brandom\b|\.sample\s*\(/ : /\b(sample|rnorm|runif)\s*\(/).test(text) &&
    !(python ? /\.seed\s*\(|random_state\s*=|default_rng\(\s*\d/ : /set\.seed\s*\(/).test(text)
  )
    notes.push(t("发现随机操作，未识别到种子设置"))
  if (/\b(?:setwd|chdir|install\.packages|system|unlink|remove|rmtree)\s*\(/.test(text))
    notes.push(t("请核对工作目录和环境变更或文件删除操作"))
  const deps = new Set<string>()
  for (const m of text.matchAll(
    python ? /^\s*(?:from|import)\s+([\w]+)/gm : /\b(?:library|require)\(\s*["']?([\w.]+)/g,
  )) {
    deps.add(m[1]!)
    if (deps.size >= 40) break
  }
  return { notes, deps: [...deps] }
}
