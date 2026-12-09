import {analysePdfLayout} from './pdf-layout.js'
import type {PdfOcrResult} from './pdf-ocr.js'
import type {PdfPassage} from './pdf-research.js'
export function ocrPassages(page:number,result:PdfOcrResult):PdfPassage[]{
 const layout=analysePdfLayout(result.lines.map(line=>{const [x,y,right,bottom]=line.rect,size=(bottom-y)*1000;return{str:line.text,width:(right-x)*1000,height:size,transform:[size,0,0,size,x*1000,(1-bottom)*1000]}}),{width:1000,height:1000,transform:[1,0,0,-1,0,1000]})
 return layout.blocks.filter(block=>block.kind!=='formula').flatMap(block=>{const lines=result.lines.filter(line=>line.rect[0]<block.rect[2]&&line.rect[2]>block.rect[0]&&line.rect[1]<block.rect[3]&&line.rect[3]>block.rect[1]),known=lines.flatMap(line=>line.confidence===null?[]:[line.confidence]),confidence=known.length===lines.length&&known.length?Math.min(...known):null;const rows:PdfPassage[]=[];for(let at=0;at<block.text.length;at+=12000)rows.push({page,text:block.text.slice(at,at+12000),rect:block.rect,textOrigin:'ocr',confidence});return rows})
}
