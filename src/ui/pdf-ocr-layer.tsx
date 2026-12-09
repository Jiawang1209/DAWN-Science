import {Fragment,useLayoutEffect,useRef} from 'react'
import type {PdfOcrResult} from '../protocol/pdf-ocr.js'
import {t} from './i18n/index.js'
/** OCR boxes are approximate. They never replace the page image or native text. */
export function PdfOcrLayer({result,width,height}:{result:PdfOcrResult;width:number;height:number}){
 const root=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{const element=root.current;if(!element)return;for(const span of element.querySelectorAll('span')){span.style.transform='';const box=span.getBoundingClientRect();const target=Number(span.dataset.width)*width;if(box.width)span.style.transform=`scaleX(${target/box.width})`}},[result,width,height])
 return <div ref={root} className="textLayer pdf-ocr-layer" data-ocr="true" aria-label={t("OCR 识别文字，可能有误，请核对原图")}>
  {result.lines.map((line,index)=><Fragment key={index}><span data-width={line.rect[2]-line.rect[0]} title={line.confidence===null?'OCR':`OCR ${Math.round(line.confidence*100)}%`} style={{left:`${line.rect[0]*100}%`,top:`${line.rect[1]*100}%`,fontSize:Math.max(1,(line.rect[3]-line.rect[1])*height),transformOrigin:'top left'}}>{line.text}</span><br/></Fragment>)}
 </div>
}
