import type Database from 'better-sqlite3'
import {createHash,randomUUID} from 'node:crypto'
import {BibliographySchema,LibraryPaperSchema,LibraryFigureSchema,type Bibliography,type LibraryPaper,type LiteratureLibrary,type LibraryFigure} from '../protocol/literature-library.js'
import {cleanDoi} from '../literature/bibliography.js'
import {PdfReadingContentSchema,type PdfReadingContent} from '../protocol/pdf-reading.js'
const id=()=>createHash('sha256').update(randomUUID()).digest('hex')
const titleKey=(title:string)=>title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const annotationVersion=(mark:PdfReadingContent['annotations'][number])=>JSON.stringify({...mark,id:''})
/** Keep local position and every distinct annotation version, including independent edits. */
export function mergeReadingContent(current:PdfReadingContent,incoming:PdfReadingContent):PdfReadingContent{
 const annotations=[...current.annotations],ids=new Set(annotations.map(mark=>mark.id)),versions=new Set(annotations.map(annotationVersion))
 for(const mark of incoming.annotations){
  const version=annotationVersion(mark);if(versions.has(version))continue
  let nextId=mark.id;while(ids.has(nextId))nextId=randomUUID()
  annotations.push({...mark,id:nextId});ids.add(nextId);versions.add(version)
 }
 return PdfReadingContentSchema.parse({page:current.page,zoom:current.zoom,annotations})
}
export class LiteratureLibraryStore{
 private batchRows:LibraryPaper[]|undefined
 constructor(private db:Database.Database,readOnly=false){if(!readOnly)db.exec(`CREATE TABLE IF NOT EXISTS literature_libraries(id TEXT PRIMARY KEY,scope TEXT NOT NULL,name TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS literature_papers(id TEXT PRIMARY KEY,library TEXT NOT NULL,data TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS literature_papers_library ON literature_papers(library);
 CREATE VIRTUAL TABLE IF NOT EXISTS literature_text USING fts5(source UNINDEXED,page UNINDEXED,text,tokenize='trigram');
 CREATE TABLE IF NOT EXISTS literature_figures(id TEXT PRIMARY KEY,paper TEXT NOT NULL,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS literature_reading(paper TEXT NOT NULL,source TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(paper,source));
 CREATE TABLE IF NOT EXISTS literature_reading_merges(revision INTEGER PRIMARY KEY AUTOINCREMENT,paper TEXT NOT NULL,source TEXT NOT NULL,data TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS literature_reading_merges_owner ON literature_reading_merges(paper,source,revision);
 CREATE TABLE IF NOT EXISTS literature_reading_cursors(paper TEXT NOT NULL,source TEXT NOT NULL,document TEXT NOT NULL,revision INTEGER NOT NULL,PRIMARY KEY(paper,source,document));`)}
 batch<T>(run:()=>T){if(this.batchRows)return run();this.batchRows=this.papers();try{return this.db.transaction(run)()}finally{this.batchRows=undefined}}
 saveReading(paper:string,source:string,content:PdfReadingContent){this.paper(paper);this.db.prepare('INSERT OR REPLACE INTO literature_reading VALUES(?,?,?)').run(paper,source,JSON.stringify(PdfReadingContentSchema.parse(content)))}
 reading(paper:string,source:string){const row=this.db.prepare('SELECT data FROM literature_reading WHERE paper=? AND source=?').get(paper,source) as {data:string}|undefined;return row?PdfReadingContentSchema.parse(JSON.parse(row.data)):undefined}
 private mergeReading(paper:string,source:string,incoming:PdfReadingContent){
  const current=this.reading(paper,source)
  // Validate the whole merged record. A limit failure rolls back the containing transfer.
  const merged=mergeReadingContent(current??{...incoming,annotations:[]},incoming)
  const before=new Set(current?.annotations.map(annotationVersion)),added=merged.annotations.filter(mark=>!before.has(annotationVersion(mark)))
  this.saveReading(paper,source,merged)
  // Journal only new merge additions. Reopening must not resurrect unrelated deleted marks.
  if(added.length)this.db.prepare('INSERT INTO literature_reading_merges(paper,source,data) VALUES(?,?,?)').run(paper,source,JSON.stringify(added))
 }
 readingUpdates(paper:string,source:string,document:string){
  const cursor=(this.db.prepare('SELECT revision FROM literature_reading_cursors WHERE paper=? AND source=? AND document=?').get(paper,source,document) as {revision:number}|undefined)?.revision??0
  const rows=this.db.prepare('SELECT revision,data FROM literature_reading_merges WHERE paper=? AND source=? AND revision>? ORDER BY revision').all(paper,source,cursor) as {revision:number;data:string}[]
  const live=new Set(this.reading(paper,source)?.annotations.map(annotationVersion)),annotations=new Map<string,PdfReadingContent['annotations'][number]>()
  for(const row of rows)for(const mark of PdfReadingContentSchema.shape.annotations.parse(JSON.parse(row.data))){const key=annotationVersion(mark);if(live.has(key))annotations.set(key,mark)}
  return{revision:rows.at(-1)?.revision??cursor,annotations:[...annotations.values()]}
 }
 acknowledgeReading(paper:string,source:string,document:string,revision:number){if(revision>0)this.db.prepare('INSERT INTO literature_reading_cursors VALUES(?,?,?,?) ON CONFLICT(paper,source,document) DO UPDATE SET revision=max(revision,excluded.revision)').run(paper,source,document,revision)}
 libraries():LiteratureLibrary[]{return this.db.prepare('SELECT id,scope,name,created AS createdAt FROM literature_libraries ORDER BY created').all() as LiteratureLibrary[]}
 library(key:string){const value=this.libraries().find(lib=>lib.id===key);if(!value)throw Error('文献库不存在');return value}
 create(scope:string,name:string){if(!name.trim()||name.length>100)throw Error('文献库名称须为 1 至 100 字');if(this.libraries().some(lib=>lib.scope===scope&&lib.name===name.trim()))throw Error('同一项目下已有这个文献库名称');if(this.libraries().length>=100)throw Error('文献库数量达到 100 个上限');const lib={id:id(),scope,name:name.trim(),createdAt:Date.now()};this.db.prepare('INSERT INTO literature_libraries VALUES(?,?,?,?)').run(lib.id,scope,lib.name,lib.createdAt);return lib}
 rename(key:string,name:string){const lib=this.library(key);if(!name.trim()||name.length>100)throw Error('文献库名称无效');if(this.libraries().some(row=>row.id!==key&&row.scope===lib.scope&&row.name===name.trim()))throw Error('文献库名称重复');this.db.prepare('UPDATE literature_libraries SET name=? WHERE id=?').run(name.trim(),key);return{...lib,name:name.trim()}}
 remove(key:string){const lib=this.library(key);if(this.papers(key).length)throw Error('请先移动或移出库中的文献，再删除文献库');this.db.prepare('DELETE FROM literature_libraries WHERE id=?').run(key);return lib}
 papers(library?:string):LibraryPaper[]{if(this.batchRows)return this.batchRows.filter(row=>!library||row.libraryId===library);return(this.db.prepare('SELECT data FROM literature_papers'+(library?' WHERE library=?':'')+' ORDER BY rowid DESC LIMIT 5000').all(...(library?[library]:[])) as {data:string}[]).map(row=>LibraryPaperSchema.parse(JSON.parse(row.data)))}
 count(library?:string){return(this.db.prepare('SELECT count(*) n FROM literature_papers'+(library?' WHERE library=?':'')).get(...(library?[library]:[])) as {n:number}).n}
 page(library:string|undefined,offset:number,limit:number,summary=false):LibraryPaper[]{const field=summary?"json_set(data,'$.notes','','$.abstract','','$.authors',json('[]'))":"data";return(this.db.prepare('SELECT '+field+' AS data FROM literature_papers'+(library?' WHERE library=?':'')+' ORDER BY rowid DESC LIMIT ? OFFSET ?').all(...(library?[library]:[]),limit,offset) as {data:string}[]).map(row=>LibraryPaperSchema.parse(JSON.parse(row.data)))}
 paper(key:string){const row=this.db.prepare('SELECT data FROM literature_papers WHERE id=?').get(key) as {data:string}|undefined;if(!row)throw Error('文献条目不存在');return LibraryPaperSchema.parse(JSON.parse(row.data))}
 private put(paper:LibraryPaper){this.db.prepare('INSERT OR REPLACE INTO literature_papers VALUES(?,?,?)').run(paper.id,paper.libraryId,JSON.stringify(LibraryPaperSchema.parse(paper)));if(this.batchRows){const at=this.batchRows.findIndex(row=>row.id===paper.id);if(at>=0)this.batchRows[at]=paper;else this.batchRows.push(paper)}return paper}
 add(libraryId:string,metadata:Bibliography,sources:LibraryPaper['sources'],origin:string){this.library(libraryId);sources=[...new Map(sources.map(source=>[source.fingerprint,source])).values()];const input=BibliographySchema.strip().parse(metadata),old=this.papers(libraryId).find(row=>(row.doi&&input.doi&&cleanDoi(row.doi)===cleanDoi(input.doi))||(row.pmid&&input.pmid&&row.pmid===input.pmid)||sources.some(source=>row.sources.some(item=>item.fingerprint===source.fingerprint))||(!(row.doi&&input.doi)&&!(row.pmid&&input.pmid)&&titleKey(row.title)===titleKey(input.title)&&(!row.year||!input.year||row.year===input.year)))
  if(old){const mergedSources=[...old.sources.map(source=>({...source,...sources.find(item=>item.fingerprint===source.fingerprint)})),...sources.filter(source=>!old.sources.some(item=>item.fingerprint===source.fingerprint))];if(mergedSources.length>20)throw Error('合并后 PDF 来源超过 20 个上限，请保留在不同条目中');const merged={...input,...old,authors:old.authors.length?old.authors:input.authors,tags:[...new Set([...old.tags,...input.tags])].slice(0,100),notes:[old.notes,...(input.notes&&!old.notes.includes(input.notes)?[input.notes]:[])].filter(Boolean).join('\n\n').slice(0,100000),sources:mergedSources,updatedAt:Date.now()};for(const key of ['year','journal','doi','pmid','abstract','volume','issue','pages','url'] as const)if(!old[key]&&input[key]!==undefined)(merged as any)[key]=input[key];return{paper:this.put(merged),merged:true}}
  if(this.papers().length>=5000||this.papers(libraryId).length>=1000)throw Error('文献库容量已达上限');return{paper:this.put({...input,id:id(),libraryId,sources,origin,updatedAt:Date.now()}),merged:false}
 }
 edit(key:string,metadata:Bibliography){return this.put({...this.paper(key),...BibliographySchema.strip().parse(metadata),updatedAt:Date.now()})}
 transfer(ids:string[],target:string,mode:'copy'|'move'){this.library(target);const rows=[...new Set(ids)].map(key=>this.paper(key));return this.db.transaction(()=>{let merged=0;const papers:LibraryPaper[]=[];for(const row of rows){if(row.libraryId===target){papers.push(row);continue}const result=this.add(target,row,row.sources,row.origin);merged+=Number(result.merged);
    if(mode==='move'&&!result.merged){this.removePaper(result.paper.id);papers.push(this.put({...row,libraryId:target,updatedAt:Date.now()}));continue}
    papers.push(result.paper);for(const source of row.sources){const reading=this.reading(row.id,source.fingerprint);if(reading)this.mergeReading(result.paper.id,source.fingerprint,reading)}for(const figure of this.figures(row.id)){if(!this.figures(result.paper.id).some(old=>old.fingerprint===figure.fingerprint&&old.page===figure.page&&JSON.stringify(old.rect)===JSON.stringify(figure.rect)))this.saveFigure({...figure,id:id(),paperId:result.paper.id})}
    if(mode==='move')this.removePaper(row.id)
   }return{papers,merged}})()}
 removePaper(key:string){this.db.prepare('DELETE FROM literature_reading_merges WHERE paper=?').run(key);this.db.prepare('DELETE FROM literature_reading_cursors WHERE paper=?').run(key);this.db.prepare('DELETE FROM literature_reading WHERE paper=?').run(key);this.db.prepare('DELETE FROM literature_figures WHERE paper=?').run(key);this.db.prepare('DELETE FROM literature_papers WHERE id=?').run(key);if(this.batchRows)this.batchRows=this.batchRows.filter(row=>row.id!==key)}
 index(fingerprint:string,pages:{page:number;text:string}[]){if(this.db.prepare('SELECT 1 FROM literature_text WHERE source=? LIMIT 1').get(fingerprint))return;const bytes=pages.reduce((n,page)=>n+Buffer.byteLength(page.text),0),old=this.db.prepare('SELECT coalesce(sum(length(CAST(text AS BLOB))),0) bytes FROM literature_text').get() as {bytes:number};if(bytes>8_000_000||old.bytes+bytes>128_000_000)throw Error('馆藏全文索引达到文字预算');this.db.transaction(()=>{const insert=this.db.prepare('INSERT INTO literature_text(source,page,text) VALUES(?,?,?)');for(const page of pages)insert.run(fingerprint,page.page,page.text.normalize('NFKC'))})()}
 search(libraryIds:string[],query:string){
  if(!libraryIds.length)return[];libraryIds.forEach(key=>this.library(key));const needle=query.trim().normalize('NFKC');if(!needle||needle.length>300)throw Error('Invalid literature query')
  const papers=this.papers().filter(paper=>libraryIds.includes(paper.libraryId)),fingerprints=[...new Set(papers.flatMap(paper=>paper.sources.map(source=>source.fingerprint)))],filter='source IN (SELECT value FROM json_each(?))'
  const rows=(needle.length>=3?this.db.prepare('SELECT source,page,text FROM literature_text WHERE literature_text MATCH ? AND '+filter+' LIMIT 100').all('"'+needle.replace(/"/g,'""')+'"',JSON.stringify(fingerprints)):this.db.prepare("SELECT source,page,text FROM literature_text WHERE text LIKE ? ESCAPE '\\' AND "+filter+' LIMIT 100').all('%'+needle.replace(/[\\%_]/g,'\\$&')+'%',JSON.stringify(fingerprints))) as {source:string;page:number;text:string}[]
  const hits:{paperId:string;library:string;title:string;fingerprint:string;page:number;text:string;kind:'fulltext'|'metadata'}[]=[]
  for(const row of rows)for(const paper of papers.filter(paper=>paper.sources.some(source=>source.fingerprint===row.source))){const at=Math.max(0,row.text.toLowerCase().indexOf(needle.toLowerCase()));hits.push({kind:'fulltext',paperId:paper.id,library:this.library(paper.libraryId).name,title:paper.title,fingerprint:row.source,page:Number(row.page),text:row.text.slice(Math.max(0,at-70),at+330)});if(hits.length>=50)return hits}
  for(const paper of papers){const text=[paper.title,...paper.authors,paper.doi,paper.pmid,paper.journal,paper.abstract,...paper.tags,paper.notes].filter(Boolean).join(' · ');if(!hits.some(hit=>hit.paperId===paper.id)&&text.normalize('NFKC').toLowerCase().includes(needle.toLowerCase()))hits.push({kind:'metadata',paperId:paper.id,library:this.library(paper.libraryId).name,title:paper.title,fingerprint:paper.sources[0]?.fingerprint??'',page:1,text:text.slice(0,1000)});if(hits.length>=50)break}return hits
 }
 figures(paperId?:string):LibraryFigure[]{return(this.db.prepare('SELECT data FROM literature_figures'+(paperId?' WHERE paper=?':'')+' LIMIT 2000').all(...(paperId?[paperId]:[])) as {data:string}[]).map(row=>LibraryFigureSchema.parse(JSON.parse(row.data)))}
 figure(key:string){const row=this.db.prepare('SELECT data FROM literature_figures WHERE id=?').get(key) as {data:string}|undefined;if(!row)throw Error('馆藏图片不存在');return LibraryFigureSchema.parse(JSON.parse(row.data))}
 saveFigure(value:LibraryFigure){const {image:_,...figure}=LibraryFigureSchema.parse(value);this.paper(figure.paperId);if(!this.db.prepare('SELECT 1 FROM literature_figures WHERE id=?').get(figure.id)&&(this.db.prepare('SELECT count(*) count FROM literature_figures').get() as {count:number}).count>=2000)throw Error('图库达到 2000 张上限');this.db.prepare('INSERT OR REPLACE INTO literature_figures VALUES(?,?,?)').run(figure.id,figure.paperId,JSON.stringify(figure));return figure}
 deleteFigure(key:string){this.db.prepare('DELETE FROM literature_figures WHERE id=?').run(key)}
}
