import { expect, it, vi } from "vitest"
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react"
import { TransferBatchesPanel } from "../../src/ui/transfer-batches.js"
import { $lang } from "../../src/ui/i18n/index.js"
$lang.set("zh")
it("展示逐文件错误，冲突覆盖需要明确确认", async () => {
 const batch = {id:"b",server:"服务器甲",direction:"upload",source:"/data",target:"/remote/data",state:"partial",total:10,transferred:3,counts:{files:2,directories:0,completed:0,failed:1,conflict:1,skipped:0,cancelled:0}}
 const get = vi.fn(async (op: string) => op === "listTransferBatches" ? [batch] : op === "getTransferBatch" ? {batch,entryCount:2,entries:[{id:"e",path:"broken.csv",kind:"file",state:"failed",size:5,transferred:0,error:"Permission denied"},{id:"c",path:"existing.csv",kind:"file",state:"conflict",size:5,transferred:0}]} : {})
 render(<TransferBatchesPanel client={{get: get as never}} onCompleted={() => {}} />)
 await screen.findByRole("button",{name:"传输任务"}); expect(screen.queryByText("服务器甲")).toBeNull(); expect(screen.queryByText("/remote/data")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"传输任务"})); await screen.findByText(/服务器甲/); fireEvent.click(screen.getByRole("button",{name:"查看传输：data"}))
 await screen.findByText("broken.csv"); expect(screen.getByText("Permission denied")).toBeTruthy()
 fireEvent.click(screen.getByRole("button",{name:"覆盖"})); expect(get.mock.calls.some(c => c[0] === "resolveTransferConflict")).toBe(false)
 fireEvent.click(screen.getByRole("button",{name:"确认替换"})); await waitFor(() => expect(get.mock.calls.some(c => c[0] === "resolveTransferConflict")).toBe(true))
})

it("按任务独立估算速度和剩余时间，停滞、重传和结束后不沿用旧样本", async () => {
  vi.useFakeTimers()
  const counts = { files: 2, directories: 1, completed: 0, failed: 0, conflict: 0, skipped: 0, cancelled: 0 }
  const upload = {
    id: "up",
    direction: "upload",
    source: "/data",
    state: "scanning",
    total: 128 * 1024,
    transferred: 0,
    counts,
  }
  const download = {
    ...upload,
    id: "down",
    direction: "download",
    source: "/raw.csv",
    sources: ["/raw.csv"],
    total: 4096,
    counts: { ...counts, files: 1, directories: 0 },
  }
  const get = vi.fn(async () => structuredClone([upload, download]))
  const tick = async (ms = 500) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  }
  const panel = render(<TransferBatchesPanel client={{ get: get as never }} onCompleted={() => {}} />)
  const timings = () => Array.from(panel.container.querySelectorAll(".transfer-timing"), (el) => el.textContent)
  try {
    await tick(0)
    expect(timings()).toEqual([])
    upload.state = download.state = "running"
    await tick()
    expect(timings()).toEqual(["上传速度 —预计剩余 —"])
    upload.transferred = 1024
    download.transferred = 128
    await tick()
    expect(timings()).toEqual(["上传速度 2.0 KiB/s预计剩余 1 分 04 秒"])
    fireEvent.click(screen.getByRole("button", { name: "传输任务" }))
    expect(timings()).toEqual(["上传速度 2.0 KiB/s预计剩余 1 分 04 秒", "下载速度 256 B/s预计剩余 16 秒"])
    await tick()
    expect(timings()[0]).toBe("上传速度 1.0 KiB/s预计剩余 2 分 07 秒")
    await tick(3000)
    expect(timings()[0]).toBe("上传速度 0 B/s预计剩余 —")
    upload.transferred = 0
    download.state = "completed"
    await tick()
    expect(timings()).toEqual(["上传速度 —预计剩余 —"])
    upload.transferred = 2048
    await tick()
    expect(timings()).toEqual(["上传速度 4.0 KiB/s预计剩余 32 秒"])
    upload.state = "cancelled"
    await tick()
    expect(timings()).toEqual([])
    upload.state = "running"
    await tick()
    expect(timings()).toEqual(["上传速度 —预计剩余 —"])
    upload.total = upload.transferred + (3600 + 120 + 1) * 1024
    upload.transferred += 512
    await tick()
    expect(timings()).toEqual(["上传速度 1.0 KiB/s预计剩余 1 小时 02 分"])
    upload.counts.conflict = 1
    upload.transferred += 512
    await tick()
    expect(timings()).toEqual(["上传速度 1.0 KiB/s预计剩余 —"])
    upload.state = "failed"
    await tick()
    expect(timings()).toEqual([])
  } finally {
    panel.unmount()
    vi.useRealTimers()
  }
})
