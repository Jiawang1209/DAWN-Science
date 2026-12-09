import {it,expect} from 'vitest'
import Database from 'better-sqlite3'
import {LiteratureLibraryStore} from '../../src/files/literature-library-store.js'
const metadata=(index:number)=>({title:'Paper '+index,authors:[],tags:[],notes:''})
it('rolls back an over-capacity import as a batch and keeps existing papers',()=>{
 const db=new Database(':memory:');try{const store=new LiteratureLibraryStore(db),lib=store.create('a','A');store.add(lib.id,metadata(0),[],'test');expect(()=>store.batch(()=>{for(let i=1;i<=1000;i++)store.add(lib.id,metadata(i),[],'test')})).toThrow('容量');expect(store.papers(lib.id)).toHaveLength(1)}finally{db.close()}
})
it('copies reading snapshots independently and preserves identity on move',()=>{
 const db=new Database(':memory:');try{const store=new LiteratureLibraryStore(db),a=store.create('a','A'),b=store.create('b','B'),c=store.create('c','C'),source={fingerprint:'a'.repeat(64),name:'a.pdf',originPath:'/a.pdf',pages:3,indexedPages:3},paper=store.add(a.id,metadata(1),[source],'test').paper;store.saveReading(paper.id,source.fingerprint,{page:2,zoom:1.25,annotations:[]});const copy=store.transfer([paper.id],b.id,'copy').papers[0]!;store.saveReading(copy.id,source.fingerprint,{page:3,zoom:1,annotations:[]});expect(store.reading(paper.id,source.fingerprint)?.page).toBe(2);const moved=store.transfer([paper.id],c.id,'move').papers[0]!;expect(moved.id).toBe(paper.id);expect(store.reading(moved.id,source.fingerprint)?.page).toBe(2)}finally{db.close()}
})
it('keeps distinct DOI identities even when titles and years coincide',()=>{
 const db=new Database(':memory:');try{const store=new LiteratureLibraryStore(db),lib=store.create('a','A'),first=store.add(lib.id,{...metadata(1),year:2024,doi:'10.1234/first'},[],'test'),second=store.add(lib.id,{...metadata(1),year:2024,doi:'10.1234/second'},[],'test');expect(second.merged).toBe(false);expect(second.paper.id).not.toBe(first.paper.id);expect(store.papers(lib.id)).toHaveLength(2)}finally{db.close()}
})
