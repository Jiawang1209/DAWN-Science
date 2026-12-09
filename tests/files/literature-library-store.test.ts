import {afterEach,expect,it} from 'vitest'
import Database from 'better-sqlite3'
import {LiteratureLibraryStore} from '../../src/files/literature-library-store.js'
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
