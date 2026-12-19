import {pdfOption} from './pdf-actions.js'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {PDFDocument,StandardFonts} from 'pdf-lib'
import {test,expect,在项目里开会话,进坞} from './fixtures.js'
import type {Page} from '@playwright/test'
const require=createRequire(import.meta.url),{createCanvas}=require('@napi-rs/canvas') as typeof import('@napi-rs/canvas')
async function seed(workspace:string,scan=false,pages=3){
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica)
 for(let n=1;n<=pages;n++){
  const page=pdf.addPage([600,800])
  if(scan){const canvas=createCanvas(1200,1600),ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1200,1600);ctx.fillStyle='black';ctx.font='44px Arial';ctx.fillText('SCANNED STUDY',70,140);ctx.fillText('Effect = -1.25; n = 30',70,260);const image=await pdf.embedPng(canvas.toBuffer('image/png'));page.drawImage(image,{x:0,y:0,width:600,height:800})}
  else{page.drawText(`Methods ${n}`,{x:35,y:730,size:22,font});for(let row=0;row<3;row++){page.drawText(`Left column ${row+1}`,{x:35,y:650-row*18,size:12,font});page.drawText(`Right column ${row+1}`,{x:330,y:650-row*18,size:12,font})}}
 }
 writeFileSync(join(workspace,'upgrade.pdf'),await pdf.save())
}
async function open(page:Page){await 在项目里开会话(page);await 进坞(page,'文件');await page.getByRole('button',{name:'刷新当前文件夹和文件内容',exact:true}).click();await page.getByText('upgrade.pdf',{exact:true}).click();await expect(page.locator('.pdf-page canvas')).toHaveAttribute('data-rendered','true');await page.getByRole('button',{name:'展开 PDF 阅读',exact:true}).click()}
test('inferred sections progressively navigate to the same PDF.js text',async({dawn},info)=>{
 const {page,workspace}=dawn;await seed(workspace);await open(page)
 await page.getByRole('button',{name:'文献章节',exact:true}).click()
 await expect(page.getByRole('complementary',{name:'文献章节'})).toContainText('已分析 3/3 页')
 await page.getByRole('button',{name:'3 · Methods 3',exact:true}).click()
 await expect(page.getByRole('spinbutton',{name:'PDF 页码',exact:true})).toHaveValue('3')
 await expect(page.locator('.pdf-reading-status')).toContainText('已定位原文')
 await page.screenshot({path:info.outputPath('pdf-sections.png'),animations:'disabled'})
})
test('a real mouse crop stages an image and region source, sends only after confirmation and jumps back',async({dawn},info)=>{
 const {page,workspace}=dawn;await seed(workspace);await open(page)
 const input=page.locator('main.main textarea.composer-field');await input.fill('已有问题')
 const count=dawn.requests.length
 await page.getByRole('button',{name:'截图提问',exact:true}).click()
 const overlay=page.getByLabel('框选 PDF 图表区域'),box=(await overlay.boundingBox())!
 await page.mouse.move(box.x+box.width*.05,box.y+box.height*.12);await page.mouse.down();await page.mouse.move(box.x+box.width*.8,box.y+box.height*.38,{steps:10});await page.mouse.up()
 await expect(input).toBeFocused();await expect(input).toHaveValue('已有问题')
 await input.fill('已有问题\n\n解释这张图表及其局限')
 await page.screenshot({path:info.outputPath('pdf-region-question.png'),animations:'disabled'})
 await expect(input).toHaveValue('已有问题\n\n解释这张图表及其局限')
 await expect(page.locator('main.main .composer-card img')).toHaveCount(1)
 expect(dawn.requests.length).toBe(count)
 await input.press('Enter');await expect(page.locator('main.main .turn.agent')).toContainText('解释这张图表')
 const request=JSON.stringify(dawn.requests.at(-1));expect(request).toContain('image_url');expect(request).toContain('image/png;base64,')
 await page.locator('main.main .turn.agent a').filter({hasText:'PDF p.1'}).last().click()
 await expect(page.locator('.pdf-reading-status')).toContainText('已定位图像区域');await expect(page.locator('.pdf-evidence-match')).toHaveCount(1)
})
test('real macOS OCR makes a scanned page selectable with explicitly labelled AI source',async({dawn},info)=>{
 test.skip(process.platform!=='darwin','Local engine is macOS Vision')
 const {page,workspace}=dawn;await seed(workspace,true);await open(page)
 await expect(page.locator('.pdf-text-layer')).toHaveText('')
 await pdfOption(page,'本机 OCR 当前页')
 await expect(page.locator('.pdf-ocr-layer')).toContainText('SCANNED STUDY')
 await expect(page.locator('.pdf-reading-status')).toContainText('OCR 识别文字')
 const span=page.locator('.pdf-ocr-layer span').filter({hasText:'SCANNED STUDY'}),box=(await span.boundingBox())!
 await page.mouse.move(box.x+2,box.y+box.height*.5);await page.mouse.down();await page.mouse.move(box.x+box.width-2,box.y+box.height*.5,{steps:10});await page.mouse.up()
 await page.getByRole('button',{name:'提炼要点',exact:true}).click()
 const main=page.locator('main.main');await expect(main.getByLabel('待发引用')).toContainText('OCR')
 await main.locator('textarea.composer-field').press('Enter');await expect(main.locator('.turn.agent')).toContainText('OCR recognition')
 await main.locator('.turn.agent a').filter({hasText:'PDF p.1'}).last().click();await expect(page.locator('.pdf-evidence-match').first()).toBeVisible()
 await page.screenshot({path:info.outputPath('pdf-real-system-ocr.png'),animations:'disabled'})
})
test('long document structure analysis cancels promptly and releases its extra worker',async({dawn})=>{
 const {page,workspace}=dawn;await seed(workspace,false,300);await open(page)
 const baseline=page.workers().length
 await page.getByRole('button',{name:'文献章节',exact:true}).click()
 await expect(page.getByRole('button',{name:'结束章节分析',exact:true})).toBeVisible()
 await page.getByRole('button',{name:'结束章节分析',exact:true}).click()
 await expect.poll(()=>page.workers().length).toBe(baseline)
 const status=page.getByRole('complementary',{name:'文献章节'}).getByRole('status'),snapshot=await status.textContent()
 await page.evaluate(async()=>{for(let n=0;n<20;n++)await new Promise(requestAnimationFrame)})
 await expect(status).toHaveText(snapshot!)
 await page.getByRole('button',{name:'文献章节',exact:true}).click()
 await page.getByRole('button',{name:'下一页',exact:true}).click();await expect(page.getByRole('spinbutton',{name:'PDF 页码',exact:true})).toHaveValue('2')
})
test('closing a scanned page cancels OCR work without applying a result to another preview',async({dawn})=>{
 const {page,workspace}=dawn;await seed(workspace,true);await open(page)
 await pdfOption(page,'本机 OCR 当前页')
 await page.getByRole('button',{name:'还原 PDF 阅读',exact:true}).click();await page.getByRole('button',{name:'收起预览',exact:true}).click()
 await expect.poll(()=>page.workers().length).toBe(0)
 await page.getByText('upgrade.pdf',{exact:true}).click();await expect(page.locator('.pdf-page canvas')).toHaveAttribute('data-rendered','true')
 await expect(page.locator('.pdf-ocr-layer')).toHaveCount(0)
 await pdfOption(page,'视觉服务识别此页')
 await expect(page.locator('.pdf-reading-status')).toContainText('视觉服务尚未配置')
})
