// Runs on Linux, independently of the runners that build the installers.
import { execFile } from "node:child_process"
import { appendFileSync } from "node:fs"
import { setTimeout as sleep } from "node:timers/promises"
import { pathToFileURL } from "node:url"
import { promisify } from "node:util"
import { platforms } from "./inventory.mjs"
import { transientReason } from "./transient.mjs"

const delays = [5, 15, 30]
const run = promisify(execFile)

// Keep raw logs (possibly containing signed download URLs) out of stdout and outputs.
async function readApi(path) {
  const logs = path.endsWith("/logs")
  for (const delay of [0, 2000, 5000]) {
    if (delay) await sleep(delay)
    try {
      const { stdout } = await run("gh", ["api", path], { timeout: 30_000, maxBuffer: 16 * 1024 * 1024 })
      return logs ? stdout : JSON.parse(stdout)
    } catch {
      if (delay === 5000) console.warn(`::warning::Unable to retrieve diagnostics from ${path}`)
    }
  }
  return null
}

async function diagnose(job, get) {
  const check = job.check_run_url?.match(/\/check-runs\/(\d+)$/)?.[1] ?? job.id
  const annotations = await get(`check-runs/${check}/annotations?per_page=100`) ?? []
  if (job.conclusion === "cancelled") return transientReason({ job, annotations })
  const log = await get(`actions/jobs/${job.id}/logs`) ?? ""
  return transientReason({ job, annotations, log })
}

// A completed upload is authoritative, even when a runner later failed during cleanup.
// Each round is a distinct matrix on the SAME run, not a new attempt or tag push.
export async function plan({ round, missing, retryUpload, runId, attempt, get }) {
  if (!Number.isInteger(round) || round < 0 || round > delays.length ||
      !Array.isArray(missing) || missing.some(p => !platforms.includes(p)) ||
      typeof retryUpload !== "boolean") throw Error("Invalid reconciliation state")
  const decisions = []
  const retry = []
  const minutes = delays[round]
  if (!minutes || (!missing.length && !retryUpload)) return { minutes: 0, retry, decisions }

  const { jobs = [] } = await get(`actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`) ?? {}
  for (const platform of platforms) {
    if (!missing.includes(platform)) continue
    // A reusable workflow's job name can be prefixed by the caller, e.g. "package / ".
    const job = jobs.find(j => j.name.split(" / ").at(-1) === `installer-r${round}-${platform}`)
    if (!job || !["failure", "cancelled"].includes(job.conclusion)) continue
    const reason = await diagnose(job, get)
    if (reason) retry.push(platform)
    decisions.push(`${platform} (#${job.id}) — ${reason ?? "无明确的临时故障证据，停止重试"}`)
  }
  if (retryUpload) decisions.push("重新核对并上传已有安装包")
  return { minutes: retry.length || retryUpload ? minutes : 0, retry, decisions }
}

export async function schedule(env, { get, wait = sleep, report } = {}) {
  const repo = env.GITHUB_REPOSITORY
  const round = Number(env.DAWN_ROUND)
  const missing = JSON.parse(env.DAWN_MISSING)
  const retryUpload = JSON.parse(env.DAWN_RETRY_UPLOAD)
  const summary = report ?? (text => {
    console.log(text)
    appendFileSync(env.GITHUB_STEP_SUMMARY, text + "\n\n")
  })
  const { minutes, retry, decisions } = await plan({
    round, missing, retryUpload, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT,
    get: get ?? (path => readApi(`repos/${repo}/${path}`)),
  })
  for (const line of decisions) summary(line)
  if (!minutes) {
    if (!missing.length && !retryUpload) return
    const reason = round === delays.length ? "已用完三次重试机会" : "没有可以自动恢复的故障"
    summary(`${reason}。请核对未完成的平台 ${missing.join(", ")}。`)
    throw Error("Release inventory incomplete")
  }
  summary(`${minutes} 分钟后第 ${round + 1}/3 次重试。${retry.length ? "重新构建 " + retry.join(", ") : "只补传，不重新构建"}。`)
  // Never expose a next round until after the cancellable wait has completed.
  await wait(minutes * 60_000)
  appendFileSync(env.GITHUB_OUTPUT, `next=${JSON.stringify(retry)}\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  schedule(process.env).catch(error => {
    console.error("::error::" + error.message)
    process.exitCode = 1
  })
}
