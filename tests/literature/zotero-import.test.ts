import {it,expect} from 'vitest'
import Database from 'better-sqlite3'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {readZotero} from '../../src/literature/zotero-import.js'
it('reads a bounded Zotero snapshot, excludes deleted items and keeps the source bytes unchanged',()=>{
 const root=mkdtempSync(join(tmpdir(),'dawn-zotero-')),path=join(root,'zotero.sqlite');try{
 const db=new Database(path);db.exec(`CREATE TABLE items(itemID INTEGER,key TEXT,itemTypeID INTEGER);CREATE TABLE itemTypes(itemTypeID INTEGER,typeName TEXT);CREATE TABLE deletedItems(itemID INTEGER);CREATE TABLE fieldsCombined(fieldID INTEGER,fieldName TEXT);CREATE TABLE itemData(itemID INTEGER,fieldID INTEGER,valueID INTEGER);CREATE TABLE itemDataValues(valueID INTEGER,value TEXT);CREATE TABLE creators(creatorID INTEGER,firstName TEXT,lastName TEXT,fieldMode INTEGER);CREATE TABLE creatorTypes(creatorTypeID INTEGER,creatorType TEXT);CREATE TABLE itemCreators(itemID INTEGER,creatorID INTEGER,creatorTypeID INTEGER,orderIndex INTEGER);CREATE TABLE tags(tagID INTEGER,name TEXT);CREATE TABLE itemTags(itemID INTEGER,tagID INTEGER);CREATE TABLE itemNotes(parentItemID INTEGER,itemID INTEGER,note TEXT);CREATE TABLE itemAttachments(parentItemID INTEGER,itemID INTEGER,path TEXT,contentType TEXT);CREATE TABLE collections(collectionID INTEGER,parentCollectionID INTEGER,collectionName TEXT);CREATE TABLE collectionItems(collectionID INTEGER,itemID INTEGER);
 INSERT INTO items VALUES(1,'PAPER',1),(2,'REMOVED',1),(3,'FILEKEY',2);INSERT INTO itemTypes VALUES(1,'journalArticle'),(2,'attachment');INSERT INTO deletedItems VALUES(2);INSERT INTO fieldsCombined VALUES(1,'title'),(2,'DOI');INSERT INTO itemData VALUES(1,1,1),(1,2,2),(2,1,1);INSERT INTO itemDataValues VALUES(1,'Paper title'),(2,'10.1/ABC');INSERT INTO creators VALUES(1,'Ada','Lovelace',0);INSERT INTO creatorTypes VALUES(1,'author');INSERT INTO itemCreators VALUES(1,1,1,0);INSERT INTO itemNotes VALUES(1,4,'<p>Useful note</p>');INSERT INTO itemAttachments VALUES(1,3,'storage:paper.pdf','application/pdf');INSERT INTO collections VALUES(1,NULL,'Parent'),(2,1,'Child');INSERT INTO collectionItems VALUES(2,1);`);db.close()
 const hash=()=>createHash('sha256').update(readFileSync(path)).digest('hex'),before=hash(),rows=readZotero(path);expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({title:'Paper title',authors:['Lovelace, Ada'],doi:'10.1/abc',notes:'Useful note',collections:['Parent / Child']});expect(rows[0]!.pdfs).toEqual([join(root,'storage','FILEKEY','paper.pdf')]);expect(hash()).toBe(before)
 }finally{rmSync(root,{recursive:true,force:true})}
})
