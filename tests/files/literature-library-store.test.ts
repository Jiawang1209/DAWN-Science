import {afterEach,expect,it} from 'vitest'
import Database from 'better-sqlite3'
import {LiteratureLibraryStore} from '../../src/files/literature-library-store.js'
import type {PdfAnnotation,PdfReadingContent} from '../../src/protocol/pdf-reading.js'
const dbs:Database.Database[]=[];afterEach(()=>dbs.splice(0).forEach(db=>db.close()))
function store(){const db=new Database(':memory:');dbs.push(db);return new LiteratureLibraryStore(db)}
const metadata={title:'Root development',authors:['Smith J'],year:2024,doi:'10.1234/a',tags:['root'],notes:'original'}
it('deduplicates within a library and preserves existing notes, copies independently and moves atomically',()=>{
 const s=store(),a=s.create('local:/a','A'),b=s.create('local:/b','B'),first=s.add(a.id,metadata,[],'test')
 const repeated=s.add(a.id,{...metadata,title:'alternate',tags:['auxin'],notes:'new note'},[],'test2');expect(repeated.merged).toBe(true);expect(repeated.paper.title).toBe('Root development');expect(repeated.paper.notes).toContain('original')
 const copy=s.transfer([first.paper.id],b.id,'copy').papers[0]!;expect(copy.id).not.toBe(first.paper.id);s.edit(copy.id,{...metadata,notes:'independent'});expect(s.papers(a.id)[0]!.notes).not.toBe('independent')
 expect(()=>s.transfer([first.paper.id],'missing','move')).toThrow();expect(s.papers(a.id)).toHaveLength(1)
})
it('indexes full-text once by content and searches selected libraries with source provenance',()=>{
 const s=store(),a=s.create('local:/a','A'),b=s.create('local:/b','B'),source={fingerprint:'a'.repeat(64),name:'a.pdf',originPath:'/original/a.pdf',pages:1,indexedPages:1}
 s.index(source.fingerprint,[{page:1,text:'Auxin regulates root growth.'}]);s.add(a.id,metadata,[source],'pdf');s.add(b.id,{...metadata,title:'Other'},[source],'pdf')
 expect(s.search([a.id],'auxin')).toHaveLength(1);expect(s.search([a.id,b.id],'auxin')).toHaveLength(2)
 expect(s.search([a.id],'auxin')[0]).toMatchObject({library:'A',page:1,fingerprint:source.fingerprint})
})

const source=(n:number)=>({fingerprint:n.toString(16).padStart(64,'0'),name:`${n}.pdf`,originPath:`/original/${n}.pdf`,pages:10,indexedPages:1})
const annotation=(id:string,note=id):PdfAnnotation=>({id,page:1,kind:'highlight',quote:'Root growth',rects:[[.1,.1,.2,.2]],note,createdAt:1})
const reading=(annotations:PdfAnnotation[],page=1,zoom=1):PdfReadingContent=>({page,zoom,annotations})

it.each(['copy','move'] as const)('%s merges annotations into an existing empty reading record',mode=>{
 const s=store(),a=s.create('local:/a','A'),b=s.create('local:/b','B'),pdf=source(1)
 const from=s.add(a.id,metadata,[pdf],'pdf').paper,to=s.add(b.id,metadata,[pdf],'pdf').paper
 s.saveReading(from.id,pdf.fingerprint,reading([annotation('source-note')]))
 s.saveReading(to.id,pdf.fingerprint,reading([],3,2))
 expect(s.transfer([from.id],b.id,mode).merged).toBe(1)
 expect(s.reading(to.id,pdf.fingerprint)).toEqual(reading([annotation('source-note')],3,2))
 if(mode==='move')expect(()=>s.paper(from.id)).toThrow()
 else expect(s.reading(from.id,pdf.fingerprint)?.annotations).toHaveLength(1)
})

it('deduplicates identical annotations and preserves both independently edited versions of a shared ID',()=>{
 const s=store(),a=s.create('local:/a','A'),b=s.create('local:/b','B'),pdf=source(1)
 const from=s.add(a.id,metadata,[pdf],'pdf').paper,to=s.add(b.id,metadata,[pdf],'pdf').paper
 s.saveReading(from.id,pdf.fingerprint,reading([annotation('shared'),annotation('edited','source edit')]))
 s.saveReading(to.id,pdf.fingerprint,reading([annotation('shared'),annotation('edited','destination edit')],4,1.5))
 s.transfer([from.id],b.id,'copy');s.transfer([from.id],b.id,'copy');s.transfer([from.id],b.id,'move')
 const merged=s.reading(to.id,pdf.fingerprint)!
 expect(merged.page).toBe(4);expect(merged.zoom).toBe(1.5)
 expect(merged.annotations.map(mark=>mark.note).sort()).toEqual(['destination edit','shared','source edit'])
 expect(new Set(merged.annotations.map(mark=>mark.id)).size).toBe(3)
})

it('rolls back a multi-paper move if merged annotations exceed the reading limit',()=>{
 const s=store(),a=s.create('local:/a','A'),b=s.create('local:/b','B'),pdf=source(1)
 const first=s.add(a.id,{...metadata,doi:'10.1234/other',title:'Other paper'},[source(2)],'pdf').paper
 const from=s.add(a.id,metadata,[pdf],'pdf').paper,to=s.add(b.id,metadata,[pdf],'pdf').paper
 const existing=reading(Array.from({length:500},(_,i)=>annotation(`target-${i}`)))
 s.saveReading(from.id,pdf.fingerprint,reading([annotation('source-note')]))
 s.saveReading(to.id,pdf.fingerprint,existing)
 expect(()=>s.transfer([first.id,from.id],b.id,'move')).toThrow()
 expect(s.paper(first.id)).toEqual(first);expect(s.paper(from.id)).toEqual(from);expect(s.paper(to.id)).toEqual(to)
 expect(s.reading(to.id,pdf.fingerprint)).toEqual(existing)
 expect(s.reading(from.id,pdf.fingerprint)?.annotations).toHaveLength(1)
 expect(s.papers(b.id)).toHaveLength(1)
})

it.each(['copy','move'] as const)('%s rejects a merge that would silently drop the 21st PDF source',mode=>{
 const s=store(),a=s.create('local:/a','A'),b=s.create('local:/b','B')
 const to=s.add(b.id,metadata,Array.from({length:20},(_,i)=>source(i)),'pdf').paper
 const from=s.add(a.id,{...metadata,notes:'source notes'},[source(20)],'pdf').paper
 expect(()=>s.transfer([from.id],b.id,mode)).toThrow(/20/)
 expect(s.paper(from.id)).toEqual(from);expect(s.paper(to.id)).toEqual(to)
})
