import type {Terminal} from '@xterm/xterm'
/** Prefer the captured buffer position over a potentially repeated text match. */
export function locateTerminalQuote(term:Terminal,itemId:string|undefined,text:string):boolean{
  const position=/^row:(\d+):(\d+)$/.exec(itemId??'')
  if(!position)return false
  const row=Number(position[1]),col=Number(position[2])
  if(!Number.isSafeInteger(row)||col>=term.cols)return false
  const line=term.buffer.active.getLine(row)
  if(!line?.translateToString(false,col).startsWith(text))return false
  let end=col,matched=''
  while(end<term.cols&&matched.length<text.length){const cell=line.getCell(end);matched+=cell?.getChars()??'';end+=Math.max(1,cell?.getWidth()??1)}
  term.scrollToLine(row);term.select(col,row,Math.max(1,end-col))
  return true
}
