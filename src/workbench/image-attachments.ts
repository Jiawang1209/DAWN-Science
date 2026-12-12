import { readFile } from "node:fs/promises"
import { extname } from "node:path"
import { resizeImage } from "@earendil-works/pi-coding-agent"
import type { ImageAttachment } from "../runtime/types.js"
import { fault } from "./server.js"

const 图片类型: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
}

/**
 * 一张图**不缩放也送得出去**的上限。
 *
 * 各家的内联图片上限普遍在 5MB（base64 之后），而 base64 会把体积撑大约 4/3。
 * 3.5MiB 的原始字节 ≈ 4.7MB 的 base64，留了一点余量。
 * **这个数是我们自己定的**，pi 没有把它的那份导出来。
 */
const 免缩上限 = 3.5 * 1024 * 1024

/**
 * 把路径读成能直接送进模型的附件（协议 4.12，2026-08-13）。
 *
 * ## 依赖决策：坐在 `resizeImage` 上，而不是 `processImage`
 *
 * ① **用到的导出符号**：`resizeImage(bytes, mimeType, opts)` →
 *    `{ data /* 已经是 base64 *\/, mimeType, … } | null`。
 * ② **放弃了什么**：pi 内部那个 `processImage` 更合身（它就返回
 *    `{ok, data, mimeType, hints}`），但**它不在 pi 的公开出口里**，
 *    而 package.json 的 exports 只放行 `.` / `./rpc-entry` / `./client`——
 *    深引会在打包时炸，而且那是踩进别人内部结构。
 *    代价是拿不到它的 `hints`（那几句给模型的尺寸说明）。
 * ③ **我们的不变式挂在哪**：`resizeImage` 在 Photon(WASM) 起不来时
 *    **返回 null**——照抄它的话，一台没有 WASM 的机器上每一张图都会失败。
 *    所以**小图根本不进缩放**（直接 base64），只有真的超上限才交给它；
 *    那时 null 是一个诚实的失败，点名是哪一张（规格 7.5）。
 */
/**
 * 把要送进模型的那几张缩成**转录里存的预览**（协议 4.14）。
 *
 * **失败就跳过这一张，不抛**：预览只是给人看的，
 * 而这一刻那句话已经发出去了——为了一张缩略图把整轮对话弄失败是本末倒置。
 */
export async function 缩成预览(附图: readonly ImageAttachment[]): Promise<string[]> {
  const 出: string[] = []
  for (const one of 附图) {
    try {
      const bytes = Buffer.from(one.data, "base64")
      const r = await resizeImage(bytes, one.mimeType, { maxWidth: 320, maxHeight: 320 })
      出.push(r ? `data:${r.mimeType};base64,${r.data}` : `data:${one.mimeType};base64,${one.data}`)
    } catch {
      // 缩不动就原样给：**看得见比省内存重要，而这里只有几张**
      出.push(`data:${one.mimeType};base64,${one.data}`)
    }
  }
  return 出
}

export async function 读成附件(
  来源: readonly ({ from: "path"; path: string } | { from: "bytes"; data: string; mimeType: string })[],
): Promise<ImageAttachment[]> {
  const 出: ImageAttachment[] = []
  for (const one of 来源) {
    /**
     * **粘贴进来的直接就位**：渲染进程手上已经是字节了，
     * 这一层没有任何可做的——不读盘、不改形状。
     *
     * 缩放这里也不做：剪贴板里的截图是屏幕尺寸的，通常远在上限之内；
     * 真的超了的话由下面那条路一样的判断接住——**但那要有字节长度，
     * 而 base64 的长度换算成原始字节是 ×3/4**。
     */
    if (one.from === "bytes") {
      const 原始字节 = Math.floor((one.data.length * 3) / 4)
      if (原始字节 > 免缩上限) {
        throw fault("invalid_request", "粘贴的这张图太大了（约 {0}MB，上限 3.5MB）", Math.round(原始字节 / 1024 / 1024))
      }
      出.push({ data: one.data, mimeType: one.mimeType })
      continue
    }
    const p = one.path
    const mime = 图片类型[extname(p).toLowerCase()]
    if (!mime) {
      throw fault("invalid_request", "不认识这个图片格式：{0}（认得 png / jpg / gif / webp / bmp / tiff）", p)
    }
    let bytes: Buffer
    try {
      bytes = await readFile(p)
    } catch (e) {
      throw fault("invalid_request", "读不了这张图：{0}——{1}", p, e instanceof Error ? e.message : String(e))
    }
    if (bytes.byteLength <= 免缩上限) {
      出.push({ data: bytes.toString("base64"), mimeType: mime })
      continue
    }
    const r = await resizeImage(bytes, mime, { maxBytes: 免缩上限 })
    if (!r) {
      throw fault("invalid_request", "这张图太大且缩不下来：{0}（{1}MB）", p, Math.round(bytes.byteLength / 1024 / 1024))
    }
    出.push({ data: r.data, mimeType: r.mimeType })
  }
  return 出
}
