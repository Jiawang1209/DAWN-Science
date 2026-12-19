import { parentPort, workerData } from "node:worker_threads"
import { renderAnalysisSummary } from "./analysis-summary.js"

try {
  const report = await renderAnalysisSummary(workerData.root, workerData.answers, workerData.deep, true)
  parentPort!.postMessage({report})
} catch (error) {
  parentPort!.postMessage({error: error instanceof Error ? error.message : String(error)})
}
