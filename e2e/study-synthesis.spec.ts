import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import Excel from 'exceljs'
import { expect, test } from './fixtures.js'

const statement='The estimated effect was -1.25, p < 0.05.'
const claim='研究 A 报告负效应。'
const reply=JSON.stringify({
  status:'include',reason:'有明确的样地结果',excerpt:statement,page:2,
  fields:{F1:{value:'-1.25',excerpt:statement,page:2}},
  outline:['效应方向和适用条件'],
  claims:[{text:claim,refs:['E1']}],
})

test.use({dawnOptions:{showHome:true,reply}})

test('extract across papers, check signs, carry decisions through reload and export the review and analysis data',async({dawn},info)=>{
  const {page,workspace,app,dir}=dawn
  const files:string[]=[]
  for(const title of ['Study A','Study B']){
    const doc=await PDFDocument.create()
    doc.setTitle(title)
    const font=await doc.embedFont(StandardFonts.Helvetica)
    doc.addPage([460,620]).drawText('Independent plots sampled in summer.',{font,size:14,x:24,y:540})
    const text=title==='Study A'?statement:statement.replace('-1.25','1.25').replace('<','>')
    doc.addPage([460,620]).drawText(text,{font,size:14,x:24,y:540})
    const path=join(workspace,title+'.pdf')
    writeFileSync(path,await doc.save())
    files.push(path)
  }
  const opened=app.waitForEvent('window')
  await page.getByRole('button',{name:'文献模式',exact:true}).click()
  const study=await opened
  const errors:string[]=[]
  study.on('pageerror',error=>errors.push(error.message))
  const action=(name:string)=>study.getByRole('button',{name,exact:true})
  const mode=(name:string)=>study.getByRole('navigation',{name:'文献导航',exact:true}).getByRole('button',{name,exact:true})
  const download=async(name:string,file:string)=>{
    const path=join(dir,file)
    await app.evaluate(({BrowserWindow},target)=>{
      const literature=BrowserWindow.getAllWindows().find(win=>win.webContents.getURL().includes('study.html'))
      if(!literature)throw Error('No literature window')
      literature.webContents.session.once('will-download',(_event,item)=>item.setSavePath(target))
    },path)
    await action(name).click()
    await expect.poll(()=>existsSync(path)&&readFileSync(path).length>0).toBe(true)
    return path
  }
  await study.getByTestId('study-import').setInputFiles(files)
  await expect(study.locator('.study-row-paper')).toHaveCount(2)
  await mode('对照提取').click()
  await study.getByLabel('研究问题',{exact:true}).fill('负效应是否一致？')
  await study.getByLabel('聚焦字段').selectOption({label:'主要结果'})
  await action('AI 提取').click()
  await action('开始提取').click()
  await action('同意并继续').click()
  // The fixture returns the same proposal for both PDFs. A paper with a
  // different sign and inequality must never acquire that quotation.
  await action('Study B · 主要结果 · 待核').click()
  await expect(study.getByLabel('原文短摘')).toHaveValue('')
  await expect(action('确认取值')).toBeDisabled()
  await action('Study A · 主要结果 · 待核').click()
  await expect(study.getByLabel('原文短摘')).toHaveValue(statement)
  await expect(study.getByLabel('来源页')).toHaveValue('2')
  await action('确认取值').click()
  await expect(action('Study A · 主要结果 · 已确认')).toBeVisible()
  await study.screenshot({path:info.outputPath('study-extract.png')})
  await action('看原页').click()
  await expect(study.locator('.pdf-evidence-match').first()).toBeInViewport()
  await expect(study.getByRole('spinbutton',{name:'PDF 页码'})).toHaveValue('2')
  await mode('对照提取').click()
  await expect(action('Study A · 主要结果 · 已确认')).toBeVisible()
  await action('导出').click()
  const csv=readFileSync(await download('分析数据 CSV','accepted.csv'),'utf8')
  expect(csv).toContain('Study A')
  expect(csv).toContain('"-1.25"')
  expect(csv).not.toContain('Study B')
  const workbook=new Excel.Workbook()
  await workbook.xlsx.readFile(await download('全部证据 Excel','evidence.xlsx'))
  expect(workbook.worksheets.map(s=>s.name)).toEqual(['文献清单','逐项证据','差异对照'])
  expect(workbook.worksheets[0]!.rowCount).toBe(3)
  await mode('综述').click()
  await action('AI 起草本节').click()
  await action('开始起草').click()
  await action('追加到草稿').click()
  const verdict=study.getByLabel('对本句的支持程度')
  await expect(verdict).toHaveValue('pending')
  await action('解除关联').click()
  await expect(verdict).toHaveCount(0)
  const link=study.getByLabel('关联已核证据')
  await expect(link.locator('option')).toHaveCount(2)
  await expect(link.locator('option').last()).toContainText('Study A')
  await link.selectOption({index:1})
  await expect(verdict).toHaveValue('pending')
  await verdict.selectOption('supports')
  await expect(study.getByText('已核对论断 1 / 1')).toBeVisible()
  await expect(study.getByText('本机保存',{exact:true})).toBeVisible()
  await study.reload()
  await mode('综述').click()
  await expect(verdict).toHaveValue('supports')
  await expect(study.getByLabel('研究问题',{exact:true})).toHaveValue('负效应是否一致？')
  await study.screenshot({path:info.outputPath('study-review.png')})
  const md=readFileSync(await download('导出 Markdown','review.md'),'utf8')
  expect(md).toContain(claim)
  expect(md).toContain('Study A')
  expect(md).toContain('支持')
  expect(md).not.toContain('Study B')
  await action('导出离线网页').click()
  const html=readFileSync(await download('下载 HTML','report.html'),'utf8')
  expect(html).toContain(claim)
  expect(html).toContain('Study A')
  expect(html).toContain('支持')
  expect(html).not.toContain('Study B')
  expect(html).not.toMatch(/<script|<img|<iframe|<link|data:application\/pdf/i)
  expect(await study.evaluate(content=>{
    const dom=new DOMParser().parseFromString(content,'text/html')
    const anchors=Array.from(dom.querySelectorAll('a'))
    return {
      snippet:dom.querySelector('blockquote')?.textContent,
      linked:anchors.every(a=>{const href=a.getAttribute('href');return href?.startsWith('#')&&dom.getElementById(href.slice(1))}),
    }
  },html)).toEqual({snippet:statement,linked:true})
  await study.getByLabel('论断正文 1').fill('所有论文均报告负效应。')
  await expect(verdict).toHaveValue('pending')
  await expect(page.locator('.app-home')).toBeVisible()
  expect(errors).toEqual([])
})

