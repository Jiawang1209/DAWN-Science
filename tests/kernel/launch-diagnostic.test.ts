import { expect, it, vi } from "vitest"
import { launchKernelChannel } from "../../src/kernel/channel.js"

vi.mock("spawnteract", () => ({
  launchSpec: async () => {
    throw new Error("launcher refused test connection file")
  },
}))

it("shows the diagnostic tail when launch fails before a kernel process exists", async () => {
  await expect(launchKernelChannel({
    interpreter: { language: "python", path: process.execPath },
  })).rejects.toThrow("launcher refused test connection file")
})
