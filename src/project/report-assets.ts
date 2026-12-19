import { createHash } from "node:crypto"
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs"
import { extname, join } from "node:path"
import { 报告目录 } from "../policy/science-layout.js"

export type ReportAsset = {path:string; digest:string}
const directory = 报告目录 + "/assets"
export function assetPath({path,digest}: ReportAsset) {
  const ext = extname(path).toLowerCase()
  if (!/^[a-f0-9]{64}$/.test(digest) || !/^\.(?:png|jpe?g|webp|gif|svg|csv|tsv|xlsx)$/.test(ext))
    throw Error("无效的报告图表")
  return directory + "/" + digest + ext
}

// Only embed files whose bytes match the captured output version. Never
// follow links, or read a source data directory to populate the results.
export function verifiedBytes(root: string, path: string, digest: string, budget: {left: number}) {
  let file = root
  for (const part of path.split("/")) {
    file = join(file, part)
    if (lstatSync(file).isSymbolicLink()) throw Error("路径是链接")
  }
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > Math.min(8 * 1024 * 1024, budget.left)) throw Error("超出预览范围")
    budget.left -= stat.size
    const bytes = readFileSync(fd)
    if (createHash("sha256").update(bytes).digest("hex") !== digest) throw Error("版本变化")
    return bytes
  } finally { closeSync(fd) }
}

// Immutable files are created before the Markdown transaction. Never replace an
// existing snapshot, even when the original chart has since been regenerated.
export function installAssets(root:string, assets:ReportAsset[]) {
  if (!assets.length) return
  const dir = join(root,directory)
  if (!lstatSync(dir,{throwIfNoEntry:false})) mkdirSync(dir,{mode:0o700})
  if (!lstatSync(dir).isDirectory()) throw Error("报告图表目录不可用")
  const budget = {left:32*1024*1024}
  for (const asset of assets) {
    const path = assetPath(asset)
    const bytes = verifiedBytes(root,asset.path,asset.digest,budget)
    if (lstatSync(join(root,path),{throwIfNoEntry:false})) {
      verifiedBytes(root,path,asset.digest,{left:bytes.length})
    } else {
      writeFileSync(join(root,path),bytes,{flag:"wx",mode:0o600})
    }
  }
}
