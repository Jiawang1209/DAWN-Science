import {isPdfFormula} from './pdf-formula.js'
import type {PdfRect} from './pdf-reading.js'
/** PDF.js text geometry shared by the desktop and the Node extraction worker.
 * Reading order and headings are heuristics, never semantic verification. */
export type PdfTextItem={str:string;transform:number[];width:number;height:number;fontName?:string;hasEOL?:boolean;dir?:string}
export type PdfLayoutBlock={id:string;kind:'heading'|'paragraph'|'formula';text:string;rect:PdfRect;fontSize:number}
export type PdfLayout={inferred:true;items:PdfTextItem[];blocks:PdfLayoutBlock[];text:string}
type Viewport={width:number;height:number;transform:number[]}
type Run={text:string;rect:PdfRect;size:number}
const clamp=(n:number)=>Math.max(0,Math.min(1,n))
const union=(a:PdfRect,b:PdfRect):PdfRect=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])]
export function analysePdfLayout(items:readonly PdfTextItem[],viewport:Viewport):PdfLayout{
 const [a=1,b=0,c=0,d=-1,e=0,f=viewport.height]=viewport.transform
 const point=(x:number,y:number)=>[a*x+c*y+e,b*x+d*y+f] as const
 const runs:Run[]=items.filter(i=>i.str.trim()).map(i=>{
  const [ta=1,tb=0,tc=0,td=1,x=0,y=0]=i.transform,size=Math.hypot(tc,td)||Math.hypot(ta,tb)||i.height||1
  const angle=Math.atan2(tb,ta),dx=Math.cos(angle)*i.width,dy=Math.sin(angle)*i.width
  const corners=[point(x,y),point(x+dx,y+dy),point(x-Math.sin(angle)*size,y+Math.cos(angle)*size),point(x+dx-Math.sin(angle)*size,y+dy+Math.cos(angle)*size)]
  return{text:i.str,rect:[clamp(Math.min(...corners.map(p=>p[0]))/viewport.width),clamp(Math.min(...corners.map(p=>p[1]))/viewport.height),clamp(Math.max(...corners.map(p=>p[0]))/viewport.width),clamp(Math.max(...corners.map(p=>p[1]))/viewport.height)] as PdfRect,size}
 }).filter(r=>r.rect[2]>r.rect[0]&&r.rect[3]>r.rect[1]).sort((x,y)=>x.rect[1]-y.rect[1]||x.rect[0]-y.rect[0])
 const sizes=runs.flatMap(r=>Array(Math.min(200,r.text.length)).fill(r.size) as number[]).sort((a,b)=>a-b),body=sizes[Math.floor(sizes.length/2)]??10
 // Group near baselines, including raised citation numbers, then split gutters.
 const rows:Run[][]=[]
 for(const run of runs){const row=rows.find(row=>Math.abs(row[0]!.rect[3]-run.rect[3])*viewport.height<Math.max(body*.65,run.size*.65));if(row)row.push(run);else rows.push([run])}
 const lines:Run[]=[]
 for(const row of rows){row.sort((a,b)=>a.rect[0]-b.rect[0]);let line:Run|undefined
  for(const run of row){const gap=line?(run.rect[0]-line.rect[2])*viewport.width:Infinity
   if(!line||gap>Math.max(body*2,18)){line={...run,rect:[...run.rect]};lines.push(line)}
   else{line.text+=(gap>body*.18&&!/\s$/.test(line.text)&&!/^\s/.test(run.text)?' ':'')+run.text;line.rect=union(line.rect,run.rect);line.size=Math.max(line.size,run.size)}
  }
 }
 lines.sort((a,b)=>a.rect[1]-b.rect[1]||a.rect[0]-b.rect[0])
 const isHeading=(r:Run)=>r.size>=body*1.2&&r.text.length<180
 // Repeated text starts plus a real horizontal gutter support two or three columns.
 const starts:{x:number;rows:Run[]}[]=[]
 for(const line of lines.filter(line=>line.text.length>=8&&line.rect[2]-line.rect[0]<.59)){let group=starts.find(group=>Math.abs(group.x-line.rect[0])<.07);if(!group){group={x:line.rect[0],rows:[]};starts.push(group)}group.rows.push(line)}
 let anchors:typeof starts=[]
 for(const group of starts.filter(group=>group.rows.length>=2).sort((a,b)=>b.rows.length-a.rows.length)){const candidate=[...anchors,group].sort((a,b)=>a.x-b.x);if(candidate.every((next,index)=>!index||candidate[index-1]!.rows.filter(row=>row.rect[2]<next.x+.005).length>=candidate[index-1]!.rows.length*.65))anchors=candidate;if(anchors.length===3)break}
 const columns=anchors.length>=2
 const column=(line:Run)=>{let at=0;for(let i=1;i<anchors.length;i++)if(line.rect[0]>=anchors[i]!.x-.04)at=i;return at}
 const spans=(line:Run)=>columns&&anchors.some((group,index)=>index>0&&line.rect[0]<group.x-.04&&line.rect[2]>group.x+.05)
 const ordered:Run[]=[];let band:Run[]=[]
 const flush=()=>{if(columns)band.sort((a,b)=>column(a)-column(b)||a.rect[1]-b.rect[1]);ordered.push(...band);band=[]}
 for(const line of lines){if(spans(line)){flush();ordered.push(line)}else band.push(line)}flush()
 const blocks:PdfLayoutBlock[]=[]
 for(const line of ordered){const previous=blocks.at(-1),kind=isPdfFormula(line.text)?'formula':isHeading(line)?'heading':'paragraph'
  const sameColumn=previous&&Math.abs(previous.rect[0]-line.rect[0])*viewport.width<body*2
  const gap=previous?(line.rect[1]-previous.rect[3])*viewport.height:Infinity
  if(previous&&previous.kind==='paragraph'&&kind==='paragraph'&&sameColumn&&gap>=-body*.4&&gap<body*.9){previous.text+='\n'+line.text;previous.rect=union(previous.rect,line.rect)}
  else blocks.push({id:`b${blocks.length+1}`,kind,text:line.text,rect:line.rect,fontSize:line.size})
 }
 return{inferred:true,items:items.map(i=>({...i,transform:[...i.transform]})),blocks,text:blocks.map(b=>b.text).join('\n\n')}
}
