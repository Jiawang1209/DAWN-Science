import assert from "node:assert/strict"
import { test } from "node:test"
import { transientReason } from "./transient.mjs"

const failure = message => ({ annotation_level: "failure", message })
const failed = name => ({ conclusion: "failure", steps: [{ name, conclusion: "failure" }] })
// v1.1.19, package job 160852350227. The macOS runner never picked up the job.
const queued = { conclusion: "cancelled", runner_id: 0, runner_name: "", steps: [] }
const unavailable = failure("The job was not acquired by Runner of type hosted even after multiple attempts")
const notice = {
  annotation_level: "notice",
  message: "Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.",
}

test("retry hosted runner acquisition failure even with no step or log", () => {
  assert.equal(transientReason({ job: queued, annotations: [unavailable, notice] }), "hosted runner unavailable")
  for (const annotations of [[], [notice], [failure(notice.message)], [failure("The operation was canceled.")],
    [failure("The run was cancelled by user"), unavailable]]) {
    assert.equal(transientReason({ job: queued, annotations }), null)
  }
  for (const conclusion of ["success", "skipped", "timed_out"]) {
    assert.equal(transientReason({ job: { ...queued, conclusion }, annotations: [unavailable] }), null)
  }
})

test("explicit runner failures differ from an ordinary cancellation", () => {
  const job = { ...failed("Run npm ci"), runner_id: 123, conclusion: "cancelled" }
  for (const message of [
    "The hosted runner has encountered an error. Please try running the job again.",
    "The runner has lost communication with the server.",
    "The runner: GitHub Actions 1000001610 lost communication with the server.",
  ]) {
    assert.equal(transientReason({ job, annotations: [failure(message)] }), "hosted runner interrupted")
  }
  assert.equal(transientReason({ job, annotations: [unavailable], log: "npm error code ECONNRESET" }), null)
})

test("only report a fixed reason for explicit network and service failures", () => {
  const examples = [
    ["Run actions/checkout@v6", "fatal: unable to access 'https://example.invalid/': The requested URL returned error: 503"],
    ["Run actions/setup-node@v6", "##[error]read ECONNRESET"],
    ["Linux 打包机依赖", "E: Failed to fetch x Temporary failure resolving 'example.invalid'"],
    ["Run npm ci", "npm error code EAI_AGAIN"],
    ["Run npm ci", "npm ERR! code ETIMEDOUT"],
    ["Run npx electron-builder --mac --publish never", "  ⨯ cannot download https://example.invalid/?token=private status code: 502"],
    ["Run actions/upload-artifact@v4", "##[error]Failed to create artifact: 429 Too Many Requests"],
  ]
  for (const [name, log] of examples) {
    assert.match(transientReason({ job: failed(name), log }), /^temporary (network|service) failure$/)
  }
  assert.equal(transientReason({ job: failed("Run npm ci"), annotations: [failure("socket hang up")] }),
    "temporary network failure")
})

test("no retries for compilation, permissions, configuration, application tests or vague errors", () => {
  for (const name of ["Run npm run typecheck", "Run npm run build", "tag 与 package.json 的版本要对得上",
    "Smoke test packaged CLI with system Node", "Verify Windows application, installer and portable icons"]) {
    assert.equal(transientReason({ job: failed(name), annotations: [failure("HTTP 503")], log: "Error: ETIMEDOUT" }), null)
  }
  for (const log of ["##[error]Process completed with exit code 1.", "##[error]Timed out after 20 minutes.",
    "npm warn read ECONNRESET", "npm error code ERESOLVE", "npm error code 5030",
    "npm error code ETIMEDOUT\nnpm error HTTP 403", "##[error]Filename too long",
    "Error: EACCES\nError: socket hang up", "success with 503 packages"]) {
    assert.equal(transientReason({ job: failed("Run npm ci"), log }), null)
  }
})

test("an earlier step's transient warning and cleanup errors cannot hide a permanent packaging failure", () => {
  const job = failed("Run npx electron-builder --mac --publish never")
  Object.assign(job.steps[0], { started_at: "2026-12-26T23:17:00Z", completed_at: "2026-12-26T23:17:30Z" })
  const log = [
    "2026-12-26T23:16:59.000Z npm error code ECONNRESET",
    "2026-12-26T23:17:00.010Z ##[group]Run npm ci",
    "2026-12-26T23:17:00.020Z npm error code ETIMEDOUT",
    "2026-12-26T23:17:00.100Z ##[group]Run npx electron-builder --mac --publish never",
    "2026-12-26T23:17:30.100Z ##[error]Process completed with exit code 1.",
    "2026-12-26T23:17:31.000Z ##[error]HTTP 502",
  ].join("\r\n")
  assert.equal(transientReason({ job, log }), null)
  assert.ok(transientReason({ job, log: log.replace("Process completed", "socket hang up") }))
})
