import { existsSync, statSync } from "node:fs"
import { expect, it, vi } from "vitest"
import { launchKernelChannel } from "../../src/kernel/channel.js"
import type { JupyterConnectionInfo } from "spawnteract"

const launch = vi.hoisted(() => ({ path:"", mode:0, ports:[] as number[] }))
vi.mock("spawnteract", () => ({
  launchSpecFromConnectionInfo: async (_spec:unknown, config:JupyterConnectionInfo, path:string) => {
    launch.path = path
    launch.mode = statSync(path).mode & 0o777
    launch.ports = [config.shell_port, config.iopub_port, config.hb_port, config.control_port, config.stdin_port]
    throw new Error("launcher refused test connection file")
  },
}))

it("uses five distinct ports and cleans up the private connection file on pre-spawn failure", async () => {
  await expect(launchKernelChannel({
    interpreter: { language: "python", path: process.execPath },
  })).rejects.toThrow("launcher refused test connection file")
  expect(new Set(launch.ports).size).toBe(5)
  expect(launch.ports.every(port => port > 0 && port <= 65535)).toBe(true)
  if (process.platform !== "win32") expect(launch.mode).toBe(0o600)
  expect(existsSync(launch.path)).toBe(false)
})
