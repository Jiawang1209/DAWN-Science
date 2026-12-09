import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {PDFDocument,StandardFonts} from 'pdf-lib'
import {parsePdfReference} from '../src/ui/pdf-reading-model.js'
import {test,expect,在项目里开会话} from './fixtures.js'

test.use({dawnOptions:{pdfReadingSources:true}})
async function paper(path:string,version='A'){
 const document=await PDFDocument.create(),font=await document.embedFont(StandardFonts.Helvetica)
 document.addPage([480,640]).drawText(`Synthetic introduction ${version}`,{x:35,y:540,font,size:18})
 const result=document.addPage([480,640])
 result.drawText(`Synthetic methods ${version}`,{x:35,y:580,font,size:18})
 result.drawText(`Observed effect ${version}: -1.25; p < 0.05 (n=3`,{x:35,y:510,font,size:14})
 writeFileSync(path,await document.save({useObjectStreams:false}))
}
test('an answer cites the actual PDF tool result and opens the source in the shared dock reader',async({dawn},info)=>{
 const {workspace}=dawn;let page=dawn.page;mkdirSync(join(workspace,'papers'))
 const file=join(workspace,'papers/tool-source (draft.pdf');await paper(file)
 const fingerprint=createHash('sha256').update(readFileSync(file)).digest('hex')
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message))
 await 在项目里开会话(page)
 await page.locator('main.main textarea.composer-field').fill('PDF工具来源验收：读取实际第 2 页并保留来源')
 await page.locator('main.main textarea.composer-field').press('Enter')
 let citation=page.locator('main.main .turn.agent a').filter({hasText:'PDF p.2'}).last()
 await expect(citation).toBeVisible()
 const href=(await citation.getAttribute('href'))!,source=parsePdfReference(href)!
 expect(source.page).toBe(2);expect(source.fingerprint).toBe(fingerprint);expect(source.quote).toContain('p < 0.05 (n=3')
 await citation.click()
 await expect(page.locator('.pdf-reader')).toHaveAttribute('data-page','2')
 await expect(page.locator('.pdf-reading-status')).toContainText('已定位原文')
 await expect(page.locator('.pdf-evidence-match').first()).toBeVisible()
 expect(createHash('sha256').update(readFileSync(file)).digest('hex')).toBe(fingerprint)
 await page.getByRole('button',{name:'展开 PDF 阅读',exact:true}).click()
 await expect(page.locator('main.main textarea.composer-field')).toBeEditable()
 await expect(page.locator('.pdf-page canvas')).toHaveAttribute('data-rendered','true')
 await citation.scrollIntoViewIfNeeded()
 await page.screenshot({path:info.outputPath('pdf-tool-source.png'),animations:'disabled'})
 await page.getByRole('button',{name:'还原 PDF 阅读',exact:true}).click()
 await page.getByText('README.md',{exact:true}).click()
 await expect(page.locator('.preview')).toContainText('e2e 工作区')
 await citation.click();await expect(page.locator('.pdf-reading-status')).toContainText('已定位原文')
 await page.getByRole('button',{name:'收起预览',exact:true}).click()
 page=await dawn.重开();page.on('pageerror',error=>errors.push(error.message))
 await page.getByRole('button',{name:/^PDF工具来源验收：读取实际/}).click()
 citation=page.locator('main.main .turn.agent a').filter({hasText:'PDF p.2'}).last()
 await expect(citation).toHaveAttribute('href',href)
 await citation.click();await expect(page.locator('.pdf-reading-status')).toContainText('已定位原文')
 await page.screenshot({path:info.outputPath('pdf-tool-source-restored.png'),animations:'disabled'})
 await page.getByRole('button',{name:'收起预览',exact:true}).click()
 await paper(file,'B');await citation.click()
 await expect(page.locator('.pdf-reading-status')).toContainText('PDF 文件版本已变化')
 await expect(page.locator('.pdf-evidence-match')).toHaveCount(0)
 expect(errors).toEqual([])
 writeFileSync(info.outputPath('pdf-tool-source.json'),JSON.stringify({source,actualReplyHref:href,fixture:'localhost deterministic model; real pdf_read, file bytes, IPC and PDF.js rendering'},null,2))
})
