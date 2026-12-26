import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { plan, schedule } from "./plan.mjs"

const unavailable = {
  annotation_level: "failure",
  message: "The job was not acquired by Runner of type hosted even after multiple attempts",
}
const job = (round, platform, id, extra = {}) => ({
  name: `${round ? "retry" + round : "package"} / installer-r${round}-${platform}`,
  id, steps: [], runner_id: 0, conclusion: "cancelled", ...extra,
})
const context = { round: 0, runId: "70", attempt: "2", missing: ["mac"], retryUpload: false }

function runner(t, round) {
  const dir = mkdtempSync(join(tmpdir(), "dawn-schedule-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const env = {
    GITHUB_RUN_ID: "70", GITHUB_RUN_ATTEMPT: "2", GITHUB_OUTPUT: join(dir, "output"),
    DAWN_ROUND: String(round), DAWN_MISSING: '["mac"]', DAWN_RETRY_UPLOAD: "false",
  }
  const delays = []
  const summaries = []
  const options = {
    report: message => summaries.push(message),
    wait: async ms => {
      assert.equal(existsSync(env.GITHUB_OUTPUT), false)
      delays.push(ms)
    },
    get: async path => {
      if (path === "actions/runs/70/attempts/2/jobs?per_page=100") {
        return { jobs: [job(round, "mac", 98, { check_run_url: "https://api.github.com/repos/x/y/check-runs/102" })] }
      }
      assert.equal(path, "check-runs/102/annotations?per_page=100")
      return [unavailable]
    },
  }
  return { env, options, delays, summaries }
}

test("a missing Mac runner gets three delayed retries on Linux, then stops", async t => {
  for (const [round, minutes] of [5, 15, 30].entries()) {
    const f = runner(t, round)
    await schedule(f.env, f.options)
    assert.deepEqual(f.delays, [minutes * 60_000])
    assert.equal(readFileSync(f.env.GITHUB_OUTPUT, "utf8"), 'next=["mac"]\n')
  }
  const f = runner(t, 3)
  await assert.rejects(schedule(f.env, f.options), /incomplete/)
  assert.deepEqual(f.delays, [])
  assert.equal(existsSync(f.env.GITHUB_OUTPUT), false)
  assert.match(f.summaries.join("\n"), /已用完三次/)
})

test("only retry this round's transient failures for still-missing platforms", async () => {
  const jobs = [
    job(1, "mac", 30),
    job(0, "win", 31), // older round with a different outcome
    job(1, "win", 32, { conclusion: "failure", steps: [{ name: "Run npm run build", conclusion: "failure" }] }),
    job(1, "linux-x64", 33), // already present on the release
    job(1, "linux-arm64", 34, { conclusion: "failure", steps: [{ name: "Run npm ci", conclusion: "failure" }] }),
  ]
  const get = async path => {
    if (path.includes("/attempts/2/jobs")) return { jobs }
    if (path.startsWith("check-runs/30/")) return [unavailable]
    if (path.startsWith("check-runs/32/") || path.startsWith("check-runs/34/")) return []
    if (path === "actions/jobs/32/logs") return "error TS1005: syntax error"
    if (path === "actions/jobs/34/logs") return "npm error code ECONNRESET"
    assert.fail(path)
  }
  const result = await plan({ ...context, round: 1, missing: ["mac", "win", "linux-arm64"], get })
  assert.deepEqual(result.retry, ["mac", "linux-arm64"])
  assert.equal(result.minutes, 15)
})

test("upload failure reuses the artifacts and a cancelled wait cannot start a new build", async t => {
  const f = runner(t, 1)
  f.env.DAWN_RETRY_UPLOAD = "true"
  f.options.get = async () => ({ jobs: [job(1, "mac", 22, { conclusion: "success" })] })
  await schedule(f.env, f.options)
  assert.equal(readFileSync(f.env.GITHUB_OUTPUT, "utf8"), "next=[]\n")
  assert.deepEqual(f.delays, [900_000])
  const cancelled = runner(t, 0)
  cancelled.options.wait = async () => { throw Error("cancelled") }
  await assert.rejects(schedule(cancelled.env, cancelled.options), /cancelled/)
  assert.equal(existsSync(cancelled.env.GITHUB_OUTPUT), false)
})

test("unknown faults, user cancellations and an incomplete release with no failed job stop", async t => {
  for (const jobs of [[], [job(0, "mac", 4)], [job(0, "mac", 4, { conclusion: "success" })]]) {
    const f = runner(t, 0)
    f.options.get = async path => path.startsWith("actions/runs") ? { jobs } : []
    await assert.rejects(schedule(f.env, f.options), /incomplete/)
    assert.equal(existsSync(f.env.GITHUB_OUTPUT), false)
    assert.deepEqual(f.delays, [])
  }
  const complete = await plan({ ...context, missing: [], get: () => assert.fail("no lookup required") })
  assert.equal(complete.minutes, 0)
  await assert.rejects(plan({ ...context, missing: ["untrusted"] }), /Invalid/)
})
