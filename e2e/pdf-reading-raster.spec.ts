import {randomBytes} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {deflateSync} from 'node:zlib'
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib'
import {test,expect,在项目里开会话,进坞} from './fixtures.js'

// Code-generated high-entropy raster pages exercise decoding and page rendering.
// This is a synthetic image workload, not an OCR or real scanned-paper quality test.
const crcTable=Uint32Array.from({length:256},(_,value)=>{for(let bit=0;bit<8;bit++)value=value&1?0xedb88320^(value>>>1):value>>>1;return value>>>0})
function pngChunk(type:string,data:Buffer){
 const payload=Buffer.concat([Buffer.from(type),data]),size=Buffer.alloc(4),crc=Buffer.alloc(4);size.writeUInt32BE(data.length)
 let checksum=0xffffffff;for(const byte of payload)checksum=crcTable[(checksum^byte)&255]!^(checksum>>>8)
 crc.writeUInt32BE((checksum^0xffffffff)>>>0);return Buffer.concat([size,payload,crc])
}
function rasterPng(){
 const width=1024,height=1024,header=Buffer.alloc(13),pixels=randomBytes((width*3+1)*height)
 header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=2
 for(let row=0;row<height;row++)pixels[row*(width*3+1)]=0
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',header),pngChunk('IDAT',deflateSync(pixels)),pngChunk('IEND',Buffer.alloc(0))])
}
test('an image-heavy PDF renders actual raster pages and releases its worker on close',async({dawn},info)=>{
 const {page,workspace}=dawn,document=await PDFDocument.create(),font=await document.embedFont(StandardFonts.Helvetica)
 for(let index=1;index<=12;index++){
  const image=await document.embedPng(rasterPng()),sheet=document.addPage([480,640])
  sheet.drawImage(image,{x:0,y:0,width:480,height:640})
  sheet.drawRectangle({x:20,y:430,width:440,height:190,color:rgb(1,1,1)})
  sheet.drawText(`Synthetic raster page ${index}`,{x:35,y:580,size:20,font})
  sheet.drawText('Rendering workload; no OCR claimed.',{x:35,y:530,size:14,font})
 }
 const bytes=await document.save();expect(bytes.length).toBeGreaterThan(35*1024*1024);expect(bytes.length).toBeLessThan(45*1024*1024)
 writeFileSync(join(workspace,'raster-heavy.pdf'),bytes)
 await 在项目里开会话(page);await 进坞(page,'文件');await page.getByRole('button',{name:'刷新当前文件夹和文件内容',exact:true}).click()
 const workers=page.workers().length,start=Date.now();await page.getByText('raster-heavy.pdf',{exact:true}).click()
 await expect(page.locator('.pdf-page canvas')).toHaveAttribute('data-rendered','true')
 const firstOpenMs=Date.now()-start
 await page.getByRole('spinbutton',{name:'PDF 页码',exact:true}).fill('12');await page.getByRole('spinbutton',{name:'PDF 页码',exact:true}).press('Enter')
 await expect(page.locator('.pdf-page[data-page="12"] canvas')).toHaveAttribute('data-rendered','true')
 const rasterPixels=await page.locator('.pdf-page canvas').evaluate(element=>{const canvas=element as HTMLCanvasElement,data=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data;let count=0;for(let index=0;index<data.length;index+=4)if(Math.max(data[index]!,data[index+1]!,data[index+2]!)-Math.min(data[index]!,data[index+1]!,data[index+2]!)>30)count++;return count})
 expect(rasterPixels).toBeGreaterThan(10_000)
 const title=page.locator('.pdf-page .textLayer span').filter({hasText:'Synthetic raster page 12'}),bounds=(await title.boundingBox())!
 // Keep both ends inside the text span after Chromium rounds pointer coordinates.
 await page.mouse.move(bounds.x+2,bounds.y+bounds.height/2);await page.mouse.down();await page.mouse.move(bounds.x+bounds.width-2,bounds.y+bounds.height/2,{steps:12});await page.mouse.up()
 await expect(page.locator('.pdf-selection-tools')).toBeVisible();await page.getByRole('button',{name:'向 AI 提问',exact:true}).click()
 await expect(page.locator('.selection-quote-cards')).toContainText('Synthetic raster page 12');await expect(page.locator('main.main .turn.user')).toHaveCount(0)
 await page.screenshot({path:info.outputPath('pdf-raster-heavy.png'),animations:'disabled'})
 await page.getByRole('button',{name:'收起预览',exact:true}).click();await expect.poll(()=>page.workers().length).toBe(workers)
 writeFileSync(info.outputPath('pdf-raster-heavy.json'),JSON.stringify({fixtureBytes:bytes.length,pages:12,rasterSize:[1024,1024],firstOpenMs,rasterPixels,workersAfterClose:page.workers().length,notes:'Synthetic high-entropy raster images with a text overlay, not an OCR or real scanned-paper quality evaluation.'},null,2))
})
