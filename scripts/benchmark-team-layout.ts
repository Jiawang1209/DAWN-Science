/** Run with node_modules/.bin/tsx scripts/benchmark-team-layout.ts. No Electron or persistent data. */
import { 分列布局, type 任务 } from "../src/ui/team-dag.js"

for (const count of [100, 1000, 5000]) {
  const tasks = Array.from({length: count}, (_, i) => ({
    id: "t" + (i * 7919 % count), dependencies: [], status: "pending",
    subject: "layout", attempt: 1, createdAt: 0, updatedAt: 0,
  } as 任务))
  const times: number[] = []
  for (let i = 0; i < 12; i++) {
    const start = performance.now()
    const layout = 分列布局(tasks)
    times.push(performance.now() - start)
    if (layout.nodes.length !== count || layout.nodes.at(-1)?.task.id !== "t" + (count - 1))
      throw new Error("Unexpected task ordering")
  }
  times.sort((a, b) => a - b)
  console.log({ count, upperMedianMs: times[6] })
}
