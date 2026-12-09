/** Fit by actual glyph measurements; preserve an explicit overflow instead of truncating the only copy. */
export function fitTranslation(text:string,width:number,height:number,sourceSize:number,measure:(text:string,size:number)=>number){
 const lines=(size:number)=>{let count=1,line='';for(const char of text){if(char==='\n'){count++;line='';continue}if(line&&measure(line+char,size)>width){count++;line=char}else line+=char}return count}
 const maximum=Math.max(8,sourceSize);let size=maximum;while(size>8&&lines(size)*size*1.35>height)size-=.5;return{size,overflow:lines(size)*size*1.35>height}
}
