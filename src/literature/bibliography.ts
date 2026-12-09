import {dirname,resolve,isAbsolute} from 'node:path'
import {BibliographySchema,type Bibliography} from '../protocol/literature-library.js'
export type ImportedPaper=Bibliography&{key:string;collections:string[];pdfs:string[]}
export const cleanDoi=(value:string)=>value.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i,'').replace(/[.,;]+$/,'').toLowerCase()
const plain=(value:unknown)=>String(value??'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\s+/g,' ').trim()
const tex=(value:string)=>value.replace(/\\(?:textit|textbf|emph|textsuperscript|textsubscript)\b/g,'').replace(/\\([&%_#$])/g,'$1').replace(/[{}]/g,'').replace(/\s+/g,' ').trim()
function normalized(fields:Record<string,unknown>,key:string,pdfs:string[]=[],collections:string[]=[]):ImportedPaper{
 const optional=(name:string,value:unknown)=>value===undefined||value===null||String(value).trim()===''?{}:{[name]:plain(value)}
 const year=/\b(1\d{3}|2\d{3})\b/.exec(String(fields.year??fields.date??''))?.[1]
 const authors=Array.isArray(fields.authors)?fields.authors.map(plain).filter(Boolean):[]
 return{...BibliographySchema.parse({title:plain(fields.title),authors,...(year?{year:Number(year)}:{}),...optional('journal',fields.journal),...(fields.doi?{doi:cleanDoi(String(fields.doi))}:{}),...optional('pmid',fields.pmid),...optional('abstract',fields.abstract),...optional('volume',fields.volume),...optional('issue',fields.issue),...optional('pages',fields.pages),...optional('url',fields.url),tags:[...new Set([...(Array.isArray(fields.tags)?fields.tags.map(plain):[]),...collections])].filter(Boolean),notes:plain(fields.notes)}),key,collections,pdfs}
}
function splitAuthors(value:string){let depth=0,start=0;const authors:string[]=[];for(let i=0;i<value.length;i++){if(value[i]==='{')depth++;if(value[i]==='}')depth--;if(!depth&&value.slice(i).match(/^\s+and\s+/i)){const match=/^\s+and\s+/i.exec(value.slice(i))!;authors.push(tex(value.slice(start,i)));i+=match[0].length-1;start=i+1}}authors.push(tex(value.slice(start)));return authors.filter(Boolean)}
function bibtex(text:string){let at=0;const records:ImportedPaper[]=[],macros:Record<string,string>={};const skip=()=>{while(at<text.length&&(/\s/.test(text[at]!)||text[at]===','))at++}
 const value=():string=>{skip();let out='';const char=text[at++];if(char==='{'||char==='"'){let depth=char==='{'?1:0,closed=false;for(let steps=0;at<text.length;at++,steps++){const c=text[at]!;if(c==='\\'){out+=c+(text[++at]??'');continue}if(char==='{'&&c==='{'){if(++depth>32)throw Error('BibTeX nesting exceeds 32 levels')}if(char==='{'&&c==='}'&&--depth===0){at++;closed=true;break}if(char==='"'&&c==='"'){at++;closed=true;break}out+=c}if(!closed)throw Error('Unclosed BibTeX value')}else{at--;const match=/^[^\s,}()#]+/.exec(text.slice(at));if(!match)throw Error('Invalid BibTeX value');at+=match[0].length;out=macros[match[0].toLowerCase()]??match[0]}
  while(/\s/.test(text[at]??''))at++;if(text[at]==='#'){at++;out+=value()}return out
 }
 while(at<text.length){const next=text.indexOf('@',at);if(next<0)break;at=next+1;const type=/^[a-z]+/i.exec(text.slice(at));if(!type)throw Error('Invalid BibTeX entry');at+=type[0].length;while(/\s/.test(text[at]??''))at++;const opening=text[at++],closing=opening==='{'?'}':')';if(opening!=='{'&&opening!=='(')throw Error('Invalid BibTeX entry delimiter')
  if(/^(comment|preamble)$/i.test(type[0])){let depth=1;while(at<text.length&&depth){const c=text[at++];if(c===opening)depth++;if(c===closing)depth--}continue}
  const fields:Record<string,string>={};let key=''
  if(type[0].toLowerCase()!=='string'){const end=text.indexOf(',',at);if(end<0)throw Error('BibTeX entry has no fields');key=text.slice(at,end).trim();at=end+1}
  let closed=false
  while(at<text.length){skip();if(text[at]===closing){at++;closed=true;break}const name=/^[a-z][a-z0-9_-]*/i.exec(text.slice(at));if(!name)throw Error('Invalid BibTeX field');at+=name[0].length;while(/\s/.test(text[at]??''))at++;if(text[at++]!=='=')throw Error('Missing BibTeX equals sign');fields[name[0].toLowerCase()]=value()}
  if(!closed)throw Error('Unclosed BibTeX entry')
  if(type[0].toLowerCase()==='string')Object.assign(macros,fields)
  else records.push(normalized({title:tex(fields.title??''),authors:splitAuthors(fields.author??''),year:fields.year??fields.date,journal:tex(fields.journal??fields.booktitle??''),doi:fields.doi,abstract:tex(fields.abstract??''),volume:fields.volume,issue:fields.number,pages:fields.pages,url:fields.url,tags:(fields.keywords??'').split(/[,;]/),notes:tex(fields.note??'')},key))
  if(records.length>5000)throw Error('Import exceeds 5000 records')
 }return records
}
function ris(text:string){const records:ImportedPaper[]=[];let fields:Record<string,string[]>={},last='';const flush=()=>{if(!Object.keys(fields).length)return;const get=(...keys:string[])=>keys.map(key=>fields[key]?.join(' ')).find(Boolean);records.push(normalized({title:get('TI','T1'),authors:fields.AU??fields.A1??[],year:get('PY','Y1','DA'),journal:get('JO','JF','T2'),doi:get('DO'),pmid:fields.DB?.some(v=>/pubmed/i.test(v))?get('AN'):undefined,abstract:get('AB','N2'),volume:get('VL'),issue:get('IS'),pages:[get('SP'),get('EP')].filter(Boolean).join('-'),url:get('UR'),tags:fields.KW??[],notes:get('N1')},get('ID')??String(records.length)));fields={};last=''}
 for(const line of text.split(/\r?\n/)){const match=/^([A-Z0-9]{2})\s{2}-\s?(.*)$/.exec(line);if(match){last=match[1]!;if(last==='TY'&&Object.keys(fields).length)flush();if(last==='ER'){flush();continue}(fields[last]??=[]).push(match[2]!)}else if(last&&line.trim()){const values=fields[last]!;values[values.length-1]+=' '+line.trim()}}flush();return records
}
export function parseBibliography(text:string,filename:string):ImportedPaper[]{
 if(Buffer.byteLength(text)>8_000_000)throw Error('Bibliography input exceeds 8 MB');let rows:ImportedPaper[]
 if(/^\s*[@]/.test(text))rows=bibtex(text)
 else if(/^\s*[\[{]/.test(text)){const parsed=JSON.parse(text),items=Array.isArray(parsed)?parsed:Array.isArray(parsed.items)?parsed.items:[parsed];if(items.length>5000)throw Error('Import exceeds 5000 records');rows=items.map((item:any,index:number)=>normalized({title:item.title,authors:(item.author??item.creators??[]).filter((author:any)=>!author.creatorType||author.creatorType==='author').map((author:any)=>author.literal??author.name??[author.family??author.lastName,author.given??author.firstName].filter(Boolean).join(', ')),year:item.issued?.['date-parts']?.[0]?.[0]??item.date??item.year,journal:item['container-title']??item.publicationTitle,doi:item.DOI??item.doi,pmid:item.PMID??item.pmid,abstract:item.abstract??item.abstractNote,volume:item.volume,issue:item.issue,pages:item.page??item.pages,url:item.URL??item.url,tags:(item.tags??[]).map((tag:any)=>typeof tag==='string'?tag:tag.tag),notes:(Array.isArray(item.notes)?item.notes:item.notes?[item.notes]:[]).map((note:any)=>typeof note==='string'?note:note.note).join('\n')},String(item.key??item.id??index),(item.attachments??[]).filter((value:any)=>value.path&&(!value.contentType||value.contentType==='application/pdf')).map((value:any)=>isAbsolute(value.path)?value.path:resolve(dirname(filename),value.path)),Array.isArray(item.collections)?item.collections:[]))}
 else if(/^TY\s{2}-/m.test(text))rows=ris(text)
 else throw Error('Unsupported bibliography format; choose BibTeX, RIS, CSL/Zotero JSON or Zotero SQLite')
 if(rows.length>5000)throw Error('Import exceeds 5000 records');if(!rows.length)throw Error('No bibliography records found');return rows
}
