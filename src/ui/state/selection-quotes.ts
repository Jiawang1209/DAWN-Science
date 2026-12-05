import {atom} from 'nanostores'
import {SelectionQuoteSchema,type SelectionQuote} from '../../protocol/selection-quotes.js'
import {t} from '../i18n/index.js'
export const $selectionQuotes=atom<Readonly<Record<string,readonly SelectionQuote[]>>>({})
type SelectionQuoteJump={quote:SelectionQuote;sequence:number}
export const $selectionQuoteJump=atom<SelectionQuoteJump|undefined>(undefined)
let handledSources=new WeakSet<SelectionQuoteJump>()
export function selectionQuoteSourceHandled(jump:SelectionQuoteJump|undefined){return !!jump&&handledSources.has(jump)}
/** Acknowledge without changing the atom, so an in-flight App route keeps ownership. */
export function acknowledgeSelectionQuoteSource(jump:SelectionQuoteJump|undefined){if(jump)handledSources.add(jump)}
const reserved=new Map<string,SelectionQuote[]>()
const same=(a:SelectionQuote,b:SelectionQuote)=>a.text===b.text&&JSON.stringify(a.source)===JSON.stringify(b.source)
export function addSelectionQuote(sessionId:string,quote:SelectionQuote){
  if(quote.text.length>20000)throw Error(t("选中文字超过 20000 字符，请缩小范围"))
  const value=SelectionQuoteSchema.parse(quote),current=$selectionQuotes.get()[sessionId]??[],sending=reserved.get(sessionId)??[]
  if([...current,...sending].some(x=>same(x,value)))return
  if(current.length+sending.length>=5)throw Error(t("最多保留 5 条引用，请先移除或发送"))
  $selectionQuotes.set({...$selectionQuotes.get(),[sessionId]:[...current,value]})
}
export function removeSelectionQuote(sessionId:string,id:string){$selectionQuotes.set({...$selectionQuotes.get(),[sessionId]:($selectionQuotes.get()[sessionId]??[]).filter(q=>q.id!==id)})}
export function takeSelectionQuotes(sessionId:string){
  const snapshot=[...($selectionQuotes.get()[sessionId]??[])]
  reserved.set(sessionId,[...(reserved.get(sessionId)??[]),...snapshot]);$selectionQuotes.set({...$selectionQuotes.get(),[sessionId]:[]})
  return snapshot
}
export function finishSelectionQuotes(sessionId:string,quotes:readonly SelectionQuote[]){
  const ids=new Set(quotes.map(q=>q.id)),left=(reserved.get(sessionId)??[]).filter(q=>!ids.has(q.id))
  if(left.length)reserved.set(sessionId,left);else reserved.delete(sessionId)
}
export function restoreSelectionQuotes(sessionId:string,quotes:readonly SelectionQuote[]){
  finishSelectionQuotes(sessionId,quotes)
  const merged=[...quotes]
  for(const q of $selectionQuotes.get()[sessionId]??[])if(!merged.some(x=>same(x,q)))merged.push(q)
  $selectionQuotes.set({...$selectionQuotes.get(),[sessionId]:merged})
}
export function requestSelectionQuoteSource(quote:SelectionQuote){$selectionQuoteJump.set({quote,sequence:Date.now()+Math.random()})}
export function resetSelectionQuotes(){$selectionQuotes.set({});$selectionQuoteJump.set(undefined);handledSources=new WeakSet();reserved.clear()}
