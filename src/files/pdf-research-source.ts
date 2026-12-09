import {inspectPdfFile} from './pdf-file-source.js'
import {createHash} from 'node:crypto'
import {readFile,stat} from 'node:fs/promises'
import {realpathSync} from 'node:fs'
import {relative,isAbsolute} from 'node:path'
import {resolveInWorkspace} from './access.js'
import {PdfDocumentRefSchema,type PdfDocumentRef} from '../protocol/pdf-reading.js'
export function researchPdfPath(workspace:string,document:PdfDocumentRef){
 PdfDocumentRefSchema.parse(document);if(document.scope!=='local:'+workspace)throw Error('PDF 不属于当前工作区')
 if(!isAbsolute(document.path))throw Error('PDF 来源必须使用绝对路径')
 // Both paths must share the host's spelling before relative(): /tmp and /private/tmp are the same root on macOS.
 return resolveInWorkspace(workspace,relative(realpathSync(workspace),realpathSync(document.path)))
}
export async function readResearchPdf(workspace:string,document:PdfDocumentRef){
 const path=researchPdfPath(workspace,document);if((await stat(path)).size>100*1024*1024)throw Error('PDF 读取上限为 100 MiB')
 const bytes=await readFile(path);if(bytes.byteLength>100*1024*1024)throw Error('PDF 读取上限为 100 MiB')
 if(createHash('sha256').update(bytes).digest('hex')!==document.fingerprint)throw Error('PDF 文件版本已变化，请重新打开后更新资料库')
 return{workspace,path,bytes}
}

export async function verifyResearchPdf(workspace:string,document:PdfDocumentRef,signal?:AbortSignal){const source=await inspectPdfFile(researchPdfPath(workspace,document),document.fingerprint,signal);researchPdfPath(workspace,document);return{workspace,...source}}
