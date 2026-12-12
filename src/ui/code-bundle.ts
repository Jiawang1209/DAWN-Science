import type { Cell } from '../protocol/notebook-cells.js'
import type { CodeDocument } from './state/code-editor.js'
import { auditScript } from './code-analysis.js'
import { isKernelPlotOutput, kernelPlotFilename } from './kernel-plot-model.js'
import { t } from './i18n/index.js'

type Run = NonNullable<CodeDocument['lastRun']> & { id:string; at:number }

// Only the active snapshot. A shared kernel may contain other scripts' cells.
export async function scriptBundle(doc: Pick<CodeDocument,'id'|'language'|'text'>, runs: readonly Run[], cells: readonly Cell[]) {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const ext = doc.language === 'R' ? '.R' : doc.language === 'python' ? '.py' : '.txt'
  const script = 'script' + ext
  const audit = auditScript(doc.text, doc.language)
  const index = new Map(cells.map(cell => [cell.id,cell]))
  const executions = []
  let remaining = 64 * 1024 * 1024
  function add(path:string, content:string, base64 = false) {
    remaining -= base64 ? content.length : new TextEncoder().encode(content).length
    if (remaining < 0) throw Error(t("打包内容超过 64 MiB，请分别导出脚本和图片"))
    zip.file(path,content,{base64})
  }
  add(script,doc.text)
  for (const run of [...runs].reverse()) {
    if (run.id !== doc.id || run.snapshot !== doc.text || run.language !== doc.language || !run.cellId) continue
    const cell = index.get(run.cellId)
    if (!cell || cell.orphan || cell.code !== run.code || cell.language !== run.language) continue
    const dir: string = 'runs/' + String(executions.length + 1).padStart(3,'0') + '/'
    const source = run.selection ? dir + 'selection' + ext : script
    if (run.selection) add(source,run.code)
    const plots = cell.outputs.filter(isKernelPlotOutput).map(({output},i) => {
      const path = dir + kernelPlotFilename(output.mediaType,String(i + 1))
      add(path,output.data,output.mediaType !== 'image/svg+xml')
      return path
    })
    executions.push({number:cell.n, source, firstLine:run.firstLine, status:cell.status, recordedAt:run.at, elapsedMs:run.elapsedMs, plots})
  }
  zip.file('manifest.json',JSON.stringify({
    format:1, script, language:doc.language, dependencies:audit.deps, warnings:audit.notes, executions,
    scope:'Retained runs matching this draft only. Dependencies are inferred. Data files and kernel state are not included.',
  },null,2))
  return zip.generateAsync({type:'uint8array'})
}
