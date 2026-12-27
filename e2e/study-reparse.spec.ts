import {expect,test} from './fixtures.js'
import {PDFDocument, StandardFonts} from 'pdf-lib'
test.use({dawnOptions:{showHome:true}})

test('an older index is upgraded in a preview, preserving corrected pages and offering undo after reopening',async({dawn},info)=>{
 const pdf=await PDFDocument.create()
 pdf.setTitle('Longitudinal survey')
 const font=await pdf.embedFont(StandardFonts.Helvetica)
 for(const s of ['Chapter one, dry mass measured','Second page with corrected values']){
   const page=pdf.addPage([520,670])
   page.drawText(s,{x:34,y:540,font,size:14})
 }
 const opened=dawn.app.waitForEvent('window')
 await dawn.page.getByRole('button',{name:'文献模式',exact:true}).click()
 const study=await opened
 const button=(name:string)=>study.getByRole('button',{name,exact:true})
 await study.getByTestId('study-import').setInputFiles({name:'survey.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())})
 await expect(study.locator('.study-reader canvas[data-rendered=true]').first()).toBeVisible()
 await button('文献库').click()
 await expect(study.locator('.study-row-paper')).toHaveCount(1)
 // Model a library saved by the previous build, without any layout descriptors.
 await study.evaluate(async()=>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const r=indexedDB.open('dawn-study-library')
    r.onsuccess=()=>resolve(r.result)
    r.onerror=()=>reject(r.error)
  })
  try{
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction('papers','readwrite')
      tx.oncomplete=()=>resolve()
      tx.onabort=()=>reject(tx.error)
      const cursor=tx.objectStore('papers').openCursor()
      cursor.onsuccess=()=>{
        const row=cursor.result!
        row.update({...row.value,title:'Curated survey',pages:[{page:1,text:'Legacy text order',origin:'native'},{page:2,text:'Verified 1.125 g',origin:'edited'}]})
      }
    })
  }finally{db.close()}
 })
 await study.reload()
 await button('重新解析全文').click()
 const dlg=study.getByRole('dialog',{name:'预览重新解析'})
 await expect(dlg).toContainText('Legacy text order')
 await expect(dlg).toContainText('Chapter one, dry mass measured')
 await expect(dlg.getByRole('option')).toHaveCount(1)
 await dlg.getByText(/逐项核对题录/).click()
 const title=dlg.getByRole('checkbox',{name:'采用新题名'})
 await expect(title).not.toBeChecked()
 await title.check()
 await expect(dlg).toContainText('Curated survey')
 await study.screenshot({path:info.outputPath('reparse.png')})
 await button('采用新版解析').click()
 await expect(dlg).toHaveCount(0)
 await expect(study.locator('.study-row-paper')).toContainText('Longitudinal survey')
 const search=study.getByRole('searchbox')
 await search.fill('Chapter one')
 await expect(study.locator('.study-row-paper')).toHaveCount(1)
 await search.fill('Verified 1.125')
 await expect(study.locator('.study-row-paper')).toHaveCount(1)
 await study.reload()
 await button('恢复上次解析').click()
 await button('确认恢复').click()
 await expect(study.getByRole('dialog')).toHaveCount(0)
 await search.fill('Legacy text order')
 await expect(study.locator('.study-row-paper')).toHaveCount(1)
 await search.fill('Verified 1.125')
 await expect(study.locator('.study-row-paper')).toHaveCount(1)
 expect(dawn.requests).toHaveLength(0)
})
