type Outline={title:string;dest:unknown;items:Outline[]}
type NavigationDocument={numPages:number;getOutline:()=>Promise<Outline[]|null>;getDestination:(name:string)=>Promise<unknown[]|null>;getPageIndex:(ref:any)=>Promise<number>;getPage?:(n:number)=>Promise<{getViewport:(options:{scale:number})=>{height:number;convertToViewportPoint:(x:number,y:number)=>number[]}}>}
export type PdfHeading={title:string;page:number;level:number;top?:number}
/** File-owned bookmarks take priority; malformed trees never cause unbounded traversal. */
export async function readPdfBookmarks(doc:NavigationDocument,signal?:AbortSignal):Promise<PdfHeading[]>{
 signal?.throwIfAborted();const roots=await doc.getOutline(),headings:PdfHeading[]=[],seen=new Set<Outline>();let visited=0
 const walk=async(items:Outline[],level:number)=>{for(const item of items){
  signal?.throwIfAborted();if(++visited>1500||headings.length>=500)return
  if(seen.has(item)||level>6)continue;seen.add(item)
  try{const dest=typeof item.dest==='string'?await doc.getDestination(item.dest):item.dest
   if(Array.isArray(dest)&&dest.length){const index=typeof dest[0]==='number'?dest[0]:await doc.getPageIndex(dest[0]);if(Number.isInteger(index)&&index>=0&&index<doc.numPages&&item.title.trim()){
    const kind=(dest[1] as {name?:string}|undefined)?.name,y=kind==='XYZ'?dest[3]:kind==='FitH'||kind==='FitBH'?dest[2]:undefined;let top:number|undefined
    if(typeof y==='number'&&doc.getPage){const proxy=await doc.getPage(index+1),view=proxy.getViewport({scale:1});top=Math.max(0,Math.min(1,view.convertToViewportPoint(0,y)[1]!/view.height))}
    headings.push({title:item.title.slice(0,180),page:index+1,level,...(top===undefined?{}:{top})})
   }}
  }catch(error){if(signal?.aborted)throw error}
  if(Array.isArray(item.items))await walk(item.items,level+1)
 }}
 await walk(roots??[],1);signal?.throwIfAborted();return headings
}
export class PdfNavigationHistory{
 private pages:number[]=[];private offsets:number[]=[];private at=-1
 visit(page:number,offset=0){if(this.pages[this.at]===page&&Math.abs(this.offset-offset)<.001)return;this.pages.splice(this.at+1);this.offsets.splice(this.at+1);this.pages.push(page);this.offsets.push(offset);if(this.pages.length>100){this.pages.shift();this.offsets.shift()}this.at=this.pages.length-1}
 updateCurrent(page:number,offset:number){if(this.pages[this.at]===page)this.offsets[this.at]=offset;else this.visit(page,offset)}
 get offset(){return this.offsets[this.at]??0}
 back(){return this.at>0?this.pages[--this.at]:undefined}
 forward(){return this.at+1<this.pages.length?this.pages[++this.at]:undefined}
 get canBack(){return this.at>0}get canForward(){return this.at+1<this.pages.length}
}
