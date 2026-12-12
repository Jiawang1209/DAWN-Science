import { useState } from 'react'
import { Button } from './primitives.js'
import { t } from './i18n/index.js'
export function Commands({ items, close }: { items: [string, () => void][]; close: () => void }) {
  const [query, setQuery] = useState('')
  const matches = items.filter(([label]) => label.toLowerCase().includes(query.trim().toLowerCase()))
  function run(action: () => void) {
    close()
    action()
  }
  return (
    <div className="studio-tools">
      <div className="studio-row">
        <input
          className="control"
          autoFocus
          placeholder={t("筛选编辑命令")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape') close()
            if (e.key === 'Enter' && matches[0]) run(matches[0][1])
          }}
        />
      </div>
      <div className="studio-list">
        {matches.map(([label, action]) => (
          <Button key={label} size="sm" variant="ghost" onClick={() => run(action)}>
            {label}
          </Button>
        ))}
      </div>
    </div>
  )
}
