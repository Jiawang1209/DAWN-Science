import { createContext, useEffect, useRef, useState } from "react"
import { t } from "./i18n/index.js"
import type { ResultFileRef } from "./result-model.js"
import type { FileContent } from "./files.js"

export type LoadThumb = (path: string) => Promise<string | undefined>
export type ChatResultFile = ResultFileRef & { recordedPath?: string }
export const ResultPreviews = createContext<{
  open: boolean
  load: LoadThumb
  showAll: () => void
  display?: (file: ResultFileRef) => ChatResultFile
} | undefined>(undefined)

// One queue per session/catalog revision. Share reads across the conversation and dock.
// Keep bounded, downsampled previews only, never full-resolution originals in the cache.
export function thumbnailLoader(read: (path: string) => Promise<FileContent>): LoadThumb {
  const cache = new Map<string, string>()
  const pending = new Map<string, ReturnType<LoadThumb>>()
  const jobs: Array<() => void> = []
  let running = 0
  async function load(path: string) {
    const file = await read(path)
    if (file.kind !== "image") return
    const source = "data:" + file.mediaType + ";base64," + file.base64
    if (file.bytes < 160 * 1024 && file.mediaType !== "image/svg+xml") return source
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = document.createElement("canvas")
    const ratio = Math.min(1, 620 / image.naturalWidth, 420 / image.naturalHeight)
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio))
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL("image/webp", 0.9)
  }
  return (path) => {
    if (cache.has(path)) return Promise.resolve(cache.get(path))
    const existing = pending.get(path)
    if (existing) return existing
    const job = new Promise<string | undefined>((resolve) => {
      const start = () => {
        running++
        void load(path)
          .then((url) => {
            if (url && url.length < 512 * 1024) {
              cache.set(path, url)
              if (cache.size > 36) cache.delete(cache.keys().next().value!)
            }
            resolve(url)
          })
          .catch(() => resolve(undefined))
          .finally(() => {
            pending.delete(path)
            running--
            jobs.shift()?.()
          })
      }
      if (running < 3) start()
      else jobs.push(start)
    })
    pending.set(path, job)
    return job
  }
}

export function ResultThumbnail({
  path,
  load,
  refresh = 0,
}: {
  path: string
  load: LoadThumb | undefined
  refresh?: number
}) {
  const root = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(typeof IntersectionObserver === "undefined")
  const [state, setState] = useState<{ path: string; load: LoadThumb; refresh: number; url: string | undefined }>()
  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect()
        setVisible(true)
      }
    })
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!load || !visible) return
    let active = true
    void load(path)
      .catch(() => undefined)
      .then((url) => {
        if (active) setState({ path, load, refresh, url })
      })
    return () => {
      active = false
    }
  }, [visible, path, load, refresh])
  const current =
    state && state.path === path && state.load === load && state.refresh === refresh ? state : undefined
  return (
    <span ref={root} className="artifact-thumb-img">
      {visible && current?.url ? (
        <img loading="lazy" src={current.url} alt="" onError={() => setState({ ...current, url: undefined })} />
      ) : current && !current.url ? (
        <span className="hint">{t("预览不可用")}</span>
      ) : null}
    </span>
  )
}
