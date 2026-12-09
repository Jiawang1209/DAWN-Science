import {afterEach,expect,it} from 'vitest'
import {mkdtemp,writeFile,readFile,rm,symlink,stat,open,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {inspectPdfFile,copyPdfFile,assertPdfFile} from '../../src/files/pdf-file-source.js'
import {exportAnnotatedFile} from '../../src/files/pdf-file-export.js'
const roots:string[]=[]
afterEach(async()=>{await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true})))})
async function setup(){const root=await mkdtemp(join(tmpdir(),'dawn-stream-source-'));roots.push(root);const path=join(root,'a.pdf');await writeFile(path,'%PDF-original');return{root,path,source:await inspectPdfFile(path)}}
it('invalidates metadata reuse for a same-length edit and rejects the prior source',async()=>{
 const {path,source}=await setup();await writeFile(path,'%PDF-replaced');await expect(assertPdfFile(source)).rejects.toThrow('版本');await expect(inspectPdfFile(path,source.fingerprint)).rejects.toThrow('版本');expect((await inspectPdfFile(path)).fingerprint).not.toBe(source.fingerprint)
})
it('rejects symlink sources and preserves existing destinations',async()=>{
 const {root,path,source}=await setup(),link=join(root,'link.pdf'),target=join(root,'target.pdf');await symlink(path,link);await expect(inspectPdfFile(link)).rejects.toThrow();await writeFile(target,'keep');await expect(copyPdfFile(source,target)).rejects.toThrow();expect(await readFile(target,'utf8')).toBe('keep')
})
it('cancels a streaming copy, removes its partial destination and preserves the source',async()=>{
 const {root,path,source}=await setup(),target=join(root,'copy.pdf'),controller=new AbortController();controller.abort(Error('reader closed'));await expect(copyPdfFile(source,target,controller.signal)).rejects.toThrow('reader closed');await expect(stat(target)).rejects.toMatchObject({code:'ENOENT'});expect((await inspectPdfFile(path)).fingerprint).toBe(source.fingerprint)
})
it('rejects annotation exports above their independent budget and removes the new output directory',async()=>{
 const {root,path}=await setup(),handle=await open(path,'r+');try{await handle.truncate(513*1024*1024)}finally{await handle.close()}
 const source=await inspectPdfFile(path);await expect(exportAnnotatedFile(root,source,[{id:'a',kind:'highlight',page:1,rects:[[.1,.1,.2,.2]],quote:'test',note:'',createdAt:1}],[])).rejects.toThrow('512 MiB');expect(await readdir(join(root,'outputs/literature'))).toEqual([]);expect((await stat(path)).size).toBe(513*1024*1024)
})
