import {readFileSync,writeFileSync,copyFileSync,readdirSync,statSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {PDFDocument} from 'pdf-lib'
import type {Page,CDPSession} from '@playwright/test'
import {test,expect,在项目里开会话,进坞} from './fixtures.js'
import {pdfOption} from './pdf-actions.js'
import {writeLargePdf} from '../tests/helpers/large-pdf.js'
const require=createRequire(import.meta.url),{createCanvas}=require('@napi-rs/canvas') as typeof import('@napi-rs/canvas')
test.use({dawnOptions:{toolCall:{toolName:'literature_search_local',args:{query:'root growth'},when:'本地阅读证据验收',once:true}}})
async function workerMemory(cdp:CDPSession){
 const values:unknown[]=[]
 try{const {targetInfos}=await cdp.send('Target.getTargets');for(const target of targetInfos.filter(target=>target.type==='worker'&&target.url.includes('pdf.worker'))){
  const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:target.targetId,flatten:false})
  try{const response=new Promise<unknown>((resolve,reject)=>{const timer=setTimeout(()=>{cdp.off('Target.receivedMessageFromTarget',receive);reject(Error('Worker memory probe timed out'))},2000),receive=(event:any)=>{if(event.sessionId!==sessionId)return;const message=JSON.parse(event.message);if(message.id===1){clearTimeout(timer);cdp.off('Target.receivedMessageFromTarget',receive);resolve(message.result??message.error)}};cdp.on('Target.receivedMessageFromTarget',receive)})
   await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id:1,method:'Runtime.getHeapUsage'})});values.push({url:target.url,heap:await response})
  }finally{await cdp.send('Target.detachFromTarget',{sessionId})}
 }}catch(error){values.push({error:String(error)})}return values
}
async function open(page:Page,name:string){await 在项目里开会话(page);await 进坞(page,'文件');await page.getByRole('button',{name:'刷新当前文件夹和文件内容',exact:true}).click();const start=Date.now();await page.getByText(name,{exact:true}).click();await expect(page.locator('.pdf-page canvas').first()).toHaveAttribute('data-rendered','true');const ms=Date.now()-start;await page.getByRole('button',{name:'展开 PDF 阅读',exact:true}).click();return ms}
test('over 100 MiB PDF supports preview, collection, verified local AI search, translation and annotation export',async({dawn},info)=>{
 test.setTimeout(180000);const {page,workspace}=dawn,path=join(workspace,'large-pipeline.pdf');await writeLargePdf(path);const firstOpenMs=await open(page,'large-pipeline.pdf');await expect(page.locator('.pdf-reader')).toHaveAttribute('data-range-length',/134/)
 const span=page.locator('.pdf-page .textLayer span').filter({hasText:'Auxin regulates'}).first(),box=(await span.boundingBox())!;await page.mouse.move(box.x+2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width-2,box.y+box.height/2,{steps:12});await page.mouse.up();await page.getByRole('button',{name:'高亮选段',exact:true}).click();await expect(page.locator('.pdf-annotation-highlight')).toBeVisible()
 await pdfOption(page,'项目阅读资料库');await page.getByRole('button',{name:'收藏或更新当前文献',exact:true}).click();await expect(page.locator('.pdf-library-entry')).toHaveCount(1);await page.getByRole('button',{name:'关闭阅读资料库',exact:true}).click();const input=page.locator('main.main textarea.composer-field');await input.fill('本地阅读证据验收：检索 root growth 并给出原文来源');await input.press('Enter');await expect(page.locator('main.main .turn.agent')).toContainText('PDF p.1')
 await pdfOption(page,'全文对照翻译');await page.getByRole('button',{name:'开始全文翻译',exact:true}).click();await expect(page.locator('.pdf-translation-panel').getByRole('status')).toContainText('逐段翻译已完成');await page.getByRole('button',{name:'关闭对照译文',exact:true}).click();await pdfOption(page,'导出阅读标注');await expect(page.locator('.pdf-reading-status')).toContainText('annotated.pdf');const parent=join(workspace,'outputs/literature'),folder=join(parent,readdirSync(parent).find(name=>name.startsWith('reading-'))!),exported=await PDFDocument.load(readFileSync(join(folder,'annotated.pdf')));expect(exported.getPage(0).node.Annots()?.size()).toBe(1);writeFileSync(info.outputPath('large-chain.json'),JSON.stringify({sourceBytes:statSync(path).size,firstOpenMs,annotations:exported.getPage(0).node.Annots()?.size(),fixture:'Sparse attachment PDF, not image decode or disk throughput benchmark'},null,2))
})
test('a scanned derivative with native page numbering retains the real paper body and OCR provenance in translation',async({dawn},info)=>{
 test.skip(!process.env.DAWN_REAL_PDF||process.platform!=='darwin','Requires isolated real-paper copy and macOS Vision');test.setTimeout(120000);const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs'),root=dirname(require.resolve('pdfjs-dist/package.json')),task=getDocument({data:new Uint8Array(readFileSync(process.env.DAWN_REAL_PDF!)),useWasm:false,wasmUrl:join(root,'wasm/'),standardFontDataUrl:join(root,'standard_fonts/'),cMapUrl:join(root,'cmaps/'),cMapPacked:true});let png:Buffer
 try{const doc=await task.promise,p=await doc.getPage(1),viewport=p.getViewport({scale:1.5}),canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));await p.render({canvas:canvas as any,canvasContext:canvas.getContext('2d') as any,viewport}).promise;png=canvas.toBuffer('image/png')}finally{await task.destroy()}
 const pdf=await PDFDocument.create(),image=await pdf.embedPng(png!),sheet=pdf.addPage([600,800]);sheet.drawImage(image,{x:0,y:0,width:600,height:800});sheet.drawText('1',{x:300,y:8,size:10});writeFileSync(join(dawn.workspace,'real-scan.pdf'),await pdf.save());await open(dawn.page,'real-scan.pdf');await pdfOption(dawn.page,'本机 OCR 当前页');await expect(dawn.page.locator('.pdf-ocr-layer')).toContainText(process.env.DAWN_REAL_PDF_TEXT?.trim() || /Warming|Bacterial/i);await pdfOption(dawn.page,'全文对照翻译');await expect(dawn.page.locator('.pdf-translation-panel')).toContainText('当前译段来自 OCR');await dawn.page.getByRole('button',{name:'开始全文翻译',exact:true}).click();await expect(dawn.page.locator('.pdf-translation-panel').getByRole('status')).toContainText('逐段翻译已完成');await dawn.page.screenshot({path:info.outputPath('real-scan-translation.png'),animations:'disabled'});await dawn.page.locator('.pdf-translation-panel .pdf-panel-actions button[aria-pressed]').click();await expect.poll(()=>dawn.page.locator('.pdf-layout-paper canvas').evaluate((el:any)=>el.width)).toBeGreaterThan(100);await dawn.page.screenshot({path:info.outputPath('real-scan-layout.png'),animations:'disabled'})
})
test('real paper fresh-process reading and renderer CPU throttling retain bounded canvases during a sustained session',async({dawn},info)=>{
 test.skip(!process.env.DAWN_REAL_PDF,'Requires isolated real-paper copy')
 const duration=Number(process.env.DAWN_SOAK_MS??600000);test.setTimeout(duration+120000)
 const {page,app,workspace}=dawn,source=process.env.DAWN_REAL_PDF!
 const before=createHash('sha256').update(readFileSync(source)).digest('hex'),pdf=await PDFDocument.load(readFileSync(source)),pages=pdf.getPageCount()
 copyFileSync(source,join(workspace,'real-study.pdf'))
 const imageErrors:string[]=[]
 page.on('console',message=>{if(/JBig2 failed|ignoring XObject|Unable to decode/i.test(message.text()))imageErrors.push(message.text())})
 const processReady=await app.evaluate(()=>({uptimeMs:process.uptime()*1000,platform:process.platform,arch:process.arch}))
 const firstOpenMs=await open(page,'real-study.pdf'),cdp=await page.context().newCDPSession(page),samples:unknown[]=[],jumps:number[]=[]
 await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});await pdfOption(page,'连续阅读')
 for(const target of [6,7]){await page.locator('.pdf-page-input').fill(String(target));await page.locator('.pdf-page-input').press('Enter');await expect(page.locator(`.pdf-page[data-page="${target}"] canvas`)).toHaveAttribute('data-rendered','true');if(target===6)await page.locator('.pdf-page[data-page="6"] canvas').evaluate(canvas=>{(window as any).__overlappingPageCanvas=canvas})}
 expect(await page.locator('.pdf-page[data-page="6"] canvas').evaluate(canvas=>{const same=(window as any).__overlappingPageCanvas===canvas;delete (window as any).__overlappingPageCanvas;return same})).toBe(true)

 await page.evaluate(()=>{
  const metric={active:true,last:0,count:0,histogram:Array<number>(1001).fill(0),maxMs:0};(window as any).__soakFrames=metric
  const frame=(now:number)=>{if(!metric.active)return;if(metric.last){const gap=now-metric.last;metric.histogram[Math.min(1000,Math.ceil(gap))]!++;metric.count++;metric.maxMs=Math.max(metric.maxMs,gap)}metric.last=now;requestAnimationFrame(frame)}
  requestAnimationFrame(frame)
 })
 let cycles=0,maxCanvases=0;const started=Date.now()
 try{
  while(Date.now()-started<duration){
   const target=(cycles*5)%pages+1,start=Date.now()
   await page.getByRole('spinbutton',{name:'PDF 页码',exact:true}).fill(String(target));await page.getByRole('spinbutton',{name:'PDF 页码',exact:true}).press('Enter')
   await expect(page.locator(`.pdf-page[data-page="${target}"] canvas`)).toHaveAttribute('data-rendered','true');jumps.push(Date.now()-start)
   await page.locator('.pdf-reader-viewport').evaluate(el=>{el.scrollTop+=100})
   maxCanvases=Math.max(maxCanvases,await page.locator('.pdf-page canvas').count())
   if(cycles%10===0)samples.push({elapsedMs:Date.now()-started,heap:await cdp.send('Runtime.getHeapUsage'),processes:await app.evaluate(({app})=>app.getAppMetrics().map(p=>({type:p.type,memory:p.memory})))})
   cycles++;await page.waitForTimeout(1000)
  }
  await page.screenshot({path:info.outputPath('real-paper-soak.png'),animations:'disabled'})
 }finally{await cdp.send('Emulation.setCPUThrottlingRate',{rate:1})}
 const frames=await page.evaluate(()=>{const metric=(window as any).__soakFrames;metric.active=false;let count=0,p95Ms=0;for(let i=0;i<metric.histogram.length;i++){count+=metric.histogram[i];if(count>=metric.count*.95){p95Ms=i;break}}return{samples:metric.count,p95UpperMs:p95Ms,maxMs:metric.maxMs}})
 const activeReadingMs=Date.now()-started;await page.waitForTimeout(30000);const afterIdle={heap:await cdp.send('Runtime.getHeapUsage'),processes:await app.evaluate(({app})=>app.getAppMetrics().map(p=>({type:p.type,memory:p.memory})))};
 const workerHeaps=await workerMemory(cdp);expect(maxCanvases).toBeLessThanOrEqual(7);expect(imageErrors).toEqual([])
 await page.getByRole('button',{name:'还原 PDF 阅读',exact:true}).click();await page.getByRole('button',{name:'收起预览',exact:true}).click();await expect.poll(()=>page.workers().length).toBe(0)
 const closedProcesses=await app.evaluate(({app})=>app.getAppMetrics().map(p=>({type:p.type,memory:p.memory}))),afterClose=await cdp.send('Runtime.getHeapUsage');await cdp.send('HeapProfiler.collectGarbage');const afterDiagnosticGC=await cdp.send('Runtime.getHeapUsage'),gcProcesses=await app.evaluate(({app})=>app.getAppMetrics().map(p=>({type:p.type,memory:p.memory})));await cdp.detach()
 expect(createHash('sha256').update(readFileSync(source)).digest('hex')).toBe(before)
 writeFileSync(info.outputPath('real-paper-soak.json'),JSON.stringify({firstOpenMs,processReady,durationMs:Date.now()-started,cycles,pages,maxCanvases,workersAfterClose:page.workers().length,frames,jumpDriverMs:jumps,imageErrors,samples,activeReadingMs,afterIdle,workerHeaps,closedProcesses,gcProcesses,afterClose,afterDiagnosticGC,notes:['Renderer CPU throttling rate 4, not a low-spec physical machine.','Fresh process first open, not OS cold-cache.','One unique real paper; no claim of thousands of real papers.','Jump latency includes driver and polling; frame histogram uses 1 ms bins.','Diagnostic GC after closing is forced, not normal automatic reclamation.']},null,2))
})
