import {PdfLocationSchema,type PdfLocation} from '../protocol/pdf-reading.js'

/** Normalize typography, never erase decimal points, signs, operators or units. */
export function pdfText(text:string){return text.normalize('NFKC').replace(/\u00ad/g,'').replace(/\s+/g,' ').trim()}
export function matchPdfQuote(text:string,quote:string):{state:'found'|'partial'|'missing';start:number;length:number}{
 const haystack=pdfText(text),needle=pdfText(quote)
 if(!needle)return{state:'missing',start:-1,length:0}
 const at=haystack.indexOf(needle)
 if(at>=0)return{state:'found',start:at,length:needle.length}
 let shared=0,start=-1
 let low=20,high=needle.length-1
 while(low<=high){const length=Math.floor((low+high)/2),at=haystack.indexOf(needle.slice(0,length));if(at>=0){shared=length;start=at;low=length+1}else high=length-1}
 return shared>=20&&shared/needle.length>=.35?{state:'partial',start,length:shared}:{state:'missing',start:-1,length:0}
}
export function pageLayout(count:number,defaultHeight:number,heights:ReadonlyMap<number,number>,gap=12){
 const offsets:number[]=[],sizes:number[]=[];let total=0
 for(let index=0;index<count;index++){offsets.push(total);const height=heights.get(index+1)??defaultHeight;sizes.push(height);total+=height+gap}
 return{offsets,sizes,total:Math.max(0,total-gap)}
}
export function visiblePages(layout:ReturnType<typeof pageLayout>,top:number,height:number,overscan=1){
 const n=layout.offsets.length;if(!n)return{start:0,end:-1}
 let low=0,high=n-1
 while(low<high){const mid=Math.ceil((low+high)/2);if(layout.offsets[mid]!<=top)low=mid;else high=mid-1}
 const start=Math.max(0,low-overscan);let end=low
 while(end+1<n&&layout.offsets[end+1]!<top+height&&end-start<5)end++
 return{start,end:Math.min(n-1,Math.min(start+6,end+overscan))}
}
export class BoundedCache<K,V>{
 private values=new Map<K,{value:V;weight:number}>()
 private used=0
 constructor(private limit:number,private byteLimit=Infinity,private weight:(value:V)=>number=()=>1){if(limit<1||byteLimit<1)throw Error('Cache limits must be positive')}
 get size(){return this.values.size}
 get bytes(){return this.used}
 get(key:K):V|undefined{const entry=this.values.get(key);if(entry){this.values.delete(key);this.values.set(key,entry)}return entry?.value}
 set(key:K,value:V){
  const previous=this.values.get(key);if(previous){this.used-=previous.weight;this.values.delete(key)}
  const weight=this.weight(value)
  if(!Number.isFinite(weight)||weight<0||weight>this.byteLimit)return
  this.values.set(key,{value,weight});this.used+=weight
  while(this.values.size>this.limit||this.used>this.byteLimit){const first=this.values.keys().next().value!,entry=this.values.get(first)!;this.used-=entry.weight;this.values.delete(first)}
 }
 clear(){this.values.clear();this.used=0}
}
export {pdfReferenceUrl} from '../protocol/pdf-reading.js'
export function parsePdfReference(url:string|undefined):PdfLocation|undefined{
 const prefix=url?.startsWith('#dawn-pdf=')?'#dawn-pdf=':url?.startsWith('dawn-pdf:')?'dawn-pdf:':undefined
 if(!url||!prefix||url.length>260_000)return
 try{const result=PdfLocationSchema.safeParse(JSON.parse(decodeURIComponent(url.slice(prefix.length))));return result.success?result.data:undefined}catch{return}
}
