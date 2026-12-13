import { useState } from 'react'
import type { Cell } from '../protocol/notebook-cells.js'
import { isKernelPlotOutput } from './kernel-plot-model.js'
import { contextDraft } from './science-context.js'
import { Button } from './primitives.js'
import { t } from './i18n/index.js'

const limit = 4096
export function analysisSummary(cells: readonly Cell[], labels: Map<string, string>) {
  const recent = []
  for (let i = cells.length - 1; i >= 0 && recent.length < 12; i--) {
    const cell = cells[i]!
    if (!cell.languageKnown || cell.orphan || cell.status === 'running') continue
    const code = cell.code.slice(0, 16000)
    const files = Array.from(
      code.matchAll(/["']([^"'\r\n]{1,256}\.(?:csv|xlsx?|parquet|tsv|rds|tif|pdf|png|svg))["']/gi),
      (m) => m[1]!.split(/[\\/]/).pop()!.slice(0, 64),
    )
    const calls = Array.from(code.matchAll(/\b([a-zA-Z][\w.]{0,40})\s*\(/g), (m) => m[1]!)
    recent.push({
      n: cell.n,
      language: cell.language,
      status: cell.status,
      script: labels.get(cell.id)?.split(/[\\/]/).pop()?.slice(0, 80),
      fileHints: [...new Set(files)].slice(0, 4),
      callHints: [...new Set(calls)].slice(0, 6),
      plots: cell.outputs.filter(isKernelPlotOutput).length,
    })
  }
  const rows = []
  let size = 0
  for (const item of recent) {
    const row = JSON.stringify(item).replaceAll('<', '\\u003c')
    if (size + row.length + 1 > limit) break
    rows.push(row)
    size += row.length + 1
  }
  return rows.join('\n')
}

export function AnalysisMemory({
  session,
  project=false,
  cells,
  labels,
  ask,
}: {
  project?:boolean
  session: string
  cells: readonly Cell[]
  labels: Map<string, string>
  ask: (text: string) => void
}) {
  const key = (project?'dawn.research.project.v1.':'dawn.analysis.v1.') + session
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(key)?.slice(0, limit) ?? analysisSummary(cells, labels)
    } catch {
      return analysisSummary(cells, labels)
    }
  })
  const [notice, setNotice] = useState('')
  function save(remove: boolean) {
    try {
      if (remove) {
        localStorage.removeItem(key)
        setText('')
      } else localStorage.setItem(key, text)
      setNotice(remove ? t("本机摘要已清除") : t("摘要已保存在本机"))
    } catch {
      setNotice(t("无法写入本机存储"))
    }
  }
  return (
    <div className="studio-list">
      <p className="hint">
        {t("历史线索仅供核对，文件与函数名来自代码文本。请补充研究进度，保存前移除敏感内容。")}
      </p>
      <textarea
        className="control"
        aria-label={t("分析进度笔记")}
        rows={5}
        maxLength={limit}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setNotice('')
        }}
      />
      <div className="studio-row">
        <Button
          size="sm"
          onClick={() => {
            setText(analysisSummary(cells, labels))
            setNotice('')
          }}
        >
          {t("重新提取线索")}
        </Button>
        <Button size="sm" disabled={!text.trim()} onClick={() => save(false)}>
          {t("记住本次进度")}
        </Button>
        <Button
          size="sm"
          disabled={!text.trim()}
          onClick={() =>
            ask(contextDraft(t("历史分析记录，仅作参考，使用对象前请先确认当前内核。") + '\n' + text))
          }
        >
          {t("带入分析笔记")}
        </Button>
        <Button size="sm" onClick={() => save(true)}>
          {t("清除本机笔记")}
        </Button>
        <span role="status">{notice}</span>
      </div>
    </div>
  )
}
