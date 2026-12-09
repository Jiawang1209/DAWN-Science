import {it,expect} from 'vitest'
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {importBibliography} from '../../src/files/literature-import.js'
it('terminates its owned parsing worker on cancellation and accepts another bounded job afterwards',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dawn-import-worker-'));try{const path=join(root,'records.json'),text=JSON.stringify([{title:'Roots',author:[{family:'Wang',given:'A'}]}]);await writeFile(path,text);const controller=new AbortController(),pending=importBibliography(path,false,controller.signal);controller.abort();await expect(pending).rejects.toThrow('结束');expect((await importBibliography(path,false,new AbortController().signal))[0]).toMatchObject({title:'Roots',authors:['Wang, A']});expect(await readFile(path,'utf8')).toBe(text)}finally{await rm(root,{recursive:true,force:true})}
})
