import { useEffect, useRef, useState, type ReactNode, type HTMLAttributes } from "react"
import { observeCodeBlockVisibility } from "./code-block-visibility.js"
import type { 文件类 } from "./file-kind.js"
import { 类型图标 } from "./files.js"
import { Button } from "./primitives.js"

function ResultPath({ path }: { path: string }) {
  const split = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1
  return <span className="generated-path">
    {split > 0 ? <span className="generated-dir">{path.slice(0, split)}</span> : null}
    <span className="name">{path.slice(split)}</span>
  </span>
}

export type LoadThumbnail = (path: string) => Promise<string | undefined>

export function ResultFile({ path, kind, label, disabled, loadThumb, onOpen, hover, children }: {
  path: string
  kind: 文件类
  label: string
  disabled?: boolean
  hover?: Pick<HTMLAttributes<HTMLButtonElement>, "onMouseEnter" | "onMouseLeave" | "onFocus" | "onBlur" | "aria-describedby"> | undefined
  loadThumb?: LoadThumbnail | undefined
  onOpen: () => void
  children: ReactNode
}) {
  const row = useRef<HTMLLIElement>(null)
  const 可缩略 = kind === "image" && !disabled && !!loadThumb
  const [缩略, 设缩略] = useState<string | undefined>(undefined)
  /** 解码失败（读得到但不是一张能画的图，比如生成到一半的文件）也算不画——退回文件图标，绝不画断图 */
  const [失败, 设失败] = useState(false)
  useEffect(() => {
    if (!可缩略 || !loadThumb || !row.current) return
    let 活 = true
    设缩略(undefined)
    设失败(false)
    // loadThumb 读取原图，展开长清单时只加载进入视口的图片。
    const stop = observeCodeBlockVisibility(row.current, () => {
      loadThumb(path).then((url) => {
        if (活 && url) 设缩略(url)
      }).catch(() => { /* 读取失败保留文件图标 */ })
    })
    return () => {
      活 = false
      stop()
    }
  }, [可缩略, path, loadThumb])
  return (
    <li ref={row}>
      <Button variant="ghost" size="default" className="generated-chip"
        {...hover} aria-label={label} disabled={disabled} onClick={onOpen}>
        {缩略 && !失败 && 可缩略
          ? <img src={缩略} alt="" onError={() => 设失败(true)} />
          : <类型图标 类={kind} />}
        <ResultPath path={path} />
        {children}
      </Button>
    </li>
  )
}
