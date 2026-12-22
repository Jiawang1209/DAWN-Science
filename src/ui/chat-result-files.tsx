import { createContext, useContext, useEffect, type PointerEvent, type ReactNode } from "react"
import { FileExportHint, useFileDrag } from "./file-drag.js"
import { absoluteFilePath } from "./file-navigation.js"
import { useResultFileMenu, type ResultFileActions } from "./result-file-menu.js"
import { 下拉图标, 文件夹描边图标 } from "./icons.js"
import { Button } from "./primitives.js"
import { t, tf } from "./i18n/index.js"

export type ChatFileActions = ResultFileActions & {
  locate: (path: string) => void
  confirmDownload?: (source: string) => void
}

function useChatFiles(actions: ChatFileActions | undefined) {
  const drag = useFileDrag("chat-drag-ghost")
  const download = actions?.confirmDownload
  const menu = useResultFileMenu(actions, path => actions?.locate(path),
    actions && download ? path => download(absoluteFilePath(path, actions.root)) : undefined)
  useEffect(() => drag.cancel, [drag.cancel, actions?.scope, actions?.root])
  const file = (path: string) => {
    const relative = menu.available(path)
    if (!actions || !relative) return
    const { root, remote, manage, confirmDownload, locate, notify } = actions
    const source = absoluteFilePath(relative, root)
    const name = relative.split("/").at(-1)!
    const bindings = menu.bind(path)
    const perform = (action: "dragOut" | "reveal") =>
      manage({ action, source }).catch(error => notify(error instanceof Error ? error.message : String(error)))
    const reveal = remote ? t("在文件里定位")
      : /mac/i.test(navigator.platform) ? t("在访达中显示") : t("在文件资源管理器中显示")
    return {
      handlers: {
        ...bindings,
        onDragStart: (e: React.DragEvent) => e.preventDefault(),
        onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
          const container = e.currentTarget.closest<HTMLElement>(".conversation")
          if (!container || (remote && !confirmDownload)) return
          drag.start(e, {
            row: e.currentTarget, container, name,
            exportCopy: remote ? undefined : () => perform("dragOut"),
            download: remote && confirmDownload ? () => confirmDownload(source) : undefined,
          })
        },
      },
      controls: (
        <span className="chat-file-actions" onContextMenu={bindings.onContextMenu}>
          <Button variant="ghost" size="icon" aria-label={reveal + " " + path} data-tooltip={reveal}
            onClick={() => remote ? locate(path) : void perform("reveal")}>
            <文件夹描边图标 />
          </Button>
          {menu.more(path, undefined, false, <下拉图标 />)}
        </span>
      ),
    }
  }
  return { file, overlays: <>
    {menu.overlays}
    {drag.overlays}
    {drag.outgoing && <div className="file-drop-layer">
      <FileExportHint name={drag.outgoing} remote={!!actions?.remote} />
    </div>}
  </> }
}

const ChatFiles = createContext<ReturnType<typeof useChatFiles>["file"] | undefined>(undefined)
export function useChatResultFile(path: string, disabled = false) {
  const file = useContext(ChatFiles)
  return disabled ? undefined : file?.(path)
}

// One menu and drag surface per conversation, independent of the turn count.
export function ChatResultFiles({ actions, children }: { actions: ChatFileActions | undefined; children: ReactNode }) {
  const { file, overlays } = useChatFiles(actions)
  return <ChatFiles.Provider value={actions && file}>
    {children}
    {actions && overlays}
  </ChatFiles.Provider>
}
