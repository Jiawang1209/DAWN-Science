import type { ReactNode, HTMLAttributes } from "react"
import type { 文件类 } from "./file-kind.js"
import { useChatResultFile } from "./chat-result-files.js"
import { 类型图标 } from "./files.js"
import { Button } from "./primitives.js"

function ResultPath({ path }: { path: string }) {
  const split = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1
  return <span className="generated-path">
    {split > 0 ? <span className="generated-dir">{path.slice(0, split)}</span> : null}
    <span className="name">{path.slice(split)}</span>
  </span>
}

export function ResultFile({ path, kind, label, disabled, onOpen, hover, children }: {
  path: string
  kind: 文件类
  label: string
  disabled?: boolean
  hover?: Pick<HTMLAttributes<HTMLButtonElement>, "onMouseEnter" | "onMouseLeave" | "onFocus" | "onBlur" | "aria-describedby"> | undefined
  onOpen: () => void
  children: ReactNode
}) {
  const file = useChatResultFile(path, disabled)
  return (
    <li data-file-kind={kind}>
      <Button variant="ghost" size="default" className="generated-chip"
        {...hover} {...file?.handlers} aria-label={label} disabled={disabled} onClick={onOpen}>
        <类型图标 类={kind} />
        <ResultPath path={path} />
        {children}
      </Button>
      {file?.controls}
    </li>
  )
}
