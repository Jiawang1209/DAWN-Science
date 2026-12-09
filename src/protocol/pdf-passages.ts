import {ocrPassages} from './pdf-ocr-layout.js'
import type {PdfOcrResult} from './pdf-ocr.js'
import type {PdfLayoutBlock} from './pdf-layout.js'
import type {PdfPassage} from './pdf-research.js'
export const hasOcrText=(ocr?:PdfOcrResult)=>ocr?.lines.some(line=>line.text.trim())??false
/** Explicit whole-page OCR includes mixed native headers and scanned body text.
 * Empty OCR never hides valid native text or counts as a recognized scan. */
export function pdfPassages(page:number,blocks:PdfLayoutBlock[],ocr?:PdfOcrResult):PdfPassage[]{
 if(hasOcrText(ocr))return ocrPassages(page,ocr!)
 return blocks.filter(block=>block.kind!=='formula').flatMap(block=>{const rows:PdfPassage[]=[];for(let at=0;at<block.text.length;at+=12000){const text=block.text.slice(at,at+12000).trim();if(text)rows.push({page,text,rect:block.rect})}return rows})
}
