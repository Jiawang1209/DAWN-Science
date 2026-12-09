import {PDFDocument,PDFName,PDFHexString} from 'pdf-lib'
import {mkdir,lstat,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join,relative} from 'node:path'
import {resolveInWorkspace} from './access.js'
import type {PdfAnnotation} from '../protocol/pdf-reading.js'
/** PDF.js screen origin and clockwise /Rotate, in unscaled PDF user coordinates. */
export function pdfPoint([x,y]:readonly[number,number],box:{x:number;y:number;width:number;height:number},rotation:number):[number,number]{
 const r=((rotation%360)+360)%360
 if(r===90)return[box.x+y*box.width,box.y+x*box.height]
 if(r===180)return[box.x+(1-x)*box.width,box.y+y*box.height]
 if(r===270)return[box.x+(1-y)*box.width,box.y+(1-x)*box.height]
 return[box.x+x*box.width,box.y+(1-y)*box.height]
}
export async function annotatedPdf(bytes:Uint8Array,marks:readonly PdfAnnotation[]){
 const doc=await PDFDocument.load(bytes)
 for(const mark of marks){
  const page=doc.getPages()[mark.page-1];if(!page)throw Error(`Annotation page ${mark.page} does not exist`)
  const crop=page.getCropBox(),media=page.getMediaBox(),box={x:Math.max(crop.x,media.x),y:Math.max(crop.y,media.y),width:Math.min(crop.x+crop.width,media.x+media.width)-Math.max(crop.x,media.x),height:Math.min(crop.y+crop.height,media.y+media.height)-Math.max(crop.y,media.y)}
  for(const rect of mark.rects){const [x0,y0,x1,y1]=rect,points=[[x0,y0],[x1,y0],[x0,y1],[x1,y1]].map(point=>pdfPoint(point as [number,number],box,page.getRotation().angle)),xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
   const annotation=doc.context.obj({Type:'Annot',Subtype:mark.kind==='underline'?'Underline':'Highlight',Rect:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],QuadPoints:points.flat(),C:[.12,.58,.5],CA:.3,F:4,Contents:PDFHexString.fromText(mark.quote+(mark.note?'\n\n'+mark.note:'')),T:PDFHexString.fromText('DAWN Science'),NM:PDFHexString.fromText(mark.id)})
   page.node.addAnnot(doc.context.register(annotation))
  }
 }
 return doc.save()
}
/** Host-selected fixed parent and a fresh directory; caller filenames cannot escape it. */
export async function writeReadingExports(workspace:string,files:readonly {name:string;data:string|Uint8Array}[]){
 const root=resolveInWorkspace(workspace,'.');let parent=root
 for(const component of ['outputs','literature']){parent=join(parent,component);await mkdir(parent,{recursive:true});if((await lstat(parent)).isSymbolicLink())throw Error('Reading export directory must not be a symlink');resolveInWorkspace(root,relative(root,parent))}
 const destination=await mkdtemp(join(parent,'reading-'));let completed=false
 try{for(const file of files){if(!/^[a-zA-Z0-9._-]+$/.test(file.name))throw Error('Invalid reading export filename');await writeFile(join(destination,file.name),file.data,{flag:'wx',mode:0o600})}completed=true;return files.map(file=>relative(root,join(destination,file.name)).split('\\').join('/'))}
 finally{if(!completed)await rm(destination,{recursive:true,force:true})}
}
