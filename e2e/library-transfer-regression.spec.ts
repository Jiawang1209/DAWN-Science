import {createHash} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {PDFDocument} from 'pdf-lib'
import type {LibraryPaper,LiteratureLibrary} from '../src/protocol/literature-library.js'
import type {PdfReadingRecord} from '../src/protocol/pdf-reading.js'
import {test,expect,在项目里开会话,进坞} from './fixtures.js'
import {pdfOption} from './pdf-actions.js'

for(const preopen of [false,true])test(`moving a duplicate paper preserves its source annotation in a ${preopen?'previously opened':'new'} library reader`,async({dawn},info)=>{
  const {page,workspace}=dawn,pdf=await PDFDocument.create()
  pdf.addPage([480,640]).drawText('Annotation transfer evidence',{x:40,y:540,size:18})
  const bytes=await pdf.save(),path=join(workspace,'transfer.pdf')
  writeFileSync(path,bytes)
  const document={scope:'local:'+workspace,path,fingerprint:createHash('sha256').update(bytes).digest('hex')}
  await 在项目里开会话(page)
  const libraries=await page.evaluate(async({document,preopen})=>{
    const client=window.dawn! as unknown as {invoke:(op:string,request:unknown)=>Promise<{ok:boolean;data?:unknown;error?:unknown}>}
    const call=async<T,>(op:string,request:unknown)=>{const result=await client.invoke(op,request);if(!result.ok)throw Error(JSON.stringify(result.error));return result.data as T}
    const tasks=await call<{sessionId:string}[]>('listTasks',{}),sessionId=tasks[0]!.sessionId
    const from=await call<LiteratureLibrary>('editLiteratureLibrary',{sessionId,action:'create',name:'Source annotations'})
    const to=await call<LiteratureLibrary>('editLiteratureLibrary',{sessionId,action:'create',name:'Destination annotations'})
    const original=await call<PdfReadingRecord>('getPdfReading',{document})
    const noted=await call<PdfReadingRecord>('putPdfReading',{document,revision:original.revision,content:{page:1,zoom:1,annotations:[{id:'transfer-note',page:1,kind:'highlight',quote:'Annotation transfer evidence',rects:[[.08,.13,.75,.18]],note:'Keep the source reading note',createdAt:1}]}})
    await call<LibraryPaper>('addLiteraturePdf',{sessionId,jobId:crypto.randomUUID(),libraryId:from.id,document})
    await call<PdfReadingRecord>('putPdfReading',{document,revision:noted.revision,content:{page:1,zoom:1,annotations:[]}})
    const target=await call<LibraryPaper>('addLiteraturePdf',{sessionId,jobId:crypto.randomUUID(),libraryId:to.id,document})
    if(preopen)await call('openLiteraturePaper',{sessionId,id:target.id})
    return{from:from.id,to:to.id}
  },{document,preopen})
  await 进坞(page,'文件')
  await page.getByRole('button',{name:'刷新当前文件夹和文件内容',exact:true}).click()
  await page.getByText('transfer.pdf',{exact:true}).click()
  await expect(page.locator('.pdf-page canvas').first()).toHaveAttribute('data-rendered','true')
  await page.getByRole('button',{name:'展开 PDF 阅读',exact:true}).click()
  await pdfOption(page,'文献库管理')
  await page.getByRole('combobox',{name:'当前文献库',exact:true}).selectOption(libraries.from)
  await page.getByRole('checkbox',{name:'选中此条题录',exact:true}).check()
  await page.getByRole('combobox',{name:'条目转入目标库',exact:true}).selectOption(libraries.to)
  await page.getByRole('button',{name:'移动所选条目到目标库',exact:true}).click()
  await expect(page.locator('.literature-paper')).toHaveCount(0)
  await page.getByRole('combobox',{name:'当前文献库',exact:true}).selectOption(libraries.to)
  await expect(page.locator('.literature-paper')).toHaveCount(1)
  await page.getByRole('button',{name:'打开馆藏 PDF',exact:true}).click()
  await expect(page.locator('.pdf-page canvas').first()).toHaveAttribute('data-rendered','true')
  const expand=page.getByRole('button',{name:'展开 PDF 阅读',exact:true})
  if(await expand.isVisible())await expand.click()
  await expect(page.locator('.pdf-page canvas').first()).toHaveAttribute('data-rendered','true')
  await expect(page.locator('.pdf-page .textLayer')).toContainText('Annotation transfer evidence')
  await expect(page.locator('.pdf-annotation-highlight')).toHaveCount(1)
  await page.getByRole('button',{name:'标注与笔记',exact:true}).click()
  await expect(page.locator('.pdf-annotation-note textarea')).toHaveValue('Keep the source reading note')
  await page.screenshot({path:info.outputPath('merged-library-annotation.png'),animations:'disabled'})
})
