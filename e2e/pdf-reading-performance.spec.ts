import {pdfOption} from './pdf-actions.js'
import {createHash} from 'node:crypto'
import {writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {PDFDocument,StandardFonts} from 'pdf-lib'
import {test,expect,在项目里开会话,进坞} from './fixtures.js'

async function pdfBytes(large=false){const doc=await PDFDocument.create();doc.setCreationDate(new Date('2026-01-01T00:00:00Z'));doc.setModificationDate(new Date('2026-01-01T00:00:00Z'));const font=await doc.embedFont(StandardFonts.Helvetica);for(let page=1;page<=(large?300:30);page++){const sheet=doc.addPage(page%11===0?[600,900]:[480,640]);sheet.drawText(`Reading performance page ${page}`,{x:35,y:560,font,size:20});sheet.drawText('A measured effect: -1.25, p < 0.05.',{x:35,y:500,font,size:14})}if(large){const data=new Uint8Array(80*1024*1024);let state=123456789;for(let i=0;i<data.length;i++){state^=state<<13;state^=state>>>17;state^=state<<5;data[i]=state&255}await doc.attach(data,'size-fixture.bin',{mimeType:'application/octet-stream'})}return doc.save()}
test('PDF controls stay responsive while an AI response streams',async({dawn},info)=>{
 const {page,app,workspace}=dawn
 const fixture=await pdfBytes(true)
 const processReady=await app.evaluate(()=>({processReadyUptimeMs:Math.round(process.uptime()*1000),platform:process.platform,arch:process.arch,electron:process.versions.electron}))
 writeFileSync(join(workspace,'performance.pdf'),fixture)
 await 在项目里开会话(page);await 进坞(page,'文件')
 await page.getByRole('button',{name:'刷新当前文件夹和文件内容',exact:true}).click()
 const baselineWorkers=page.workers().length
 const memoryBeforePdf=await app.evaluate(({app})=>app.getAppMetrics().map(metric=>({type:metric.type,pid:metric.pid,memory:metric.memory})))
 const opened=Date.now();await page.getByText('performance.pdf',{exact:true}).click()
 await expect(page.locator('.pdf-page canvas[data-rendered="true"]').first()).toBeVisible()
 const firstOpenMs=Date.now()-opened
 await expect(page.locator('.pdf-reader')).toHaveAttribute('data-range-length',String(fixture.length))
 await page.getByRole('button',{name:'展开 PDF 阅读',exact:true}).click()
 await expect(page.locator('.pdf-page canvas')).toHaveAttribute('data-rendered','true')
 await expect.poll(()=>page.workers().length).toBeGreaterThan(baselineWorkers)
 const workersWithPdf=page.workers().length
 const rangeBytesAtFirstPaint=await page.locator('.pdf-reader').getAttribute('data-range-bytes');expect(Number(rangeBytesAtFirstPaint)).toBeGreaterThan(0);expect(Number(rangeBytesAtFirstPaint)).toBeLessThan(fixture.length/4)
 const memoryWithPdf=await app.evaluate(({app})=>app.getAppMetrics().map(metric=>({type:metric.type,pid:metric.pid,memory:metric.memory})))
 await page.evaluate(()=>{
  const metric={clicks:[] as number[],inputs:[] as number[],frames:[] as number[],jumps:[] as number[],jump:undefined as {page:string;start:number}|undefined,active:true,last:0}
  ;(window as any).__pdfPerformance=metric
  const measured=(values:number[])=>{const start=performance.now();requestAnimationFrame(()=>requestAnimationFrame(()=>{if(metric.active)values.push(performance.now()-start)}))}
  document.addEventListener('click',event=>{if(metric.active&&event.target instanceof Element&&event.target.closest('.pdf-reader-toolbar .btn'))measured(metric.clicks)},true)
  document.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target instanceof HTMLInputElement&&event.target.classList.contains('pdf-page-input'))metric.jump={page:event.target.value,start:performance.now()}},true)
  new MutationObserver(()=>{if(metric.jump&&document.querySelector(`.pdf-page[data-page="${metric.jump.page}"] canvas[data-rendered="true"]`)){metric.jumps.push(performance.now()-metric.jump.start);metric.jump=undefined}}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-rendered']})
  document.addEventListener('input',event=>{if(metric.active&&event.target instanceof HTMLTextAreaElement)measured(metric.inputs)},true)
  const frame=(now:number)=>{if(!metric.active)return;if(metric.last)metric.frames.push(now-metric.last);metric.last=now;requestAnimationFrame(frame)};requestAnimationFrame(frame)
 })
 const input=page.locator('main.main textarea.composer-field')
 await input.fill('慢慢说 长回复 PDF 并行阅读');await input.press('Enter')
 await expect(page.getByRole('button',{name:'停止',exact:true})).toBeVisible()
 for(let index=0;index<12;index++){
  await page.getByRole('button',{name:'标注与笔记',exact:true}).click()
  await input.pressSequentially('x',{delay:10})
 }
 await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
 const metrics=await page.evaluate(()=>{
  const value=(window as any).__pdfPerformance;value.active=false
  const p95=(numbers:number[])=>{const sorted=[...numbers].sort((a,b)=>a-b);return sorted[Math.max(0,Math.ceil(sorted.length*.95)-1)]??0}
  return{clickP95Ms:p95(value.clicks),inputP95Ms:p95(value.inputs),frameP95Ms:p95(value.frames),clickSamples:value.clicks.length,inputSamples:value.inputs.length,frameSamples:value.frames.length}
 })
 if(await page.getByRole('button',{name:'停止',exact:true}).isVisible())await page.getByRole('button',{name:'停止',exact:true}).click()
 await expect(page.getByRole('button',{name:'发送',exact:true})).toBeVisible()
 const jumps:number[]=[]
 for(const target of [2,3,1,2,3,1]){
  const start=Date.now()
  // Use the page input for an explicit destination so the measurement includes real controls.
  await page.getByRole('spinbutton',{name:'PDF 页码',exact:true}).fill(String(target));await page.getByRole('spinbutton',{name:'PDF 页码',exact:true}).press('Enter')
  await expect(page.locator(`.pdf-page[data-page="${target}"] canvas`)).toHaveAttribute('data-rendered','true');jumps.push(Date.now()-start)
 }
 const renderJumps=await page.evaluate(()=>(window as any).__pdfPerformance.jumps as number[])
 await pdfOption(page,'连续阅读')
 const idleMetrics=await page.evaluate(async()=>{const frames:number[]=[];let last=performance.now();for(let i=0;i<60;i++)await new Promise<void>(resolve=>requestAnimationFrame(now=>{frames.push(now-last);last=now;resolve()}));const sorted=frames.slice(1).sort((a,b)=>a-b);return{p95Ms:sorted[Math.ceil(sorted.length*.95)-1],maxMs:Math.max(...sorted)}})
 const scrollMetrics=await page.evaluate(async()=>{
  const viewport=document.querySelector<HTMLElement>('.pdf-reader-viewport')!,reader=document.querySelector<HTMLElement>('.pdf-reader')!,before=Number(reader.dataset.readerCommits),frames:number[]=[];let prior=performance.now(),maxLivePages=0
  for(let index=0;index<90;index++){await new Promise<void>(resolve=>requestAnimationFrame(now=>{frames.push(now-prior);prior=now;viewport.scrollTop+=30;maxLivePages=Math.max(maxLivePages,document.querySelectorAll('.pdf-page canvas').length);resolve()}))}
  const ordered=frames.slice(1).sort((a,b)=>a-b)
  return{readerCommits:Number(reader.dataset.readerCommits)-before,p95Ms:ordered[Math.ceil(ordered.length*.95)-1],maxMs:Math.max(...ordered),frameSamples:ordered.length,scrolledPx:viewport.scrollTop,maxLivePages,target16_7MsMet:ordered[Math.ceil(ordered.length*.95)-1]!<=16.7}
 })
 expect(scrollMetrics.scrolledPx).toBeGreaterThan(2000);expect(scrollMetrics.maxLivePages).toBeLessThanOrEqual(7)
 await page.screenshot({path:info.outputPath('pdf-streaming-performance.png'),animations:'disabled'})
 await page.getByRole('button',{name:'还原 PDF 阅读',exact:true}).click()
 await page.getByRole('button',{name:'收起预览',exact:true}).click()
 await expect.poll(()=>page.workers().length).toBe(baselineWorkers)
 const workersAfterClose=page.workers().length
 const memoryAfterClose=await app.evaluate(({app})=>app.getAppMetrics().map(metric=>({type:metric.type,pid:metric.pid,memory:metric.memory})))
 const diagnostic=await page.context().newCDPSession(page)
 await diagnostic.send('HeapProfiler.collectGarbage');await diagnostic.detach()
 const memoryAfterDiagnosticCollection=await app.evaluate(({app})=>app.getAppMetrics().map(metric=>({type:metric.type,pid:metric.pid,memory:metric.memory})))
 const report=JSON.stringify({rangeBytesAtFirstPaint:Number(rangeBytesAtFirstPaint),fixtureBytes:fixture.length,fixtureSha256:createHash('sha256').update(fixture).digest('hex'),idleMetrics,...processReady,firstOpenMs,...metrics,scrollMetrics,jumpControlRoundtripMs:jumps,jumpEventToPaintMs:renderJumps,cachedJumpEventToPaintMs:renderJumps.slice(3),baselineWorkers,workersWithPdf,workersAfterClose,memoryBeforePdf,memoryWithPdf,memoryAfterClose,memoryAfterDiagnosticCollection,notes:['Input/click timings are event-to-double-rAF proxies, not hardware latency.','Jump timings include Playwright driver actions and polling, not just cached rendering.','Process uptime at ready is a fresh-process observation, not an OS cold-cache startup benchmark.','Large fixture size comes from an attachment, not a scanned image-heavy page workload.','The diagnostic collection sample explicitly forces renderer GC and is not normal automatic memory reclamation.','Frame and process-memory observations are retained without claiming native-app parity.']},null,2)
 writeFileSync(info.outputPath('pdf-performance.json'),report)
 await info.attach('pdf-performance',{body:report,contentType:'application/json'})
 expect(metrics.clickSamples).toBeGreaterThanOrEqual(10);expect(metrics.inputSamples).toBeGreaterThanOrEqual(10)
 expect(metrics.clickP95Ms).toBeLessThanOrEqual(50);expect(renderJumps.slice(3)).toHaveLength(3);expect(Math.max(...renderJumps.slice(3))).toBeLessThanOrEqual(100);expect(metrics.inputP95Ms).toBeLessThanOrEqual(150)
})