test('AI screening respects refusal, stages proposals only and preserves human decisions, reasons and original passages',async({dawn},info)=>{
  const {page,workspace,app}=dawn
  const files:string[]=[]
  for(const name of ['Screen A','Screen B']){
    const pdf=await PDFDocument.create()
    pdf.setTitle(name)
    const font=await pdf.embedFont(StandardFonts.Helvetica)
    pdf.addPage([420,560]).drawText('Field trial.',{x:20,y:500,font,size:14})
    pdf.addPage([420,560]).drawText(name==='Screen A'?statement:'No independent plots.',{x:20,y:500,font,size:14})
    const path=join(workspace,name+'.pdf')
    writeFileSync(path,await pdf.save())
    files.push(path)
  }
  const opened=app.waitForEvent('window')
  await page.getByRole('button',{name:'文献模式',exact:true}).click()
  const study=await opened
  const errors:string[]=[]
  study.on('pageerror',error=>errors.push(error.message))
  const action=(name:string)=>study.getByRole('button',{name,exact:true})
  await study.getByTestId('study-import').setInputFiles(files)
  await expect(study.locator('.study-row-paper')).toHaveCount(2)
  await action('选择全部').click()
  await action('专题筛选').click()
  const pane=study.getByRole('dialog',{name:'专题筛选'})
  const button=(name:string)=>pane.getByRole('button',{name,exact:true})
  const choose=(title:string)=>pane.locator('.study-screen-list').getByRole('button',{name:new RegExp(title)})
  await pane.getByLabel('纳入与排除标准').fill('纳入包含样地结果的研究。')
  await pane.getByLabel('初筛材料').selectOption('pages')
  await button('AI 初筛未核文献').click()
  const approval=study.getByRole('dialog',{name:'确认文献模型'})
  await approval.getByRole('button',{name:'取消',exact:true}).click()
  await expect(pane.getByRole('alert')).toContainText('未发送材料')
  await expect(pane.getByText('未核 2 / 2')).toBeVisible()
  await expect(button('确认建议')).toHaveCount(0)
  await button('AI 初筛未核文献').click()
  await approval.getByRole('button',{name:'同意并继续'}).click()
  await expect(pane.getByRole('status')).toContainText('2 条待核建议')
  await expect(pane.getByText('未核 2 / 2')).toBeVisible()
  await choose('Screen A').click()
  await expect(pane.getByText('AI 建议 · 纳入')).toBeVisible()
  await expect(pane.locator('blockquote')).toContainText(statement)
  await button('确认建议').click()
  await expect(pane.getByText('人工决定 · 纳入')).toBeVisible()
  await choose('Screen B').click()
  await expect(pane.getByText('AI 建议 · 待定')).toBeVisible()
  await expect(pane.locator('blockquote')).toHaveCount(0)
  await expect(button('排除')).toBeDisabled()
  await pane.getByLabel('人工筛选理由').fill('没有独立样地')
  await button('排除').click()
  await expect(pane.getByText('人工决定 · 排除')).toBeVisible()
  await button('撤销决定').click()
  await expect(pane.getByText('人工决定 · 未核')).toBeVisible()
  await pane.getByText('决定与撤销记录').click()
  await button('恢复此决定').click()
  await button('关闭').click()
  await action('专题筛选').click()
  await choose('Screen B').click()
  await expect(pane.getByText('人工决定 · 排除')).toBeVisible()
  await expect(pane.getByText('没有独立样地',{exact:true})).toBeVisible()
  await choose('Screen A').click()
  await expect(pane.locator('blockquote')).toContainText(statement)
  await study.screenshot({path:info.outputPath('study-screen.png'),scale:'css'})
  await button('回原文核对').click()
  await expect(study.locator('.pdf-evidence-match').first()).toBeInViewport()
  await expect(study.getByRole('spinbutton',{name:'PDF 页码'})).toHaveValue('2')
  const navigation = study.getByRole('navigation', { name: '文献导航', exact: true })
  await navigation.getByRole('button',{name:'文献库',exact:true}).click()
  await action('清除选择').click()
  await navigation.getByRole('button',{name:'对照提取',exact:true}).click()
  await expect(study.locator('.study-scope')).toContainText('未排除 · 1 篇')
  await expect(study.getByRole('table')).toContainText('Screen A')
  await expect(study.getByRole('table')).not.toContainText('Screen B')
  await expect(page.locator('.app-home')).toBeVisible()
  expect(errors).toEqual([])
})
