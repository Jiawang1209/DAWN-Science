import { useStore } from "@nanostores/react"
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react"
import { artifactEntries } from "./artifact-list.js"
import { DockIcon } from "./dock-icons.js"
import { dockGroups, dockLabel, dockPanels, useDockTabs, 房客名, type DockPanel } from "./dock-tabs.js"
import { $lang, t } from "./i18n/index.js"
import { 勾图标, 关闭图标 } from "./icons.js"
import { Button } from "./primitives.js"
import { $artifacts, $cellCount } from "./state/catalog.js"
import { ButtonHintLayer } from "./topbar.js"

/** 每组单独起行。某组最后一行只有一个入口时，上下键仍应沿同一列移动。 */
function moveFocus(e: KeyboardEvent<HTMLDivElement>, grid: boolean) {
  const vertical = e.key === "ArrowUp" || e.key === "ArrowDown"
  if (vertical && !grid) return
  const column = document.activeElement?.matches(":nth-of-type(odd)") ? "odd" : "even"
  const selector = vertical ? `button:nth-of-type(${column})` : "button"
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>(selector)]
  const i = items.indexOf(document.activeElement as HTMLButtonElement)
  let next: number
  switch (e.key) {
    case "ArrowUp":
    case "ArrowLeft": next = i - 1; break
    case "ArrowDown":
    case "ArrowRight": next = i + 1; break
    case "Home": next = 0; break
    case "End": next = items.length - 1; break
    default: return
  }
  e.preventDefault()
  e.stopPropagation()
  items[(next + items.length) % items.length]?.focus()
}

export function DockHeader({ tenant, floating, onPick, onClose }: {
  tenant: DockPanel
  floating: boolean
  onPick: (who: DockPanel) => void
  onClose: () => void
}) {
  useStore($lang)
  const counts: Partial<Record<DockPanel, number>> = {
    artifacts: artifactEntries(useStore($artifacts)).length,
    notebook: useStore($cellCount),
  }
  const head = useRef<HTMLElement>(null)
  const picker = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const visible = useDockTabs(tenant, head)
  const [open, setOpen] = useState(false)
  const dismiss = () => {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (floating) head.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus({ preventScroll: true })
  }, [floating])
  useEffect(() => { setOpen(false) }, [tenant])
  useLayoutEffect(() => {
    if (!open) return
    picker.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus()
    const outside = (e: PointerEvent) => {
      if (!picker.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", outside, true)
    return () => document.removeEventListener("pointerdown", outside, true)
  }, [open])

  return <header ref={head} className="dock-head" onKeyDown={e => {
    if (open && e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      dismiss()
    }
  }}>
    <div className="dock-tabs-row" role="tablist" aria-label={t("面板")} onKeyDown={e => moveFocus(e, false)}>
      {dockGroups.map((group, i) => {
        const tabs = group.panels.filter(who => visible.includes(who))
        if (!tabs.length) return null
        return <Fragment key={group.id}>
          {i > 0 && <span aria-hidden="true" className="dock-tool-divider" />}
          {tabs.map(who => {
            const count = counts[who] ?? 0
            const selected = tenant === who
            const label = dockLabel(who)
            return <Button key={who} variant="ghost" size="icon" role="tab" data-dock-tab={who} data-dock-group={group.id}
              className={selected ? "dock-tab-btn current" : "dock-tab-btn"}
              aria-selected={selected} tabIndex={selected ? 0 : -1} aria-label={房客名(who)}
              aria-description={count ? label + " · " + count : t(dockPanels[who].detail)}
              data-tooltip={count ? label + " · " + count : label} onClick={() => onPick(who)}>
              <DockIcon who={who} />
              {count > 0 && <span className="dock-tab-badge" aria-hidden="true">{count > 9 ? "9+" : count}</span>}
            </Button>
          })}
        </Fragment>
      })}
    </div>
    <span aria-hidden="true" className="dock-tool-divider" />
    <div className="dock-more" ref={picker} onBlur={e => {
      if (e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
    }}>
      <Button ref={trigger} variant="ghost" size="icon" aria-label={t("全部面板")} data-tooltip={t("全部面板")}
        aria-haspopup="menu" aria-controls={open ? menuId : undefined} aria-expanded={open}
        onKeyDown={e => { if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true) } }}
        onClick={() => setOpen(!open)}>
        <DockIcon who="all" />
      </Button>
      {open && <div id={menuId} className="dock-more-menu" role="menu" aria-label={t("全部面板")}
        onMouseDown={e => { if (!(e.target as Element).closest("button")) e.preventDefault() }}
        onKeyDown={e => {
          // 返回按钮时焦点仍在 .dock-more 内，外层 onBlur 不会关闭菜单。
          if (e.key === "Tab" && e.shiftKey) {
            e.preventDefault()
            e.stopPropagation()
            dismiss()
            return
          }
          moveFocus(e, true)
        }}>
        {dockGroups.map(group => <div key={group.id} role="group" className="dock-menu-group" data-dock-group={group.id} aria-label={t(group.label)}>
          <div className="dock-menu-heading" aria-hidden="true">{t(group.label)}</div>
          {group.panels.map(who => {
            const label = dockLabel(who)
            const detail = t(dockPanels[who].detail)
            const count = counts[who] ?? 0
            return <Button key={who} variant="ghost" size="sm" role="menuitem" data-dock-entry={who}
              className="dock-menu-entry" tabIndex={-1} aria-label={label}
              aria-current={tenant === who || undefined} aria-description={count ? detail + " · " + count : detail}
              onClick={() => { dismiss(); onPick(who) }}>
              <span className="dock-menu-icon"><DockIcon who={who} /></span>
              <span className="dock-menu-copy">
                <span className="dock-menu-name">{label}{count > 0 && <span className="dock-entry-count">{count}</span>}</span>
                <span className="dock-menu-detail">{detail}</span>
              </span>
              {tenant === who && <勾图标 className="dock-menu-check" />}
            </Button>
          })}
        </div>)}
      </div>}
    </div>
    <Button variant="ghost" size="icon" className="dock-close" aria-label={t("关闭面板")} data-tooltip={t("关闭面板")} onClick={onClose}>
      <关闭图标 />
    </Button>
    <ButtonHintLayer root={head} className="dock-head" active={!open} />
  </header>
}
