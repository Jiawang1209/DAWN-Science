import { researchReport, reportStep } from './research-report.js'
import { incompleteOutput, outputText, outputExtension } from './result-check.js'
import type { Cell } from '../protocol/notebook-cells.js'
import type { CodeDocument } from './state/code-editor.js'
import { auditScript } from './code-analysis.js'
import { isKernelPlotOutput, kernelPlotFilename } from './kernel-plot-model.js'
import { t } from './i18n/index.js'

export type ProjectInput = { path: string; file: File }
type Project = {
  recordOutputs?: boolean
  inputs: ProjectInput[]
  environment: import('./state/code-editor.js').EditorServices['environment']
  sessionId: string
}

export function checkedInputPaths(inputs: ProjectInput[]) {
  const seen = new Set<string>()
  let bytes = 0
  if (inputs.length > 100) throw Error(t("项目附件最多 100 个"))
  return inputs.map(({path,file}) => {
    const name = path.normalize('NFC')
    const key = name.toLowerCase()
    if (!name || name.length > 512 || name.split('/').some(part =>
      !part || part.startsWith('.') || /[. ]$|[<>:"\\|?*\u0000-\u001f]/.test(part)) ||
      /^(runs|environment|manifest\.json|report\.html|readme\.md|sha256sums|script\.(py|r|txt))(\/|$)/.test(key) ||
      [...seen].some(p => p === key || p.startsWith(key + '/') || key.startsWith(p + '/')))
      throw Error(t("附件路径重复或无效，请使用项目内相对路径"))
    seen.add(key)
    bytes += file.size
    if (bytes > 64 * 1024 * 1024) throw Error(t("打包内容超过 64 MiB，请分别导出脚本和图片"))
    return name
  })
}

type Run = NonNullable<CodeDocument['lastRun']> & { id:string; at:number }

// Only the active snapshot. A shared kernel may contain other scripts' cells.
export async function scriptBundle(doc: Pick<CodeDocument,'id'|'language'|'text'>, runs: readonly Run[], cells: readonly Cell[], project?: Project) {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const ext = doc.language === 'R' ? '.R' : doc.language === 'python' ? '.py' : '.txt'
  const script = 'script' + ext
  const audit = auditScript(doc.text, doc.language)
  const index = new Map(cells.map(cell => [cell.id,cell]))
  const executions = []
  const sections: string[] = []
  const snapshots = new Map<string, string | null>()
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
    if (project && (!cell?.languageKnown || cell.status === 'running' || cell.interrupted)) continue
    if (!cell || cell.orphan || cell.code !== run.code || cell.language !== run.language) continue
    const dir: string = 'runs/' + String(executions.length + 1).padStart(3,'0') + '/'
    const source = run.selection ? dir + 'selection' + ext : script
    if (run.selection) add(source,run.code)
    const plots = cell.outputs.filter(isKernelPlotOutput).map(({output},i) => {
      const path = dir + kernelPlotFilename(output.mediaType,String(i + 1))
      add(path,output.data,output.mediaType !== 'image/svg+xml')
      return path
    })
    const instance = cell.outputs[0]?.kernelInstanceId
    let environment: string | null = null
    if (project && instance && cell.outputs.every(o => o.kernelInstanceId === instance)) {
      if (!snapshots.has(instance)) {
        const state = await project.environment?.(project.sessionId,run.language,instance).catch(() => undefined)
        if (state?.captured && state.kind === 'kernel' && state.language === run.language) {
          const path = 'environment/kernel-' + (snapshots.size + 1) + '.json'
          add(path, JSON.stringify({
            source:'kernel admission', fingerprint:state.id, language:state.language, version:state.version,
            platform:state.platform, packages:state.packages.map(({name,version})=>({name,version})),
            packagesTotal:state.packagesTotal, truncated:state.packagesTotal !== state.packages.length,
          },null,2))
          snapshots.set(instance,path)
        } else snapshots.set(instance,null)
      }
      environment = snapshots.get(instance) ?? null
    }
    const tables:string[]=[]
    let record: string | undefined
    if (project?.recordOutputs) {
      record=dir+'record.json'
      for(const item of cell.outputs) {
        const value=outputText(item)
        if(!value || incompleteOutput(item))continue
        const format=outputExtension(value)
        if(format==='txt')continue
        const filename=dir+'table-'+(tables.length+1)+'.'+format
        add(filename,value)
        tables.push(filename)
      }
      const outputs=cell.outputs.map(({output:o})=>{
        if(o.kind==='stream')return {stream:o.stream,text:o.text,truncated:o.truncated}
        if(o.kind==='error')return {error:o.ename,message:o.evalue,traceback:o.traceback}
        if(o.mediaType==='text/plain'&&!o.tooLarge)return {mediaType:o.mediaType,text:o.data,truncated:o.truncated}
        return {mediaType:o.mediaType,omitted:!!o.tooLarge||!o.mediaType.startsWith('image/')}
      })
      add(record,JSON.stringify({number:cell.n,who:cell.who,startedAt:cell.startedAt??null,status:cell.status,
        source,outputs,plots,tables,environment,independentVerification:'not_run',inputProvenance:'user_selected_at_export'},null,2))
    }
    const entry={...(record?{record,tables}:{}),...(project ? {environment} : {}),number:cell.n, source, firstLine:run.firstLine, status:cell.status, recordedAt:run.at, elapsedMs:run.elapsedMs, plots}
    executions.push(entry)
    if(project)sections.push(reportStep(cell,entry))
  }
  const inputs = project ? checkedInputPaths(project.inputs) : []
  if (project) {
    for (const [i, input] of project.inputs.entries()) {
      remaining -= input.file.size
      if (remaining < 0) throw Error(t("打包内容超过 64 MiB，请分别导出脚本和图片"))
      zip.file(inputs[i]!, await input.file.arrayBuffer())
    }
    const command = doc.language === 'R' ? 'Rscript --vanilla script.R' : 'python script.py'
    add('report.html', researchReport(script,inputs,sections,audit.notes))
    add('README.md', [
      '# DAWN Science', '', 'Open report.html offline for the execution index, figures and available results.', '',
      '1. Verify the extracted files with `shasum -a 256 -c SHA256SUMS` or `sha256sum -c SHA256SUMS`.',
      '2. Review script and input paths. Inputs are user-selected export-time copies, not verified historical inputs.',
      '3. Use an isolated environment. See manifest.json for per-run startup snapshots. A null environment is unknown.',
      '4. After reviewing all file writes, run `' + command + '` from a disposable copy of this directory.',
      'Selections, later package changes, external files, random state and in-memory objects may require additional setup.',
    ].join('\n'))
  }
  add('manifest.json',JSON.stringify({
    ...(project ? {inputs,report:"report.html",independentVerification:"not_run"} : {}),format:project ? 2 : 1, script, language:doc.language, dependencies:audit.deps, warnings:audit.notes, executions,
    scope:project ? 'Current script, matching retained executions, selected inputs at export and available kernel admission snapshots.' : 'Retained runs matching this draft only. Dependencies are inferred. Data files and kernel state are not included.',
  },null,2))
  if (project) {
    const sums = []
    for (const path of Object.keys(zip.files).sort()) {
      const entry = zip.file(path)
      if (!entry) continue
      const data = await entry.async('arraybuffer')
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',data))
      sums.push(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('') + '  ' + path)
    }
    add('SHA256SUMS', sums.join('\n') + '\n')
  }
  return zip.generateAsync({type:'uint8array'})
}
