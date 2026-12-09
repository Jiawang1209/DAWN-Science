/** App-owned, scoped persistent reading material. Removing an index never removes a PDF. */
import Database from 'better-sqlite3'
import {LiteratureLibraryStore} from './literature-library-store.js'
import {mkdirSync} from 'node:fs'
import {dirname} from 'node:path'
import {createHash} from 'node:crypto'
import {PdfLibraryEntrySchema,PdfTranslationSchema,type PdfLibraryEntry,type PdfLibraryHit,type PdfTranslation} from '../protocol/pdf-research.js'
import type {PdfDocumentRef} from '../protocol/pdf-reading.js'
export const pdfIdentity=(document:PdfDocumentRef)=>createHash('sha256').update(JSON.stringify([document.scope,document.path,document.fingerprint])).digest('hex')
export class PdfResearchStore{
 private advanced:LiteratureLibraryStore|undefined
 get library(){return this.advanced??=new LiteratureLibraryStore(this.db,this.readOnly)}
 private db:Database.Database
 constructor(path:string,private readOnly=false){
  if(!readOnly)mkdirSync(dirname(path),{recursive:true,mode:0o700})
  this.db=new Database(path,{readonly:readOnly,fileMustExist:readOnly});this.db.pragma('busy_timeout = 3000')
  if(!readOnly){this.db.pragma('journal_mode = WAL');this.db.exec(`
   CREATE TABLE IF NOT EXISTS reading_documents(id TEXT PRIMARY KEY,scope TEXT NOT NULL,data TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS reading_documents_scope ON reading_documents(scope);
   CREATE VIRTUAL TABLE IF NOT EXISTS reading_pages USING fts5(scope UNINDEXED,doc UNINDEXED,page UNINDEXED,text,tokenize='trigram');
   CREATE TABLE IF NOT EXISTS reading_translations(key TEXT PRIMARY KEY,document TEXT NOT NULL,model TEXT NOT NULL,language TEXT NOT NULL,data TEXT NOT NULL,updated INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS reading_translations_document ON reading_translations(document,model,language);
  `)}
 }
 hasLibraries(){return!!this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='literature_libraries'").get()}
 close(){this.db.close()}
 list(scope:string):PdfLibraryEntry[]{return (this.db.prepare('SELECT data FROM reading_documents WHERE scope=? ORDER BY rowid DESC LIMIT 1000').all(scope) as {data:string}[]).map(row=>PdfLibraryEntrySchema.parse(JSON.parse(row.data)))}
 collect(document:PdfDocumentRef,input:{title:string;doi?:string|undefined;totalPages:number;pages:{page:number;text:string}[]}):PdfLibraryEntry{
  const id=pdfIdentity(document),old=this.db.prepare('SELECT data FROM reading_documents WHERE id=?').get(id) as {data:string}|undefined,previous=old?PdfLibraryEntrySchema.parse(JSON.parse(old.data)):undefined
  const pages=input.pages.map(page=>({...page,text:page.text.normalize('NFKC')})),bytes=pages.reduce((n,p)=>n+Buffer.byteLength(p.text),0)
  if(bytes>8_000_000)throw Error('PDF index text exceeds 8 MB')
  const size=this.db.prepare('SELECT coalesce(sum(length(CAST(text AS BLOB))),0) AS bytes FROM reading_pages WHERE doc<>?').get(id) as {bytes:number}
  if(size.bytes+bytes>128_000_000||(!old&&this.list(document.scope).length>=1000))throw Error('Reading library index capacity reached; remove an entry before collecting more')
  const record=PdfLibraryEntrySchema.parse({id,document,title:previous?.title??input.title,...(input.doi?{doi:input.doi}:{}),tags:previous?.tags??[],status:previous?.status??'reading',totalPages:input.totalPages,indexedPages:input.pages.length,addedAt:previous?.addedAt??Date.now(),updatedAt:Date.now()})
  this.db.transaction(()=>{this.db.prepare('INSERT OR REPLACE INTO reading_documents VALUES(?,?,?)').run(id,document.scope,JSON.stringify(record));this.db.prepare('DELETE FROM reading_pages WHERE doc=?').run(id)
   const insert=this.db.prepare('INSERT INTO reading_pages(scope,doc,page,text) VALUES(?,?,?,?)');for(const page of pages)insert.run(document.scope,id,page.page,page.text)
  })();return record
 }
 update(scope:string,id:string,patch:Partial<Pick<PdfLibraryEntry,'title'|'tags'|'status'>>){
  const old=this.list(scope).find(entry=>entry.id===id);if(!old)throw Error('Reading library entry does not belong to this workspace')
  const next=PdfLibraryEntrySchema.parse({...old,...patch,updatedAt:Date.now()});this.db.prepare('UPDATE reading_documents SET data=? WHERE id=? AND scope=?').run(JSON.stringify(next),id,scope);return next
 }
 remove(scope:string,id:string){this.db.transaction(()=>{this.db.prepare('DELETE FROM reading_pages WHERE doc=? AND scope=?').run(id,scope);this.db.prepare('DELETE FROM reading_documents WHERE id=? AND scope=?').run(id,scope)})()}
 search(scope:string,query:string,limit=20):PdfLibraryHit[]{
  const needle=query.trim().normalize('NFKC');if(!needle||needle.length>300||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid reading library search')
  const pattern='%'+needle.replace(/[\\%_]/g,'\\$&')+'%'
  const sql=needle.length>=3?`SELECT p.doc,p.page,p.text,d.data FROM reading_pages p JOIN reading_documents d ON d.id=p.doc WHERE reading_pages MATCH ? AND p.scope=? ORDER BY bm25(reading_pages) LIMIT ?`:`SELECT p.doc,p.page,p.text,d.data FROM reading_pages p JOIN reading_documents d ON d.id=p.doc WHERE p.text LIKE ? ESCAPE '\\' AND p.scope=? LIMIT ?`
  const rows=this.db.prepare(sql).all(needle.length>=3?'"'+needle.replace(/"/g,'""')+'"':pattern,scope,limit) as {doc:string;page:number;text:string;data:string}[]
  return rows.map(row=>{const entry=PdfLibraryEntrySchema.parse(JSON.parse(row.data)),at=Math.max(0,row.text.toLocaleLowerCase().indexOf(needle.toLocaleLowerCase())),start=Math.max(0,at-80);return{id:entry.id,document:entry.document,title:entry.title,page:Number(row.page),text:row.text.slice(start,start+400)}})
 }
 translation(key:string):PdfTranslation|undefined{const row=this.db.prepare('SELECT data FROM reading_translations WHERE key=?').get(key) as {data:string}|undefined;return row?{...PdfTranslationSchema.parse(JSON.parse(row.data)),cached:true}:undefined}
 translations(document:PdfDocumentRef,model?:string,language='zh-CN'):PdfTranslation[]{
  const rows=(model?this.db.prepare('SELECT data FROM reading_translations WHERE document=? AND model=? AND language=? ORDER BY rowid LIMIT 10000').all(pdfIdentity(document),model,language):this.db.prepare('SELECT data FROM reading_translations WHERE document=? AND language=? ORDER BY rowid LIMIT 10000').all(pdfIdentity(document),language)) as {data:string}[]
  return rows.map(row=>({...PdfTranslationSchema.parse(JSON.parse(row.data)),cached:true}))
 }
 saveTranslation(document:PdfDocumentRef,model:string,record:PdfTranslation){
  const value=PdfTranslationSchema.parse(record),data=JSON.stringify(value)
  this.db.transaction(()=>{this.db.prepare('INSERT OR REPLACE INTO reading_translations VALUES(?,?,?,?,?,?)').run(value.key,pdfIdentity(document),model,value.language,data,Date.now())
   this.db.prepare('DELETE FROM reading_translations WHERE key IN (SELECT key FROM reading_translations ORDER BY updated DESC LIMIT -1 OFFSET 10000)').run()
   const bytes=()=>this.db.prepare('SELECT coalesce(sum(length(CAST(data AS BLOB))),0) bytes FROM reading_translations').get() as {bytes:number}
   while(bytes().bytes>32_000_000)this.db.prepare('DELETE FROM reading_translations WHERE key IN (SELECT key FROM reading_translations ORDER BY updated LIMIT 100)').run()
  })()
 }
}
