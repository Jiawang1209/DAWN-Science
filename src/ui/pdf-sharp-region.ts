type Box={left:number;top:number;width:number;height:number}
/** Extra pixels belong to what is visible, rather than to an entire enlarged page. */
export function sharpPdfRegion(page:Box,view:Box,dpr:number){
 const left=Math.max(page.left,view.left),top=Math.max(page.top,view.top),right=Math.min(page.left+page.width,view.left+view.width),bottom=Math.min(page.top+page.height,view.top+view.height),width=right-left,height=bottom-top
 if(width<1||height<1)return undefined
 const ratio=Math.min(2,Math.max(1,dpr),Math.sqrt(2_000_000/(width*height)))
 return{x:left-page.left,y:top-page.top,width,height,ratio,pixelsX:Math.max(1,Math.floor(width*ratio)),pixelsY:Math.max(1,Math.floor(height*ratio))}
}
const owners=new WeakMap<object,Set<string>>()
export function reserveSharpPdf(doc:object,id:string){const active=owners.get(doc)??new Set<string>();owners.set(doc,active);if(active.size>=2&&!active.has(id))return false;active.add(id);return true}
export function releaseSharpPdf(doc:object,id:string){owners.get(doc)?.delete(id)}
