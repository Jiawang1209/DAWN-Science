import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react"
import type { RemoteConnection } from "../protocol/index.js"
import type { DirectoryNavigation } from "./state/file-navigation.js"
import { FileMoreMenu } from "./file-more-menu.js"
import { FolderDialog } from "./new-folder.js"
import { Button } from "./primitives.js"
import { 电脑图标, 服务器图标, 勾图标, 返回图标, 上箭头图标, 刷新图标, 新增文件夹图标 } from "./icons.js"
import { t, tf } from "./i18n/index.js"

export function FileMachine({
  name,
  remote,
  projectPath,
  server,
  note,
}: {
  name: string
  remote: boolean
  projectPath: string
  server: Pick<RemoteConnection, "username" | "host" | "port"> | undefined
  note: (message: string) => void
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useLayoutEffect(() => () => clearTimeout(timer.current), [])
  const target = remote ? server?.host : projectPath
  const icon = remote ? <服务器图标 /> : <电脑图标 />
  if (!target) {
    const label = remote ? tf("服务器 {0}（地址不可用）", name) : name
    return (
      <span
        className="files-machine"
        role="img"
        aria-label={label}
        data-hint-anchor=""
        tabIndex={0}
        data-tooltip={label}
      >
        {icon}
      </span>
    )
  }

  const address = server && target.includes(":") && !target.startsWith("[") ? `[${target}]` : target
  const detail = server ? `${server.username}@${address}:${server.port}` : projectPath
  const title = remote ? name : `${name} · ${t("项目文件夹")}`
  const action = remote ? t("点击复制服务器地址") : t("点击复制项目文件夹路径")
  const hint = [title !== detail && title, detail, copied ? t("已复制") : action].filter(Boolean).join("\n")
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(target)
      clearTimeout(timer.current)
      setCopied(true)
      timer.current = setTimeout(() => setCopied(false), 1800)
    } catch (error) {
      setCopied(false)
      note(tf("复制不了：{0}", error instanceof Error ? error.message : String(error)))
    }
  }
  return (
    <Button
      className="files-machine"
      variant="ghost"
      size="icon"
      aria-label={remote ? tf("复制服务器地址（{0}）", name) : t("复制本机项目文件夹路径")}
      aria-description={detail}
      data-tooltip={hint}
      onClick={copy}
    >
      {copied ? <勾图标 /> : icon}
      {copied && <span className="sr-only" role="status">{t("已复制")}</span>}
    </Button>
  )
}

type Command = {
  id: "back" | "forward" | "parent" | "refresh" | "create"
  label: string
  icon: ReactNode
  disabled?: boolean
  reason?: string | undefined
  run: () => void
}

interface ToolbarProps {
  navigation: DirectoryNavigation | undefined
  workingDirectoryOnly: boolean
  onHome: () => void
  search: ReactNode
  upload: ReactNode
  refresh: () => void
  refreshing: boolean
  folder:
    | {
        path: string
        machine: string
        create: (path: string, name: string) => Promise<void>
        unavailable: string | undefined
      }
    | undefined
  more: Omit<ComponentProps<typeof FileMoreMenu>, "overflow">
  legacy: ReactNode
}

// Measure the space left by the machine icon. The frame, dividers and pinned
// controls stay mounted, so the capacity doesn't depend on the last layout.
function useCommandCapacity(enabled: boolean) {
  const space = useRef<HTMLDivElement>(null)
  const [capacity, setCapacity] = useState(Infinity)
  useLayoutEffect(() => {
    const container = space.current
    const group = container?.querySelector<HTMLElement>(".files-command-group")
    if (!enabled || !container || !group) return
    const measure = () => {
      const buttons = group.querySelectorAll<HTMLElement>(".btn-icon")
      const width = buttons[0]?.getBoundingClientRect().width
      if (!width || !container.clientWidth) return
      const stride = width + parseFloat(getComputedStyle(group).columnGap)
      const free = container.getBoundingClientRect().width - group.getBoundingClientRect().width
      setCapacity(buttons.length + Math.floor((free + 0.1) / stride))
    }
    measure()
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure)
    observer?.observe(container)
    observer?.observe(group)
    return () => observer?.disconnect()
  }, [enabled])
  return { space, capacity: enabled ? capacity : Infinity }
}

