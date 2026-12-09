import {isPdfFormula} from '../protocol/pdf-formula.js'
import {useEffect,useMemo,useRef,useState} from 'react'
import type {PDFDocumentProxy} from 'pdfjs-dist'
import type {PdfTranslation} from '../protocol/pdf-research.js'
import {Button} from './primitives.js'
import {t,tf} from './i18n/index.js'
import {PdfLayoutClient} from './pdf-layout-client.js'
import type {PdfRect} from '../protocol/pdf-reading.js'
import {fitTranslation} from '../protocol/pdf-translation-layout.js'
/** One bounded bitmap. Only translated, safe text rectangles are covered. */
export function PdfTranslatedPage({doc,page,rows}:{doc:PDFDocumentProxy;page:number;rows:PdfTranslation[]}){
 const canvas=useRef<HTMLCanvasElement>(null),[geometry,setGeometry]=useState({width:1,height:1}),[original,setOriginal]=useState(false),[error,setError]=useState(''),[graphics,setGraphics]=useState<PdfRect[]>()
 useEffect(()=>{const controller=new AbortController(),layout=new PdfLayoutClient(()=>true);setGraphics(undefined);void layout.graphics(doc,page,controller.signal).then(figures=>{if(!controller.signal.aborted)setGraphics(figures.map(figure=>figure.rect))}).catch(()=>{}).finally(()=>layout.close());return()=>{controller.abort();layout.close()}},[doc,page])
 useEffect(()=>{let alive=true,task:ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']>|undefined;const target=canvas.current!;setError('');void(async()=>{const proxy=await doc.getPage(page);if(!alive)return;const natural=proxy.getViewport({scale:1}),scale=Math.min(1.5,Math.sqrt(1_500_000/(natural.width*natural.height))),viewport=proxy.getViewport({scale});target.width=Math.floor(viewport.width);target.height=Math.floor(viewport.height);setGeometry({width:natural.width,height:natural.height});task=proxy.render({canvas:target,viewport});await task.promise})().catch(reason=>{if(alive)setError(String(reason instanceof Error?reason.message:reason))});return()=>{alive=false;task?.cancel();target.width=0;target.height=0}},[doc,page])
 const selected=rows.filter(row=>row.page===page),measure=useMemo(()=>window.document.createElement('canvas').getContext('2d')!,[]),overflows:PdfTranslation[]=[],unsafe:PdfTranslation[]=[]
 const overlays=selected.map(row=>{const [x,y,right,bottom]=row.rect,width=(right-x)*geometry.width,height=(bottom-y)*geometry.height
  // Equations and ambiguous overlapping blocks retain their original pixels.
  if(!graphics||graphics.some(rect=>Math.min(right,rect[2])-Math.max(x,rect[0])>.02&&Math.min(bottom,rect[3])-Math.max(y,rect[1])>.008)||isPdfFormula(row.source)||row.textOrigin==='ocr'||selected.some(other=>other!==row&&Math.min(right,other.rect[2])-Math.max(x,other.rect[0])>.02&&Math.min(bottom,other.rect[3])-Math.max(y,other.rect[1])>.008)){unsafe.push(row);return null}
  const fit=fitTranslation(row.text,width,height,11,(text,size)=>{measure.font=`${size}px sans-serif`;return measure.measureText(text).width});if(fit.overflow)overflows.push(row)
  return <div key={row.key} className={'pdf-layout-translation'+(fit.overflow?' is-overflow':'')} style={{left:`${x*100}%`,top:`${y*100}%`,width:`${(right-x)*100}%`,height:`${(bottom-y)*100}%`,fontSize:`${fit.size/geometry.width*100}cqw`}} aria-label={fit.overflow?t("译段溢出，全文见页下方"):t("版式译段")}>{row.text}</div>
 })
 return <section className="pdf-translated-page" aria-label={t("保留版式的译文页面")}>
  <div className="pdf-panel-actions"><span>{tf("第 {0} 页",page)}</span><Button size="sm" variant="ghost" aria-pressed={original} onClick={()=>setOriginal(value=>!value)}>{original?t("显示译文覆盖层"):t("暂看原始页面")}</Button></div>
  <p className="hint">{t("原页图表保留；未译段、公式和重叠区显示原文，溢出译段可在页下完整阅读")}</p>
  <div className="pdf-layout-paper" style={{aspectRatio:`${geometry.width}/${geometry.height}`}}><canvas ref={canvas}/>{!original?overlays:null}</div>
  {overflows.concat(unsafe).map(row=><details key={row.key} className="pdf-layout-overflow"><summary>{overflows.includes(row)?t("展开溢出译段全文"):t("展开保留原貌区域的译文")}</summary><blockquote>{row.source}</blockquote><p>{row.text}</p></details>)}
  {error?<p role="alert">{error}</p>:null}
 </section>
}
