import { expect, it } from "vitest"
import type { RemoteConnection } from "../../src/protocol/index.js"
import { buildServerGroups, groupServerProjects } from "../../src/ui/server-navigation.js"
const connection = (id: string, sortOrder = 0): RemoteConnection => ({
  id, label: id, host: "example.org", port: 22, username: "researcher",
  hasSecret: false, sortOrder, createdAt: "2026-10-11T00:00:00.000Z", state: { kind: "idle" },
})
it("无会话连接也常驻；孤立远端历史保留；本机会话不进入服务器", () => {
  const groups = buildServerGroups([connection("s1")], [{}, { connectionId: "s2" }])
  expect(groups.map(g => g.id)).toEqual(["s1", "s2"])
  expect(groups[0]?.tasks).toEqual([])
  expect(groups[1]?.connection).toBeUndefined()
  expect(groups[1]?.tasks).toEqual([{ connectionId: "s2" }])
})
it("按连接排序，多会话合并在一台服务器下", () => {
  const groups = buildServerGroups([connection("s1", 2), connection("s2", 1)], [{ connectionId: "s1" }, { connectionId: "s1" }])
  expect(groups.map(g => g.id)).toEqual(["s2", "s1"])
  expect(groups[1]?.tasks).toHaveLength(2)
})

it("按已选完整路径归类，目录名可重复，普通会话没有项目，断线仍保留空项目", () => {
  const c = { ...connection("a"), projects: [{ path: "/alpha/data", name: "甲" }, { path: "/empty" }] }
  const tasks = ["/alpha/data", "/beta/data", "/alpha/data", undefined].map((path, i) => ({
    connectionId: "a", sessionId: String(i), path, workspace: "/other",
  }))
  const grouped = groupServerProjects(buildServerGroups([c], tasks)[0]!, task => task.path)
  expect(grouped.projects.map(p => [p.path, p.name, p.tasks.length])).toEqual([
    ["/alpha/data", "甲", 2], ["/beta/data", "data", 1], ["/empty", "empty", 0],
  ])
  expect(grouped.loose).toEqual([tasks[3]])
})
