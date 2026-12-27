import Database from 'better-sqlite3'
import {dirname,join,resolve,relative,isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseBibliography,type ImportedPaper} from './bibliography.js'
/** SQLite is opened read-only. No PRAGMA changes to the user's database or WAL. */
export function readZotero(path:string,metadataOnly=false):ImportedPaper[]{
 const db=new Database(path,{readonly:true,fileMustExist:true});try{return db.transaction(()=>{
 const tables=new Set((db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view')").all() as {name:string}[]).map(row=>row.name));for(const name of ['items','itemTypes','itemData','fieldsCombined','itemDataValues'])if(!tables.has(name))throw Error('文件不是支持的 Zotero 数据库')
 const deleted=(alias:string)=>tables.has('deletedItems')?` AND ${alias}.itemID NOT IN (SELECT itemID FROM deletedItems)`:''
 const items=db.prepare(`SELECT i.itemID,i.key FROM items i JOIN itemTypes t USING(itemTypeID) WHERE t.typeName NOT IN ('attachment','note','annotation')${deleted('i')} LIMIT 5001`).all() as {itemID:number;key:string}[];if(items.length>5000)throw Error('Zotero 导入超过 5000 条，请先导出较小的集合')
 const fields=db.prepare('SELECT f.fieldName,v.value FROM itemData d JOIN fieldsCombined f USING(fieldID) JOIN itemDataValues v USING(valueID) WHERE d.itemID=?')
 const collectionRows=tables.has('collections')?db.prepare('SELECT collectionID,parentCollectionID,collectionName FROM collections'+(tables.has('deletedCollections')?' WHERE collectionID NOT IN (SELECT collectionID FROM deletedCollections)':'' )).all() as {collectionID:number;parentCollectionID:number|null;collectionName:string}[]:[]
 const collectionName=(id:number)=>{const parts:string[]=[],seen=new Set<number>();while(id&&!seen.has(id)&&parts.length<32){seen.add(id);const row=collectionRows.find(value=>value.collectionID===id);if(!row)break;parts.unshift(row.collectionName);id=row.parentCollectionID??0}return parts.join(' / ')}
 return items.map(item=>{
  const data=Object.fromEntries((fields.all(item.itemID) as {fieldName:string;value:string}[]).map(row=>[row.fieldName,row.value]));if(!data.title)data.title='Untitled '+item.key
  const author=tables.has('itemCreators')&&tables.has('creators')&&tables.has('creatorTypes')?(db.prepare("SELECT c.firstName,c.lastName,c.fieldMode FROM itemCreators ic JOIN creators c USING(creatorID) JOIN creatorTypes t USING(creatorTypeID) WHERE ic.itemID=? AND t.creatorType='author' ORDER BY ic.orderIndex").all(item.itemID) as {firstName:string;lastName:string;fieldMode:number}[]).map(row=>({literal:row.fieldMode?row.lastName:[row.lastName,row.firstName].filter(Boolean).join(', ')})):[]
  const notes=!metadataOnly&&tables.has('itemNotes')?(db.prepare(`SELECT n.note FROM itemNotes n WHERE n.parentItemID=?${deleted('n')}`).all(item.itemID) as {note:string}[]).map(row=>row.note):[]
  const tags=tables.has('itemTags')&&tables.has('tags')?(db.prepare('SELECT t.name FROM itemTags it JOIN tags t USING(tagID) WHERE it.itemID=?').all(item.itemID) as {name:string}[]).map(row=>row.name):[]
  const collections=tables.has('collectionItems')?(db.prepare('SELECT collectionID FROM collectionItems WHERE itemID=?').all(item.itemID) as {collectionID:number}[]).map(row=>collectionName(row.collectionID)).filter(Boolean):[]
  const pdfs=!metadataOnly&&tables.has('itemAttachments')?(db.prepare(`SELECT a.path,i.key FROM itemAttachments a JOIN items i ON i.itemID=a.itemID WHERE a.parentItemID=? AND a.contentType='application/pdf'${deleted('i')}`).all(item.itemID) as {path:string;key:string}[]).flatMap(row=>{
   if(!row.path)return[];if(row.path.startsWith('storage:')){if(!/^[a-z0-9]+$/i.test(row.key))return[];const base=join(dirname(path),'storage',row.key),target=resolve(base,row.path.slice(8)),rel=relative(base,target);return rel.startsWith('..')||isAbsolute(rel)?[]:[target]}
   if(row.path.startsWith('file://'))try{return[fileURLToPath(row.path)]}catch{return[]}
   return[row.path]
  }):[]
  const parsed=parseBibliography(JSON.stringify([{...data,key:item.key,title:data.title,author,date:data.date,journal:data.publicationTitle,publicationTitle:data.publicationTitle,abstractNote:data.abstractNote,tags,notes,collections}]),'zotero.json')[0]!
  return{...parsed,pdfs}
 })
 })()}finally{db.close()}
}
