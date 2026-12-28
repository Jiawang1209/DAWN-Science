import type { ReactNode, RefObject } from 'react'
import rpIcon from '../../packaging/icon.svg'
import { t } from './i18n/index.js'
import { 侧栏图标, 键盘图标 } from './icons.js'
import { Button } from './primitives.js'
import { SIDEBAR_MIN } from './state/sidebar.js'

type NavigationProps = {
  back: ReactNode
  brandHint: string
  brandOpensDialog?: boolean
  onBrand: () => void
  sidebarWidth: number
  sidebarOpen: boolean
  sidebarId?: string
  sidebarRef: RefObject<HTMLButtonElement | null>
  onToggleSidebar: () => void
  shortcutsOpen: boolean
  shortcutsRef: RefObject<HTMLButtonElement | null>
  onShortcuts: () => void
}

/** Shared geometry and controls. Each window owns its navigation and shortcuts. */
export function TopbarNavigation(props: NavigationProps) {
  const toggle = props.sidebarOpen ? t("收起侧边栏") : t("展开侧边栏")
  return (
    <div className="topbar-navigation">
      <div className="brand-stack">
        {props.back}
        <Button variant="text" size="inline" className="brand" aria-label="DAWN Science"
          data-tooltip={props.brandHint} aria-haspopup={props.brandOpensDialog ? 'dialog' : undefined} onClick={props.onBrand}>
          <img className="brand-mark" src={rpIcon} alt="" aria-hidden="true" />
          <span className="brand-name">{props.sidebarWidth < SIDEBAR_MIN ? 'DAWN' : 'DAWN Science'}</span>
        </Button>
      </div>
      <Button ref={props.sidebarRef} variant="ghost" size="icon" className="side-toggle"
        aria-label={toggle} data-tooltip={toggle} aria-expanded={props.sidebarOpen}
        aria-controls={props.sidebarId} onClick={props.onToggleSidebar}>
        <侧栏图标 />
      </Button>
      <Button ref={props.shortcutsRef} variant="ghost" size="icon" className="shortcut-toggle"
        aria-label={t("快捷键速查")} data-tooltip={t("快捷键速查")} aria-haspopup="dialog"
        aria-expanded={props.shortcutsOpen} onClick={props.onShortcuts}>
        <键盘图标 />
      </Button>
    </div>
  )
}
