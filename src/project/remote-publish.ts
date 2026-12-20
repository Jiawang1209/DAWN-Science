import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix } from 'node:path'
import { 报告目录 } from '../policy/science-layout.js'
import { reportIndex, stepPath, summaryPath } from './analysis-reports.js'
import { publishAnalysis, type Ask } from './publish-report.js'
import { recordedExecution, type RemoteAnalysisScope } from './remote-analysis.js'
import {
  assetLimit, checkTarget, installSnapshot, commitReports, readIndex, readSnapshot, scopeKey,
  unchanged, withReportLock, type Snapshot,
} from './remote-report-files.js'

const busy = new Set<string>()

// Reuse the local report worker and Markdown merger in a private, short-lived directory.
// Only host-observed scripts and result files can become report sources, never the raw data tree.
export async function publishRemoteAnalysis(target: RemoteAnalysisScope, ask: Ask,
  publish: typeof publishAnalysis = publishAnalysis) {
  const key = scopeKey(target)
  if (busy.has(key)) throw Error('当前项目正在生成报告，请稍后查看。')
  busy.add(key)
  let scratch: string | undefined
  try {
    const snapshot = await readIndex(target)
    if (!snapshot?.index.steps.length) throw Error('没有可用于报告的分析步骤。')
    const {index, original} = snapshot
    const documents = new Map<string, Snapshot | undefined>()
    const sources = new Map<string, Snapshot>()
    const requested = new Set<string>()
    for (const [i,step] of index.steps.entries()) {
      if (!recordedExecution(target, step)) throw Error('分析记录与此服务器项目的执行历史不符，请重新运行相关步骤。')
      if (step.pending) documents.set(stepPath(step, i), undefined)
      if (step.script && step.versions?.[step.script]) requested.add(step.script)
      for (const path of step.outputs) {
        if (/^(results|figures)\//.test(path) && /\.(csv|tsv|xlsx|png|jpe?g|svg|webp|gif)$/i.test(path) &&
            !path.startsWith(报告目录+'/') && step.versions?.[path]) requested.add(path)
      }
    }
    documents.set(summaryPath,undefined)
    documents.set('README.md',undefined)
    if (requested.size > 128 || documents.size > 128) throw Error('项目报告文件过多，请分批生成。')
    const root = scratch = mkdtempSync(join(tmpdir(),'dawn-remote-report-'))
    let remaining = 64 * 1024 * 1024
    function stage(path: string, file: Snapshot) {
      remaining -= file.bytes.length
      if (remaining < 0) throw Error('项目报告素材超出大小限制。')
      const dest = join(root, path)
      mkdirSync(dirname(dest),{recursive:true,mode:0o700})
      writeFileSync(dest,file.bytes,{flag:'wx',mode:0o600})
    }
    for (const path of documents.keys()) {
      const file = await readSnapshot(target,path)
      if (file) stage(path,file)
      documents.set(path,file)
    }
    if (!documents.get('README.md')) throw Error('请先在项目文件夹中补齐 README.md。')
    documents.set(reportIndex,original)
    stage(reportIndex,original)
    for (const path of requested) {
      const file = await readSnapshot(target,path,assetLimit)
      if (!file) throw Error('请先检查并重新运行相关步骤：' + path)
      stage(path,file)
      sources.set(path,file)
    }
    checkTarget(target)
    const result = await publish(root,ask,target.valid)
    // Never hold a session's execution lock while waiting for the model.
    await withReportLock(target,async()=>{
      await unchanged(target,reportIndex,original)
      for (const [path,before] of sources) await unchanged(target,path,before)
      const assets = posix.join(报告目录,'assets')
      for (const file of readdirSync(join(root,报告目录),{withFileTypes:true})) {
        if (!file.isDirectory() || file.name !== 'assets') continue
        for (const name of readdirSync(join(root,assets))) {
          const path = posix.join(assets,name)
          await installSnapshot(target,path,readFileSync(join(root,path)))
        }
      }
      const changes = [...documents].map(([path,before])=>({path,before,bytes:readFileSync(join(root,path))}))
      await commitReports(target,changes)
    })
    return result
  } finally {
    busy.delete(key)
    if (scratch) rmSync(scratch,{recursive:true,force:true})
  }
}
