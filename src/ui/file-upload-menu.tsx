import { Button } from "./primitives.js"
import { FileToolMenu } from "./file-tool-menu.js"
import { 云上传图标, 文件夹描边图标 } from "./icons.js"
import { t } from "./i18n/index.js"

export function FileUploadMenu({ onFile, onFolder }: { onFile: () => void; onFolder?: (() => void) | undefined }) {
  if (!onFolder)
    return (
      <Button variant="ghost" size="icon" aria-label={t("上传文件")} data-tooltip={t("上传文件")} onClick={onFile}>
        <云上传图标 />
      </Button>
    )
  return (
    <FileToolMenu label={t("上传")} menuLabel={t("上传选项")} icon={<云上传图标 />}>
      {(close) => (
        <>
          <Button
            variant="ghost"
            size="menu-row"
            role="menuitem"
            onClick={() => {
              close()
              onFile()
            }}
          >
            <云上传图标 />
            {t("上传文件")}
          </Button>
          <Button
            variant="ghost"
            size="menu-row"
            role="menuitem"
            onClick={() => {
              close()
              onFolder()
            }}
          >
            <文件夹描边图标 />
            {t("上传文件夹")}
          </Button>
        </>
      )}
    </FileToolMenu>
  )
}
