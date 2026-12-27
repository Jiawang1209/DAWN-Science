import { expect, it } from "vitest"
import { dockGroups, dockTabOrder, fitDockTabs } from "../../src/ui/dock-tabs.js"
import { 全部房客 } from "../../src/ui/state/right-dock.js"

it("分类导航覆盖所有可切换面板，保留显示顺序并排除独立的代码编辑器", () => {
  expect([...dockTabOrder].sort()).toEqual([...全部房客].sort())
  expect(fitDockTabs(20, "chat")).toEqual(dockTabOrder)
})

it("收窄时优先保留各组入口，切换到隐藏项只替换同组的低优先级项", () => {
  expect(fitDockTabs(5, "files")).toEqual(["files", "notebook", "artifacts", "team", "overview"])
  expect(fitDockTabs(5, "route")).toEqual(["files", "notebook", "route", "team", "overview"])
  expect(fitDockTabs(5, "literature")).toEqual(["files", "notebook", "literature", "team", "overview"])
  expect(fitDockTabs(11, "files")).toEqual(dockTabOrder.filter(tab => tab !== "literature"))
  expect(fitDockTabs(5, "chat")).toEqual(["files", "notebook", "artifacts", "chat", "overview"])
  expect(fitDockTabs(3, "web")).toEqual(["files", "team", "web"])
})

it("每种容量都保留当前项、不重复也不改变相对顺序，能容纳三项时每组都有入口", () => {
  for (const current of dockTabOrder) {
    for (let capacity = 0; capacity <= dockTabOrder.length; capacity++) {
      const tabs = fitDockTabs(capacity, current)
      expect(tabs).toHaveLength(Math.max(1, capacity))
      expect(tabs).toContain(current)
      expect(tabs).toEqual(dockTabOrder.filter(who => tabs.includes(who)))
      if (capacity >= dockGroups.length) {
        for (const group of dockGroups) expect(tabs.some(who => group.panels.includes(who))).toBe(true)
      }
    }
  }
})
