import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync,readdirSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
import {PDFDocument,PDFName,PDFHexString,PDFDict,rgb} from 'pdf-lib'
import type {Page} from '@playwright/test'
import {test,expect,在项目里开会话,进坞,进设置} from './fixtures.js'
import {pdfOption} from './pdf-actions.js'
async function seed(workspace:string){
 mkdirSync(join(workspace,'papers'),{recursive:true})
 for(const [name,title] of [['reading.pdf','Primary plant study'],['other.pdf','Secondary plant study']]){
  const doc=await PDFDocument.create(),first=doc.addPage([480,640]);first.drawText(title!,{x:35,y:570,size:20});first.drawText('Auxin regulates root growth. Effect = -1.25; p < 0.05.',{x:35,y:500,size:12});first.drawText('See Figure 2 and [1].',{x:35,y:460,size:12})
  const second=doc.addPage([480,640]);second.drawText('Results',{x:35,y:570,size:20});second.drawRectangle({x:50,y:300,width:280,height:160,color:rgb(.2,.5,.7)});second.drawText('Figure 2. Response curves',{x:35,y:260,size:12})
  const third=doc.addPage([480,640]);third.drawText('References',{x:35,y:570,size:20});third.drawText('[1] Smith A. Auxin gradients. Journal 2024.',{x:35,y:510,size:11});third.drawText('doi:10.1234/abcd',{x:35,y:490,size:11});third.drawText('[2] Wang B. Field conditions. Journal 2023.',{x:35,y:450,size:11})
  const outline=doc.context.obj({Type:'Outlines',Count:2}),root=doc.context.register(outline),parent=doc.context.register(doc.context.obj({Title:PDFHexString.fromText('Embedded methods'),Parent:root,Dest:[second.ref,PDFName.of('Fit')],Count:1})),child=doc.context.register(doc.context.obj({Title:PDFHexString.fromText('Embedded references'),Parent:parent,Dest:[third.ref,PDFName.of('Fit')]}))
  outline.set(PDFName.of('First'),parent);outline.set(PDFName.of('Last'),parent);const item=doc.context.lookup(parent,PDFDict);item.set(PDFName.of('First'),child);item.set(PDFName.of('Last'),child);doc.catalog.set(PDFName.of('Outlines'),root)
  writeFileSync(join(workspace,'papers',name!),await doc.save())
 }
}
async function open(page:Page,name='reading.pdf',initial=true){await 进坞(page,'文件');if(initial){await page.getByRole('button',{name:'刷新当前文件夹和文件内容',exact:true}).click();await page.getByRole('button',{name:/^papers$/}).click()}await page.getByText(name,{exact:true}).click();await expect(page.locator('.pdf-page canvas').first()).toHaveAttribute('data-rendered','true');await page.getByRole('button',{name:'展开 PDF 阅读',exact:true}).click();await expect(page.locator('.pdf-page canvas').first()).toHaveAttribute('data-rendered','true')}
async function clickText(page:Page,needle:string){
 // A page change can leave the previous spans hidden until the next paint.
 const word=page.locator('.pdf-page .textLayer[data-ready="true"] span').filter({hasText:needle}).first()
 await expect(word).toBeVisible()
 const box=await word.evaluate((span,needle)=>{
  const node=span.firstChild!,at=node.textContent!.indexOf(needle),range=document.createRange()
  range.setStart(node,at);range.setEnd(node,at+needle.length)
  const box=range.getBoundingClientRect()
  return{x:box.x,y:box.y,width:box.width,height:box.height}
 },needle)
 await page.mouse.click(box.x+box.width*.5,box.y+box.height*.5)
}
async function collect(page:Page){await pdfOption(page,'项目阅读资料库');await page.getByRole('button',{name:'收藏或更新当前文献',exact:true}).click();await expect(page.locator('.pdf-library-entry')).toHaveCount(1);await page.getByRole('button',{name:'关闭阅读资料库',exact:true}).click()}
test('native bookmarks, virtual thumbnails, numbered navigation and sharp zoom preserve the reader',async({dawn},info)=>{
 const {page,workspace}=dawn;await seed(workspace);await 在项目里开会话(page);await open(page)
 await page.getByRole('button',{name:'文献章节',exact:true}).click();await expect(page.locator('.pdf-outline')).toContainText('PDF 自带书签');await page.getByRole('button',{name:'2 · Embedded methods',exact:true}).click();await expect(page.locator('.pdf-reader')).toHaveAttribute('data-page','2')
 await pdfOption(page,'回到先前位置');await expect(page.locator('.pdf-reader')).toHaveAttribute('data-page','1')
 await pdfOption(page,'页面缩略图');await expect(page.locator('.pdf-thumbnail')).toHaveCount(3);await page.getByRole('button',{name:'缩略图：第 3 页',exact:true}).click();await expect(page.locator('.pdf-reader')).toHaveAttribute('data-page','3')
 await page.getByRole('button',{name:'关闭阅读导航',exact:true}).click();await pdfOption(page,'回到先前位置');await expect(page.locator('.pdf-reader')).toHaveAttribute('data-page','1')
 await clickText(page,'[1]');await expect(page.locator('.pdf-outline')).toContainText('Smith A.');await page.locator('.pdf-outline').getByRole('button',{name:/^\[1\]/}).click();await expect(page.locator('.pdf-reader')).toHaveAttribute('data-page','3');await expect(page.locator('.pdf-reading-status')).toContainText('已定位原文')
 await page.getByRole('button',{name:'关闭阅读导航',exact:true}).click();await pdfOption(page,'回到先前位置');await clickText(page,'Figure 2');await page.locator('.pdf-outline').getByRole('button',{name:/^Figure 2/}).click();await expect(page.locator('.pdf-reader')).toHaveAttribute('data-page','2')
 await page.screenshot({path:info.outputPath('pdf-figure-reference-navigation.png'),animations:'disabled'});await page.getByRole('button',{name:'关闭阅读导航',exact:true}).click()
 for(let n=0;n<7;n++)await pdfOption(page,'放大 PDF')
 await expect(page.locator('.pdf-sharp-patch')).toHaveAttribute('data-sharp-ready','true')
 expect(await page.locator('.pdf-sharp-patch').evaluateAll(canvases=>canvases.every(canvas=>(canvas as HTMLCanvasElement).width*(canvas as HTMLCanvasElement).height<=2_000_000))).toBe(true)
 await page.screenshot({path:info.outputPath('pdf-sharp-zoom.png'),animations:'disabled'})
 await pdfOption(page,'图表导航');await page.locator('.pdf-outline').getByRole('button',{name:/^Figure 2/}).click();await page.getByRole('button',{name:'关闭阅读导航',exact:true}).click()
 const view=(await page.locator('.pdf-reader-viewport').boundingBox())!,match=(await page.locator('.pdf-evidence-match').first().boundingBox())!;expect(match.y).toBeGreaterThanOrEqual(view.y);expect(match.y+match.height).toBeLessThanOrEqual(view.y+view.height)
})
test('collected full texts keep editable metadata, cite in the main draft and reject stale sources',async({dawn},info)=>{
 const {page,workspace}=dawn;await seed(workspace);await 在项目里开会话(page);await open(page);await collect(page)
 await page.getByRole('button',{name:'收起预览',exact:true}).click();await open(page,'other.pdf',false);await pdfOption(page,'项目阅读资料库');await page.getByRole('button',{name:'收藏或更新当前文献',exact:true}).click();await expect(page.locator('.pdf-library-entry')).toHaveCount(2)
 const entry=page.locator('.pdf-library-entry').filter({hasText:'Secondary plant study'});await entry.getByLabel('阅读标签（逗号分隔）').fill('auxin, growth');await entry.getByLabel('文献阅读状态').selectOption('read');await entry.getByRole('button',{name:'更新文献资料',exact:true}).click();await expect(entry.getByLabel('文献阅读状态')).toHaveValue('read')
 const main=page.locator('main.main'),input=main.locator('textarea.composer-field');await input.fill('保留原有研究问题')
 await page.getByRole('textbox',{name:'检索已收藏文献全文',exact:true}).fill('root growth');await page.getByRole('button',{name:'检索阅读资料',exact:true}).click();await expect(page.locator('.pdf-library-hit')).toHaveCount(2)
 const count=dawn.requests.length;await page.locator('.pdf-library-hit').first().getByRole('button',{name:'引用到中间讨论',exact:true}).click();await expect(input).toBeFocused();await expect(input).toHaveValue('保留原有研究问题');await expect(main.getByLabel('待发引用')).toContainText('Auxin');expect(dawn.requests.length).toBe(count)
 await page.screenshot({path:info.outputPath('pdf-library-evidence.png'),animations:'disabled'})
 writeFileSync(join(workspace,'papers/reading.pdf'),'changed source');await page.getByRole('button',{name:'检索阅读资料',exact:true}).click();await expect(page.locator('.pdf-library-hit').filter({hasText:'来源文件已变化或不可用'})).toHaveCount(1)
 await page.locator('.pdf-library-entry').filter({hasText:'Primary plant study'}).getByRole('button',{name:'移出阅读资料库',exact:true}).click();await expect(page.locator('.pdf-library-entry')).toHaveCount(1);expect(readFileSync(join(workspace,'papers/reading.pdf'),'utf8')).toBe('changed source')
})
test.describe('translation with an isolated deterministic model',()=>{
 test.use({dawnOptions:{reply:'译文夹具：效应 = -1.25，p < 0.05。',firstChunkDelayMs:180}})
 test('translation stops, resumes cached passages, survives restart and exports editable text',async({dawn},info)=>{
  let page=dawn.page;const {workspace}=dawn;await seed(workspace);await 在项目里开会话(page);await open(page);await pdfOption(page,'全文对照翻译')
  const panel=()=>page.getByRole('complementary',{name:'逐段对照译文',exact:true}),calls=()=>dawn.requests.filter(value=>JSON.stringify(value).includes('Translate the provided scientific passage')).length
  expect(calls()).toBe(0);await panel().getByRole('button',{name:'开始全文翻译',exact:true}).click();await expect(panel().getByRole('status')).toContainText(/已保存 [1-9]\d* 段译文/)
  await panel().getByRole('button',{name:'结束全文翻译',exact:true}).click();await expect(panel().getByRole('button',{name:'继续全文翻译',exact:true})).toBeVisible();await expect(panel()).toContainText('译文夹具')
  await panel().getByRole('button',{name:'继续全文翻译',exact:true}).click();await expect(panel().getByRole('status')).toContainText('逐段翻译已完成');const completed=calls();expect(completed).toBeGreaterThan(2)
  await panel().getByRole('button',{name:'导出对照译文',exact:true}).click();await expect(page.locator('.pdf-reading-status')).toContainText('translation.md')
  const exports=join(workspace,'outputs/literature'),directory=readdirSync(exports).find(name=>name.startsWith('reading-'))!,text=readFileSync(join(exports,directory,'translation.md'),'utf8');expect(text).toContain('Auxin regulates');expect(text).toContain('译文夹具');copyFileSync(join(exports,directory,'translation.md'),info.outputPath('translation.md'))
  await page.screenshot({path:info.outputPath('pdf-bilingual-reading.png'),animations:'disabled'})
  page=await dawn.重开();await page.getByRole('button',{name:/^新会话/}).click();await open(page);await pdfOption(page,'全文对照翻译');await expect(panel()).toContainText('译文夹具');await panel().getByRole('button',{name:'继续全文翻译',exact:true}).click();await expect(panel().getByRole('status')).toContainText('逐段翻译已完成');expect(calls()).toBe(completed)
 })
 test('dark narrow bilingual reading discusses the original passage in the main conversation',async({dawn},info)=>{
  const {page,workspace}=dawn;await seed(workspace);await 在项目里开会话(page);await 进设置(page,'外观');await page.getByRole('radio',{name:'暗色',exact:true}).click();await page.getByRole('button',{name:'返回',exact:true}).click();await page.setViewportSize({width:980,height:780});await open(page);await pdfOption(page,'全文对照翻译')
  const panel=page.getByRole('complementary',{name:'逐段对照译文',exact:true});await panel.getByRole('button',{name:'开始全文翻译',exact:true}).click();await expect(panel.getByRole('status')).toContainText('逐段翻译已完成')
  const input=page.locator('main.main textarea.composer-field');await input.fill('保留中文草稿');const count=dawn.requests.length;await panel.getByRole('button',{name:'就此原段提问',exact:true}).first().click();await expect(input).toBeFocused();await expect(input).toHaveValue('保留中文草稿');await expect(page.locator('main.main').getByLabel('待发引用')).toContainText('Primary plant study');expect(dawn.requests.length).toBe(count)
  await page.screenshot({path:info.outputPath('pdf-bilingual-dark-980.png'),animations:'disabled'})
 })
})
test.describe('library evidence through the real agent tool chain',()=>{
 test.use({dawnOptions:{toolCall:{toolName:'literature_search_local',args:{query:'root growth'},when:'本地阅读证据验收',once:true}}})
 test('AI searches collected PDFs and opens its actual returned source',async({dawn},info)=>{
  const {page,workspace}=dawn;await seed(workspace);await 在项目里开会话(page);await open(page);await collect(page)
  const main=page.locator('main.main'),input=main.locator('textarea.composer-field');await input.fill('本地阅读证据验收：检索 root growth 并给出原文来源');await input.press('Enter')
  const citation=main.locator('.turn.agent a').filter({hasText:'PDF p.1'}).last();await expect(citation).toHaveAttribute('href',/^#dawn-pdf=/);await citation.click();await expect(page.locator('.pdf-reading-status')).toContainText('已定位原文')
  await page.screenshot({path:info.outputPath('pdf-local-tool-source.png'),animations:'disabled'})
 })
})
test('reading exports contain standard PDF annotations and preserve the original file',async({dawn},info)=>{
 const {page,workspace}=dawn;await seed(workspace);const source=join(workspace,'papers/reading.pdf'),before=createHash('sha256').update(readFileSync(source)).digest('hex');await 在项目里开会话(page);await open(page)
 const span=page.locator('.pdf-page .textLayer span').filter({hasText:'Auxin regulates'});await expect.poll(async()=>{const box=await span.boundingBox();if(!box)return false;await page.mouse.move(box.x+2,box.y+box.height*.5);await page.mouse.down();await page.mouse.move(box.x+box.width-2,box.y+box.height*.5,{steps:12});await page.mouse.up();return page.getByRole('button',{name:'高亮选段',exact:true}).isVisible()}).toBe(true);await page.getByRole('button',{name:'高亮选段',exact:true}).click();await expect(page.locator('.pdf-annotation-highlight')).toBeVisible()
 await page.getByRole('button',{name:'标注与笔记',exact:true}).click();await page.locator('.pdf-annotation-note textarea').fill('核对统计方法与重复数');await page.getByRole('button',{name:'保存阅读笔记：第 1 页',exact:true}).click()
 await pdfOption(page,'导出阅读标注');await expect(page.locator('.pdf-reading-status')).toContainText('annotated.pdf')
 const exports=join(workspace,'outputs/literature'),directory=join(exports,readdirSync(exports).find(name=>name.startsWith('reading-'))!),result=await PDFDocument.load(readFileSync(join(directory,'annotated.pdf')))
 expect(result.getPage(0).node.Annots()?.size()).toBe(1);expect(readFileSync(join(directory,'annotations.md'),'utf8')).toContain('核对统计方法与重复数');expect(createHash('sha256').update(readFileSync(source)).digest('hex')).toBe(before)
 for(const name of ['annotated.pdf','annotations.md','annotations.json'])copyFileSync(join(directory,name),info.outputPath(name))
})
