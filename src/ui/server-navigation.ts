import type { RemoteConnection, TaskSummary } from "../protocol/index.js"

/** 连接是目录来源；任务只补充归属，不能让空服务器消失。 */
export type ServerGroup<T> = { id: string; connection?: RemoteConnection; tasks: T[] }

export function buildServerGroups<T extends Pick<TaskSummary, "connectionId">>(
  connections: readonly RemoteConnection[], tasks: readonly T[],
): ServerGroup<T>[] {
  const groups = new Map<string, ServerGroup<T>>()
  for (const connection of [...connections].sort((a, b) => a.sortOrder - b.sortOrder)) {
    groups.set(connection.id, { id: connection.id, connection, tasks: [] })
  }
  for (const task of tasks) {
    if (!task.connectionId) continue
    let group = groups.get(task.connectionId)
    if (!group) {
      group = { id: task.connectionId, tasks: [] }
      groups.set(task.connectionId, group)
    }
    group.tasks.push(task)
  }
  return [...groups.values()]
}

export type ServerProject = { path: string; name: string; description?: string | undefined }
export type ServerProjectGroup<T> = ServerProject & { tasks: T[] }

export function groupServerProjects<T>(server: ServerGroup<T>, selectedPath: (task: T) => string | undefined) {
  const catalog = new Map(server.connection?.projects?.map(p => [p.path, p]))
  const grouped = new Map<string, ServerProjectGroup<T>>()
  const loose: T[] = []
  const add = (path: string) => {
    const stored = catalog.get(path)
    if (!grouped.has(path)) grouped.set(path, {
      path, name: stored?.name || path.split("/").filter(Boolean).at(-1) || path,
      description: stored?.description, tasks: [],
    })
    return grouped.get(path)!
  }
  for (const task of server.tasks) {
    const path = selectedPath(task)
    if (path) add(path).tasks.push(task)
    else loose.push(task)
  }
  for (const path of catalog.keys()) add(path)
  return { projects: [...grouped.values()], loose }
}
