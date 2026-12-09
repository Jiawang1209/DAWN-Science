import type {PdfLayoutBlock} from './pdf-layout.js'
export type PdfContentPage={page:number;blocks:PdfLayoutBlock[]}
export type PdfFigure={label:string;number:string;text:string;page:number;rect:PdfLayoutBlock['rect']}
export type PdfReference={number:number;text:string;page:number;doi?:string}
const figure=/^(?:fig(?:ure)?\.?|table|图|表)\s*([sS]?\d+[a-zA-Z]?)(?=[\s.:：。]|$)/i
const citation=/^(?:\[(\d{1,4})\]|(\d{1,4})[.)、])\s*(.+)/s
/** Caption and reference clues, never a semantic proof or an invented image crop. */
export function pdfContents(pages:readonly PdfContentPage[]){
 const figures:PdfFigure[]=[],references:PdfReference[]=[];let inReferences=false,current:PdfReference|undefined
 for(const page of pages){for(const block of page.blocks){
  const text=block.text.trim(),caption=figure.exec(text)
  if(caption&&figures.length<500)figures.push({label:caption[0].replace(/[.:：。]$/,''),number:caption[1]!.toLowerCase(),text:text.slice(0,3000),page:page.page,rect:block.rect})
  if(/^(?:references|bibliography|参考文献|参考资料)\s*$/i.test(text)){inReferences=true;current=undefined;continue}
  if(!inReferences)continue
  if(/^(?:appendix|supporting information|supplementary|致谢|附录)\b/i.test(text)){inReferences=false;current=undefined;continue}
  const entry=citation.exec(text)
  if(entry&&references.length<1000){current={number:Number(entry[1]??entry[2]),text,page:page.page};references.push(current)}
  else if(current&&current.text.length<6000)current.text+=' '+text.slice(0,6000-current.text.length)
  if(current){const doi=/\b10\.\d{4,9}\/[^\s<>"\u0000-\u001f]+/i.exec(current.text)?.[0].replace(/[.,;)]*$/,'');if(doi)current.doi=doi}
 }}
 return{figures,references}
}
export function pdfTextTarget(text:string,offset:number):{kind:'figure'|'reference';number:string}|undefined{
 for(const match of text.matchAll(/(?:fig(?:ure)?\.?|table|图|表)\s*([sS]?\d+[a-zA-Z]?)|\[(\d{1,4})\]/gi)){
  if(offset>=match.index&&offset<=match.index+match[0].length)return{kind:match[2]?'reference':'figure',number:(match[2]??match[1])!.toLowerCase()}
 }
 return undefined
}
