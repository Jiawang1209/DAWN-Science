import { useState } from 'react'
import { Button } from './primitives.js'
import { t } from './i18n/index.js'
import { 在组词 } from './ime.js'
export function Commands({ items, close }: { items: [string, () => void][]; close: () => void }) {
  const [query, setQuery] = useState('')
  const matches = items.filter(([label]) => label.toLowerCase().includes(query.trim().toLowerCase()))
  function run(action: () => void) {
    close()
    action()
  }
  return (
    <div className="studio-tools" role="group" aria-label={t("脚本命令")} onKeyDown={event => {
      if (在组词(event)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close()
        return
      }
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input, button:enabled'))
      const at = controls.indexOf(event.target as HTMLElement)
      if (at < 0 || controls.length < 2) return
      event.preventDefault()
      event.stopPropagation()
      const step = event.key === 'ArrowDown' ? 1 : -1
      controls[(at + step + controls.length) % controls.length]?.focus()
    }}>
      <div className="studio-row">
        <input
          className="control"
          autoFocus
          aria-label={t("筛选编辑命令")}
          placeholder={t("筛选编辑命令")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (在组词(e) || e.key !== 'Enter') return
            e.preventDefault()
            e.stopPropagation()
            if (matches[0]) run(matches[0][1])
          }}
        />
      </div>
      <div className="studio-list">
        {!matches.length ? <p className="hint" role="status">{t("没有匹配内容")}</p> : null}
        {matches.map(([label, action], index) => (
          <Button key={`${index}:${label}`} size="sm" variant="ghost" onClick={() => run(action)}>
            {label}
          </Button>
        ))}
      </div>
    </div>
  )
}
