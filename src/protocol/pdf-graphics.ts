import type {PdfRect} from './pdf-reading.js'
import type {PdfLayoutBlock} from './pdf-layout.js'
export type GraphicStep={kind:'save'|'restore'|'transform'|'image'|'path';values:number[]}
export type FigureCandidate={rect:PdfRect;label:string;caption:string;kind:'raster'|'vector'}
const multiply=(a:number[],b:number[])=>[a[0]!*b[0]!+a[2]!*b[1]!,a[1]!*b[0]!+a[3]!*b[1]!,a[0]!*b[2]!+a[2]!*b[3]!,a[1]!*b[2]!+a[3]!*b[3]!,a[0]!*b[4]!+a[2]!*b[5]!+a[4]!,a[1]!*b[4]!+a[3]!*b[5]!+a[5]!]
const area=(rect:PdfRect)=>(rect[2]-rect[0])*(rect[3]-rect[1])
const union=(a:PdfRect,b:PdfRect):PdfRect=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])]
/** Geometry only: no pixel buffers, image decoding or PDF objects cross the worker. */
export function detectPdfGraphics(steps:GraphicStep[],viewport:{width:number;height:number;transform:number[]},blocks:PdfLayoutBlock[],includeScans=false):FigureCandidate[]{
 let matrix=[1,0,0,1,0,0];const stack:number[][]=[],rasters:PdfRect[]=[],vectors:PdfRect[]=[]
 for(const step of steps.slice(0,30000)){
  if(step.kind==='save'){if(stack.length<64)stack.push([...matrix]);continue}if(step.kind==='restore'){matrix=stack.pop()??[1,0,0,1,0,0];continue}if(step.kind==='transform'){if(step.values.length===6&&step.values.every(Number.isFinite))matrix=multiply(matrix,step.values);continue}
  const bounds=step.kind==='image'?[0,0,1,1]:step.values;if(bounds.length!==4||!bounds.every(Number.isFinite))continue;const m=multiply(viewport.transform,matrix),points=[[bounds[0]!,bounds[1]!],[bounds[2]!,bounds[1]!],[bounds[0]!,bounds[3]!],[bounds[2]!,bounds[3]!]].map(([x,y])=>[(m[0]!*x!+m[2]!*y!+m[4]!)/viewport.width,(m[1]!*x!+m[3]!*y!+m[5]!)/viewport.height]);const clamp=(n:number)=>Math.max(0,Math.min(1,n)),rect:PdfRect=[clamp(Math.min(...points.map(p=>p[0]!))),clamp(Math.min(...points.map(p=>p[1]!))),clamp(Math.max(...points.map(p=>p[0]!))),clamp(Math.max(...points.map(p=>p[1]!)))]
  if(step.kind==='image'){if(area(rect)>.004&&(includeScans||area(rect)<.92))rasters.push(rect)}else if(area(rect)<.75&&vectors.length<3000)vectors.push(rect)
 }
 const captions=blocks.filter(block=>/^(?:fig(?:ure)?\.?\s*\d|table\s*\d|[图表]\s*\d)/i.test(block.text.trim())).slice(0,100),candidates:FigureCandidate[]=[]
 for(const caption of captions){const c=caption.rect,below=/^(?:table|表)/i.test(caption.text.trim()),near=vectors.filter(rect=>(below?rect[1]>=c[3]-.012&&rect[3]<c[3]+.46:rect[3]<=c[1]+.012&&rect[1]>c[1]-.46)&&rect[2]>c[0]-.03&&rect[0]<c[2]+.03),groups:PdfRect[]=[]
  for(const rect of near){let merged=rect;for(let i=groups.length-1;i>=0;i--){const other=groups[i]!;if(merged[0]<=other[2]+.014&&merged[2]>=other[0]-.014&&merged[1]<=other[3]+.014&&merged[3]>=other[1]-.014){merged=union(merged,other);groups.splice(i,1)}}groups.push(merged)}
  const gap=(rect:PdfRect)=>below?rect[1]-c[3]:c[1]-rect[3],valid=groups.filter(rect=>area(rect)>.008&&rect[2]-rect[0]>.1&&rect[3]-rect[1]>.05).sort((a,b)=>(gap(a)*3+Math.abs((a[0]+a[2]-c[0]-c[2])/2))-(gap(b)*3+Math.abs((b[0]+b[2]-c[0]-c[2])/2)))
  const first=valid[0];if(!first)continue;const aligned=c[2]-c[0]>.7?valid.filter(rect=>Math.abs(gap(rect)-gap(first))<.025):[first],rect=aligned.reduce(union)
  candidates.push({rect,label:caption.text.match(/^(?:fig(?:ure)?\.?\s*\d+[a-z]?|table\s*\d+|[图表]\s*\d+)/i)?.[0]??caption.id,caption:caption.text.slice(0,6000),kind:'vector'})
 }
 for(const rect of rasters.slice(0,200)){const caption=captions.filter(block=>block.rect[1]>=rect[3]-.02&&block.rect[1]-rect[3]<.18&&block.rect[2]>rect[0]&&block.rect[0]<rect[2]).sort((a,b)=>Math.abs(a.rect[1]-rect[3])-Math.abs(b.rect[1]-rect[3]))[0];candidates.push({rect,label:caption?.text.match(/^(?:fig(?:ure)?\.?\s*\d+[a-z]?|table\s*\d+|[图表]\s*\d+)/i)?.[0]??'Image '+(candidates.length+1),caption:caption?.text.slice(0,6000)??'',kind:'raster'})}
 return candidates.filter((value,index,all)=>!all.slice(0,index).some(other=>{const shared=Math.max(0,Math.min(value.rect[2],other.rect[2])-Math.max(value.rect[0],other.rect[0]))*Math.max(0,Math.min(value.rect[3],other.rect[3])-Math.max(value.rect[1],other.rect[1]));return shared/Math.min(area(value.rect),area(other.rect))>.85})).slice(0,100)
}
