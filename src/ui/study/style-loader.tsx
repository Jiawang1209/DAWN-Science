import { useEffect, useState } from 'react'
import { Button } from '../primitives.js'
import CslWorker from './style.worker.ts?worker'
import { label as l } from './synthesis-store.js'
import { styleData, validateStyle, type StyleResult } from './style-data.js'
import type { Manuscript } from './synthesis-writing.js'

export function useCitationStyle(draft: Manuscript) {
  const [style, set] = useState<{ xml: string; title: string }>()
  const [failure, failed] = useState(false)
  const [result, ready] = useState<{ draft: Manuscript; style: typeof style; value: StyleResult | null }>()
  const active = !!style && draft.entries.length > 0
  const current = active && result?.draft === draft && result.style === style ? result.value : undefined
  const invalid = failure || current === null
  const pending = active && current === undefined
  useEffect(() => {
    if (!active || !style) return
    const fail = () => ready({ draft, style, value: null })
    let worker: Worker
    try {
      worker = new CslWorker()
    } catch {
      fail()
      return
    }
    const timer = setTimeout(() => {
      worker.terminate()
      fail()
    }, 15000)
    function finish(value: StyleResult | null) {
      clearTimeout(timer)
      worker.terminate()
      ready({ draft, style, value })
    }
    worker.onmessage = (e: MessageEvent<StyleResult | null>) => finish(e.data)
    worker.onerror = () => finish(null)
    worker.postMessage({ ...styleData(draft), xml: style.xml, lang: draft.en ? 'en-US' : 'zh-CN' })
    return () => {
      clearTimeout(timer)
      worker.terminate()
    }
  }, [active, draft, style])
  async function upload(file: File) {
    try {
      if (file.size > 1048576) throw Error()
      const xml = await file.text()
      set({ xml, title: validateStyle(xml) })
      failed(false)
    } catch {
      set(undefined)
      failed(true)
    }
  }
  function clear() {
    set(undefined)
    failed(false)
    ready(undefined)
  }
  return {
    active: !!style,
    current,
    invalid,
    pending,
    clear,
    control: (
      <details className="syn-style">
        <summary>
          {l('导入 CSL 样式', 'Load CSL style')}
          {style ? ' · ' + style.title : ''}
        </summary>
        <p>
          {l(
            '选择本机独立的文中引文样式，需含参考文献布局，最多 1 MiB。仅本次窗口有效。中文和英文术语，本地生成纯文本。作者之间请用分号分隔。',
            'Use a local independent in-text style with bibliography, up to 1 MiB. Applies in this dialog. Plain text with Chinese and English terms. Separate authors with semicolons.',
          )}
        </p>
        <input
          aria-label={l('选择 CSL 文件', 'Choose CSL')}
          type="file"
          accept=".csl"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void upload(file)
            e.target.value = ''
          }}
        />
        {(style || failure) && (
          <Button variant="outline" size="sm" type="button" onClick={clear}>
            {l('恢复内置样式', 'Reset style')}
          </Button>
        )}
        <small>citeproc-ts · CSL project · https://CitationStyles.org/ · locales CC BY-SA 3.0</small>
      </details>
    ),
  }
}
