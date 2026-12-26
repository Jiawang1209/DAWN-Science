import { stripVTControlCharacters } from "node:util"

// Only interpret network diagnostics at steps that actually contact external services.
// A test, typecheck, tag check or smoke test can print identical text on a deterministic failure.
const onlineStep = /^(?:Set up job|(?:Run )?(?:actions\/(?:checkout|setup-node|upload-artifact)@|npm ci\b|npx electron-builder\b)|Linux 打包机依赖)/i
const assignment = /\bjob was not acquired by (?:a )?runner of type hosted\b/i
const hostedError = /\bhosted runner (?:has )?encountered an? (?:(?:unexpected|internal) )?error\b/i
const runnerLost = /\brunner(?:: [^\r\n]{1,140})? (?:has )?(?:lost communication with|disconnected from) the server\b/i
const userCancelled = /\bcancell?ed by\b|\bmanually cancell?ed\b/i
const permanent = /\b(?:EACCES|EPERM|ERESOLVE|EINTEGRITY|EUSAGE|E40[134]|permission denied|forbidden|unauthorized|authentication failed|filename too long|error TS\d+|no files were found|checksum mismatch|resource not accessible)\b/i
const network = /\b(?:EAI_AGAIN|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT_TIMEOUT|socket hang up|connection reset by peer|connection timed out|i\/o timeout|TLS handshake timeout|could not resolve host|temporary failure (?:in name resolution|resolving))\b/i
const httpStatus = /\b(?:HTTP(?:\/[\d.]+)?|status(?: code)?|returned error|response code)[: =]+(\d{3})\b/i
const service = /\b(?:E(?:429|50[0234])|429 too many requests|500 internal server error|502 bad gateway|503 service unavailable|504 gateway timeout)\b/i
const errorLine = /^(?:##\[error\]|npm (?:err!|error\b)|error\b|fatal:|remote:|[EW]: (?:Failed to fetch|Unable to fetch)|⨯)/i

// The REST job log includes successful steps and runner cleanup. Use the failed step's
// time window (timestamps have whole-second precision) and command groups when present.
function failedDiagnostics(step, log) {
  const start = Date.parse(step.started_at)
  const end = Date.parse(step.completed_at) + 999
  const messages = []
  let inGroup = true
  for (const line of log.split(/\r?\n/)) {
    const stamp = line.match(/^\d{4}-\d\d-\d\dT[\d:.]+Z /)?.[0]
    const message = stripVTControlCharacters(line.slice(stamp?.length ?? 0)).trim()
    if (step.name.startsWith("Run ") && message.startsWith("##[group]Run ")) {
      inGroup = message.slice("##[group]".length) === step.name
    }
    if (!inGroup || !errorLine.test(message)) continue
    if (stamp) {
      const time = Date.parse(stamp.trim())
      if (time < start || time > end) continue
    }
    messages.push(message)
  }
  return messages
}

// Never return raw annotation or log text: download diagnostics may contain signed URLs.
export function transientReason({ job, annotations = [], log = "" }) {
  if (!["failure", "cancelled"].includes(job.conclusion)) return null
  const failures = annotations.filter(a => a.annotation_level === "failure").map(a => a.message ?? "")
  const steps = job.steps ?? []
  if (failures.some(m => userCancelled.test(m) || permanent.test(m))) return null
  if (!job.runner_id && !job.runner_name && !steps.length && failures.some(m => assignment.test(m))) {
    return "hosted runner unavailable"
  }
  if (failures.some(m => hostedError.test(m) || runnerLost.test(m))) return "hosted runner interrupted"
  // Cancellations without an explicit infrastructure failure are never presumed transient.
  if (job.conclusion !== "failure") return null
  const failed = steps.filter(s => s.conclusion === "failure")
  if (failed.length !== 1 || !onlineStep.test(failed[0].name)) return null
  const messages = [...failures, ...failedDiagnostics(failed[0], log)]
  const statuses = messages.map(m => httpStatus.exec(m)?.[1]).filter(Boolean)
  if (messages.some(m => permanent.test(m)) || statuses.some(s => s.startsWith("4") && s !== "429")) return null
  if (messages.some(m => network.test(m))) return "temporary network failure"
  if (messages.some(m => service.test(m)) || statuses.some(s => /^(429|50[0234])$/.test(s))) return "temporary service failure"
  return null
}
