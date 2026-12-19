import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {PDFDocument,StandardFonts} from 'pdf-lib'
import {test,expect,在项目里开会话,进坞,进设置} from './fixtures.js'
import {pdfOption} from './pdf-actions.js'
import type {Page} from '@playwright/test'
const evidence='Observed effect = -1.25; p < 0.05.'
async function seed(workspace:string){const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica);for(let n=1;n<=2;n++){const page=doc.addPage([480,640]);page.drawText(`Study page ${n}`,{x:35,y:570,font,size:20});page.drawText(evidence,{x:35,y:510,font,size:14})}mkdirSync(join(workspace,'papers'));writeFileSync(join(workspace,'papers/ask.pdf'),await doc.save())}
async function openPdf(page:Page){await 进坞(page,'文件');await page.getByRole('button',{name:'刷新当前文件夹和文件内容',exact:true}).click();await page.getByRole('button',{name:/^papers$/}).click();await page.getByText('ask.pdf',{exact:true}).click();await expect(page.locator('.pdf-page canvas')).toHaveAttribute('data-rendered','true');await page.getByRole('button',{name:'展开 PDF 阅读',exact:true}).click();await expect(page.locator('.pdf-page canvas')).toHaveAttribute('data-rendered','true')}
async function selectEvidence(page:Page){const span=page.locator('.pdf-page[data-page="1"] .textLayer span').filter({hasText:evidence});await expect.poll(async()=>{const box=await span.boundingBox();if(!box)return false;await page.mouse.move(box.x+2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width-2,box.y+box.height/2,{steps:14});await page.mouse.up();return page.getByRole('button',{name:'向 AI 提问',exact:true}).isVisible()}).toBe(true)}
for(const narrow of [false,true])test(`PDF selection asks in the main composer and keeps the reading area stable ${narrow?'dark 980':'light wide'}`,async({dawn},info)=>{
 const {page,workspace}=dawn;await seed(workspace);await 在项目里开会话(page)
 if(narrow){await 进设置(page,'外观');await page.getByRole('radio',{name:'暗色',exact:true}).click();await page.getByRole('button',{name:'返回',exact:true}).click();await page.setViewportSize({width:980,height:780})}
 await openPdf(page)
 const main=page.locator('main.main'),input=main.locator('textarea.composer-field');await input.fill('原有主区问题')
 const requests=dawn.requests.length,before=(await page.locator('.pdf-reader-viewport').boundingBox())!
 await selectEvidence(page)
 const paints=await page.locator('.pdf-page canvas').getAttribute('data-render-count')
 await expect(page.locator('.pdf-reader-viewport')).toHaveJSProperty('clientHeight',Math.round(before.height))
 await page.getByRole('button',{name:'向 AI 提问',exact:true}).click()
 await expect(input).toBeFocused();await expect(input).toHaveValue('原有主区问题');await expect(main.getByLabel('待发引用')).toContainText('p < 0.05')
 await expect(page.locator('.pdf-reader textarea')).toHaveCount(0);await expect(page.locator('.pdf-selection-question')).toHaveCount(0);await expect(page.locator('.side-chat')).toHaveCount(0)
 await expect(page.locator('.pdf-reading-expanded')).toBeVisible();expect((await page.locator('.pdf-reader-viewport').boundingBox())!.height).toBeCloseTo(before.height,0)
 expect(await page.locator('.pdf-page canvas').getAttribute('data-render-count')).toBe(paints)
 await expect(main.locator('.pdf-draft-questions')).toHaveCount(0)
 await expect(main.getByRole('button',{name:'译为中文',exact:true})).toHaveCount(0)
 await selectEvidence(page)
 const actions=page.getByRole('toolbar',{name:'PDF 选段操作'}),reader=(await page.locator('.pdf-reader').boundingBox())!
 expect((await actions.boundingBox())!.height).toBeLessThanOrEqual(44)
 for(const name of ['向 AI 提问','译为中文','提炼要点','高亮选段','划线选段']){
  const button=actions.getByRole('button',{name,exact:true});await expect(button).toBeVisible();const box=(await button.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(reader.x);expect(box.x+box.width).toBeLessThanOrEqual(reader.x+reader.width)
 }
 await page.screenshot({path:info.outputPath(narrow?'pdf-selection-actions-dark-980.png':'pdf-selection-actions-light.png'),animations:'disabled'})
 await actions.getByRole('button',{name:'译为中文',exact:true}).click();await expect(input).toBeFocused();await expect(input).toHaveValue(/原有主区问题\n\n请将所选原文翻译成中文/)
 await expect(main.getByLabel('待发引用').locator('.selection-quote-card')).toHaveCount(1)
 await selectEvidence(page);await actions.getByRole('button',{name:'提炼要点',exact:true}).click();await expect(input).toBeFocused();await expect(input).toHaveValue(/保留数值、单位和术语。\n\n请提炼所选原文的要点/)
 expect(await page.locator('.pdf-page canvas').getAttribute('data-render-count')).toBe(paints)
 await input.fill('原有主区问题\n\n这个效应量和显著性分别表示什么？')
 expect(dawn.requests.length).toBe(requests);await expect(main.locator('.turn.user')).toHaveCount(0)
 const toolbar=(await page.locator('.pdf-reader-toolbar').boundingBox())!;expect(toolbar.height).toBeLessThanOrEqual(44)
 await page.screenshot({path:info.outputPath(narrow?'pdf-main-composer-dark-980.png':'pdf-main-composer-light.png'),animations:'disabled'})
 await input.press('Enter');await expect(main.locator('.turn.agent')).toContainText('这个效应量和显著性')
 await main.locator('.turn.agent a').filter({hasText:'PDF p.1'}).last().click();await expect(page.locator('.pdf-reading-status')).toContainText('已定位原文')
})
test('cross-page selections clear old text and reading options preserve keyboard navigation',async({dawn})=>{
 const {page,workspace}=dawn;await seed(workspace);await 在项目里开会话(page);await openPdf(page)
 await page.getByRole('button',{name:'PDF 阅读选项',exact:true}).click();await expect(page.getByRole('menu',{name:'PDF 阅读选项'})).toBeVisible();await page.keyboard.press('Escape')
 await expect(page.getByRole('menu',{name:'PDF 阅读选项'})).toHaveCount(0);await expect(page.getByRole('button',{name:'PDF 阅读选项',exact:true})).toBeFocused();await expect(page.locator('.pdf-reading-expanded')).toBeVisible()
 await pdfOption(page,'连续阅读');await selectEvidence(page)
 await expect(page.locator('.pdf-page[data-page="2"] .textLayer')).toContainText('Study page 2')
 await page.evaluate(()=>{const first=document.querySelector('.pdf-page[data-page="1"] .textLayer span')!,last=document.querySelector('.pdf-page[data-page="2"] .textLayer span')!,range=document.createRange();range.setStart(first.firstChild!,0);range.setEnd(last.firstChild!,5);const selection=window.getSelection()!;selection.removeAllRanges();selection.addRange(range);last.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))})
 await expect(page.locator('.pdf-selection-tools')).toHaveCount(0);await expect(page.locator('.pdf-reading-status')).toContainText('跨页选段请分开提问')
})