export function FileToolbar({
  navigation,
  workingDirectoryOnly,
  onHome,
  search,
  upload,
  refresh,
  refreshing,
  folder,
  more,
  legacy,
}: ToolbarProps) {
  const { space, capacity } = useCommandCapacity(!!navigation)
  const [creating, setCreating] = useState<string>()
  useLayoutEffect(() => setCreating(undefined), [folder?.path, navigation?.identity])
  const home = navigation?.directory?.projectPath
  const parent = navigation?.directory?.parentPath
  const homeLabel = workingDirectoryOnly ? t("返回会话工作目录") : t("回到项目文件夹")
  const commands: Command[] = []
  if (navigation)
    commands.push(
      { id: "back", label: t("后退"), icon: <返回图标 />, disabled: !navigation.canBack, run: navigation.back },
      {
        id: "forward",
        label: t("前进"),
        icon: (
          <span className="files-forward-icon">
            <返回图标 />
          </span>
        ),
        disabled: !navigation.canForward,
        run: navigation.forward,
      },
      {
        id: "parent",
        label: t("上一级"),
        icon: <上箭头图标 />,
        disabled: !parent,
        run: () => {
          if (parent) void navigation.navigate(parent)
        },
      },
    )
  commands.push({ id: "refresh", label: t("刷新"), icon: <刷新图标 />, disabled: refreshing, run: refresh })
  if (folder)
    commands.push({
      id: "create",
      label: t("新建文件夹"),
      icon: <新增文件夹图标 />,
      reason: folder.unavailable,
      run: () => setCreating(folder.path),
    })

  const hasMore = !!(more.report || more.choose || more.initialize || more.reveal)
  const pinned = Number(!!navigation) + Number(!!search) + Number(!!upload)
  const showMenu = hasMore || commands.length + pinned > capacity
  const order: Command["id"][] = ["parent", "refresh", "create", "back", "forward"]
  const visible = new Set(
    [...commands]
      .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
      .slice(0, Math.max(0, capacity - pinned - Number(showMenu))),
  )
  const overflow = commands.filter((command) => !visible.has(command))
  const render = (command: Command, close?: () => void) => {
    const { id, label, icon, disabled, reason, run } = command
    return (
      <Button
        key={id}
        variant="ghost"
        size={close ? "menu-row" : "icon"}
        role={close ? "menuitem" : undefined}
        aria-label={id === "refresh" && !close ? t("刷新当前文件夹和文件内容") : label}
        data-tooltip={close ? undefined : reason || label}
        aria-busy={id === "refresh" ? refreshing : undefined}
        aria-haspopup={id === "create" ? "dialog" : undefined}
        disabled={!close && disabled}
        aria-disabled={!!reason || !!disabled}
        onClick={() => {
          if (!reason && !disabled) {
            close?.()
            run()
          }
        }}
      >
        {icon}
        {close && (
          <span>
            {label}
            {reason && <small>{reason}</small>}
          </span>
        )}
      </Button>
    )
  }
  const button = (id: Command["id"]) => {
    const command = commands.find((item) => item.id === id)
    return command && visible.has(command) ? render(command) : null
  }
  return (
    <div ref={space} className="files-command-space">
      <div className="files-command-group">
        {navigation && (
          <div className="files-navigation-controls">
            {button("back")}
            {button("forward")}
            {button("parent")}
            <Button
              variant="ghost"
              size="icon"
              aria-label={homeLabel}
              data-tooltip={homeLabel}
              data-dock-dir={home}
              disabled={!home}
              onClick={() => {
                if (home) {
                  onHome()
                  void navigation.navigate(home)
                }
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m3 10 9-7 9 7v10H15v-7H9v7H3Z" />
              </svg>
            </Button>
          </div>
        )}
        {search}
        {button("refresh")}
        {legacy}
        {(upload || folder || showMenu) && (
          <div className="files-tools">
            {upload}
            {button("create")}
            {showMenu && (
              <FileMoreMenu
                key={more.report?.scope}
                {...more}
                overflow={
                  overflow.length ? (close) => overflow.map((command) => render(command, close)) : undefined
                }
              />
            )}
          </div>
        )}
      </div>
      {folder && creating === folder.path && (
        <FolderDialog
          path={folder.path}
          machine={folder.machine}
          create={folder.create}
          close={() => setCreating(undefined)}
        />
      )}
    </div>
  )
}
