type Node = {id: string; dependencies: readonly string[]}
type Position = {column: number; lane: number}

/** Lay out declared handoffs only. Coordinates are in columns and lanes, not pixels. */
export function layoutDependencies(nodes: readonly Node[]) {
  const declared = new Map<string, Set<string>>()
  for (const {id, dependencies} of nodes) {
    if (id.trim() && !declared.has(id)) declared.set(id, new Set(dependencies))
  }

  // Test against the original graph so every edge inside a cycle is omitted,
  // independently of traversal order. Edges entering or leaving the cycle survive.
  function dependsOn(start: string, target: string) {
    const pending = new Set([start])
    for (const id of pending) {
      if (id === target) return true
      for (const parent of declared.get(id) ?? []) pending.add(parent)
    }
    return false
  }
  const edges: {from: string; to: string}[] = []
  const parents = new Map<string, string[]>()
  for (const [to, dependencies] of declared) {
    const valid = [...dependencies].filter(from => declared.has(from) && !dependsOn(from, to))
    parents.set(to, valid)
    for (const from of valid) edges.push({from, to})
  }

  const depths = new Map<string, number>()
  function depth(id: string): number {
    if (!depths.has(id)) depths.set(id, parents.get(id)!.reduce((d, p) => Math.max(d, depth(p) + 1), 0))
    return depths.get(id)!
  }
  const groups: string[][] = []
  for (const id of declared.keys()) (groups[depth(id)] ??= []).push(id)
  const lanes = groups.reduce((n, group) => Math.max(n, group.length), 0)
  const positions = new Map<string, Position>()
  groups.forEach((group, column) => {
    const offset = (lanes - group.length) / 2
    group.forEach((id, index) => positions.set(id, {column, lane: offset + index}))
  })
  return {positions, columns: groups.length, lanes, edges}
}
