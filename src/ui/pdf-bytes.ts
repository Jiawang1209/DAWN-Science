/** Decode directly to binary, without materializing an array of characters. */
export function decodePdfBytes(base64:string):Uint8Array<ArrayBuffer>{
 const binary=Uint8Array as typeof Uint8Array&{fromBase64?:(value:string)=>Uint8Array<ArrayBuffer>}
 if(binary.fromBase64)return binary.fromBase64(base64)

 // Older runtimes use bounded temporary strings; chunk boundaries are complete
 // base64 quartets so padding is interpreted only in the final chunk.
 const input=/[ \t\r\n\f]/.test(base64)?base64.replace(/[ \t\r\n\f]/g,''):base64
 const padding=input.endsWith('==')?2:input.endsWith('=')?1:0
 const bytes=new Uint8Array(Math.max(0,Math.floor(input.length*3/4)-padding))
 let offset=0
 for(let start=0;start<input.length;start+=65536){
  const chunk=atob(input.slice(start,start+65536))
  for(let index=0;index<chunk.length;index++)bytes[offset++]=chunk.charCodeAt(index)
 }
 if(offset!==bytes.length)throw new Error('Invalid base64 data')
 return bytes
}