test('a project with 1000 PDFs can locate and open a selected paper without indexing all full texts',async({dawn},info)=>{
 const {page,workspace}=dawn,folder=join(workspace,'papers');mkdirSync(folder)
 const bytes=await pdfBytes()
 for(let index=0;index<1000;index++)writeFileSync(join(folder,`paper-${String(index).padStart(4,'0')}.pdf`),bytes)
 await 在项目里开会话(page);await 进坞(page,'文件')
 await page.getByRole('button',{name:'刷新当前文件夹和文件内容',exact:true}).click()
 await page.getByRole('button',{name:'搜文件名',exact:true}).click()
 const start=Date.now();await page.getByRole('textbox',{name:'搜文件名',exact:true}).fill('paper-0999')
 await page.getByText('paper-0999.pdf',{exact:true}).click()
 await expect(page.locator('.pdf-page canvas[data-rendered="true"]').first()).toBeVisible()
 const report=JSON.stringify({fileCount:1000,pagesPerPdf:30,searchToOpenMs:Date.now()-start,mode:'Existing project filename search; full-text indexing of all files was not performed.'},null,2)
 writeFileSync(info.outputPath('pdf-library-lookup.json'),report)
 await info.attach('pdf-library-lookup',{body:report,contentType:'application/json'})
 expect(await page.locator('.pdf-page canvas').count()).toBe(1)
})
