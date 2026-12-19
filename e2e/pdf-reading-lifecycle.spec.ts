import {randomBytes} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {PDFDocument,StandardFonts} from 'pdf-lib'
import {test,expect,在项目里开会话,进坞} from './fixtures.js'

async function paper(version:string,pages:number,large=false){
 const document=await PDFDocument.create(),font=await document.embedFont(StandardFonts.Helvetica)
 for(let number=1;number<=pages;number++)document.addPage([480,640]).drawText(`Version ${version}, research page ${number}`,{x:35,y:550,font,size:20})
 if(large)await document.attach(randomBytes(20*1024*1024),'workload.bin')
 return document.save()
}
async function openFiles(page:Parameters<typeof 在项目里开会话>[0]){
 await 在项目里开会话(page);await 进坞(page,'文件');await page.getByRole('button',{name:'刷新当前文件夹和文件内容',exact:true}).click()
}

test('a closed PDF is read again and rejects its stale citation after the file changes',async({dawn},info)=>{
 const {page,workspace}=dawn,file=join(workspace,'versioned.pdf')
 writeFileSync(file,await paper('A',2));await openFiles(page)
 await page.getByText('versioned.pdf',{exact:true}).click()
 await expect(page.locator('.pdf-page canvas')).toHaveAttribute('data-rendered','true')
 const title=page.locator('.pdf-page .textLayer span').filter({hasText:'Version A, research page 1'})
 await title.selectText();await title.dispatchEvent('mouseup')
 await page.getByRole('button',{name:'向 AI 提问',exact:true}).click()
 await expect(page.locator('.selection-quote-cards')).toContainText('Version A')
 await page.getByRole('button',{name:'收起预览',exact:true}).click()
 await expect.poll(()=>page.workers().length).toBe(0)
 writeFileSync(file,await paper('B',3))
 await page.locator('.selection-quote-source').click()
 await expect(page.getByRole('spinbutton',{name:'PDF 页码',exact:true})).toHaveAttribute('max','3',{timeout:4000})
 await expect(page.locator('.pdf-reading-status')).toContainText('PDF 文件版本已变化')
 await expect(page.locator('.pdf-page .textLayer')).toContainText('Version B')
 await expect(page.locator('.pdf-evidence-match')).toHaveCount(0)
 await page.screenshot({path:info.outputPath('pdf-replaced-source.png'),animations:'disabled'})
})

test('large PDF open-close cycles record retained memory and release every worker',async({dawn},info)=>{
 const {page,workspace,app}=dawn,bytes=await paper('memory',12,true)
 writeFileSync(join(workspace,'lifecycle.pdf'),bytes);await openFiles(page)
 const cdp=await page.context().newCDPSession(page)
 const memory=async()=>({heap:await cdp.send('Runtime.getHeapUsage'),processes:await app.evaluate(({app})=>app.getAppMetrics().map(metric=>({type:metric.type,memory:metric.memory})))})
 await cdp.send('HeapProfiler.collectGarbage')
 const baseline=await memory(),decoder=await page.evaluate(()=>typeof (Uint8Array as any).fromBase64),cycles=[]
 for(let index=0;index<3;index++){
  const started=Date.now();await page.getByText('lifecycle.pdf',{exact:true}).click()
  await expect(page.locator('.pdf-page canvas')).toHaveAttribute('data-rendered','true')
  const openMs=Date.now()-started,opened=await memory()
  // Keep the old element to check its pixel buffer, even after React removes it.
  await page.evaluate(()=>{(window as any).__closedPdfCanvas=document.querySelector('.pdf-page canvas')})
  await page.getByRole('button',{name:'收起预览',exact:true}).click()
  await expect.poll(()=>page.workers().length).toBe(0)
  const closed=await memory(),canvas=await page.evaluate(()=>{const canvas=(window as any).__closedPdfCanvas as HTMLCanvasElement;const result={width:canvas.width,height:canvas.height};delete (window as any).__closedPdfCanvas;return result})
  await cdp.send('HeapProfiler.collectGarbage')
  cycles.push({index,openMs,opened,closed,canvas,afterDiagnosticCollection:await memory(),workersAfterClose:page.workers().length})
 }
 await cdp.detach()
 writeFileSync(info.outputPath('pdf-lifecycle-memory.json'),JSON.stringify({fixtureBytes:bytes.length,decoder,baseline,cycles,notes:['Synthetic 20 MiB attachment workload, not an image decoding benchmark.','Normal closed samples are collected before explicitly forced diagnostic renderer GC.','The detached canvas is deliberately retained briefly to inspect backing-store release; it is removed before diagnostic GC.']},null,2))
 expect(cycles.map(cycle=>cycle.canvas)).toEqual(Array.from({length:3},()=>({width:0,height:0})))
})
