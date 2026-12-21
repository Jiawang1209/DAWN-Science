import { atom } from "nanostores"
import { Button } from "./primitives.js"
import { t } from "./i18n/index.js"

export type FileItem = { path: string; name: string; file: boolean }
export const $fileClipboard = atom<{ scope: string; item: FileItem; cut: boolean } | undefined>(undefined)

export function FileOperationItems({
  item,
  remote,
  copy,
  cut,
  paste,
  rename,
  perform,
  close,
}: {
  item: FileItem
  remote: boolean
  copy: () => void
  cut?: (() => void) | undefined
  paste?: (() => void) | undefined
  rename?: (() => void) | undefined
  perform: (action: "saveAs" | "reveal" | "parent") => void
  close: () => void
}) {
  const action = (label: string, run: () => void) => (
    <Button
      variant="ghost"
      size="inline"
      role="menuitem"
      onClick={() => {
        close()
        run()
      }}
    >
      {label}
    </Button>
  )
  return (
    <>
      {action(t("复制"), copy)}
      {cut && action(t("剪切"), cut)}
      {paste && action(t("粘贴"), paste)}
      {rename && action(t("重命名"), rename)}
      {(!remote || item.file) && action(t("另存为…"), () => perform("saveAs"))}
      {!remote && (
        <>
          <div role="separator" />
          {action(/mac/i.test(navigator.platform) ? t("在访达中显示") : t("在文件资源管理器中显示"), () =>
            perform("reveal"),
          )}
          {action(t("打开所在文件夹"), () => perform("parent"))}
        </>
      )}
      <div role="separator" />
    </>
  )
}
