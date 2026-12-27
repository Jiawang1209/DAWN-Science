import {atom} from 'nanostores'
import {SelectionQuoteSchema,type SelectionQuote} from '../../protocol/selection-quotes.js'
import {t} from '../i18n/index.js'
import {draftOf,setDraft,退回输入框,$退回的图,type 退回的图} from './view.js'
export const $selectionQuotes=atom<Readonly<Record<string,readonly SelectionQuote[]>>>({})
type SelectionQuoteJump={quote:SelectionQuote;sequence:number}
export const $selectionQuoteJump=atom<SelectionQuoteJump|undefined>(undefined)
let handledSources=new WeakSet<SelectionQuoteJump>()
export function selectionQuoteSourceHandled(jump:SelectionQuoteJump|undefined){return !!jump&&handledSources.has(jump)}
/** Acknowledge without changing the atom, so an in-flight App route keeps ownership. */
export function acknowledgeSelectionQuoteSource(jump:SelectionQuoteJump|undefined){if(jump)handledSources.add(jump)}
// Only study images are deduplicated. The weak marker never travels in
// outgoing messages or keeps old image buffers alive after a draft closes.
const studyImages = new WeakSet<退回的图>()
export function duplicateStudyImage(image: 退回的图, current: readonly 退回的图[]) {
  return studyImages.has(image) && image.from === 'bytes' &&
    current.some(x => x.from === 'bytes' && x.mimeType === image.mimeType && x.data === image.data)
}
const reserved=new Map<string,SelectionQuote[]>()
const same=(a:SelectionQuote,b:SelectionQuote)=>a.text===b.text&&JSON.stringify(a.source)===JSON.stringify(b.source)
export function addSelectionQuote(sessionId:string,quote:SelectionQuote){
  if(quote.text.length>20000)throw Error(t("选中文字超过 20000 字符，请缩小范围"))
  const value=SelectionQuoteSchema.parse(quote),current=$selectionQuotes.get()[sessionId]??[],sending=reserved.get(sessionId)??[]
  if([...current,...sending].some(x=>same(x,value)))return
  if(current.length+sending.length>=5)throw Error(t("最多保留 5 条引用，请先移除或发送"))
  $selectionQuotes.set({...$selectionQuotes.get(),[sessionId]:[...current,value]})
}
/** Validate and reserve the source before appending, so a full quote list
 * cannot leave a question without its source or overwrite an existing draft. */
export function stageSelectionQuestion(sessionId:string,quote:SelectionQuote,question?:string,image?:{data:string;mimeType:string}){
  if(question&&question.length>10000)throw Error(t("请将选段问题限制在 10000 字符以内"))
  if(image&&(!/^[A-Za-z0-9+/]+=*$/.test(image.data)||image.data.length>6_000_000||image.mimeType!=='image/png'))throw Error(t("截图超出限制，请缩小区域"))
  const pending=$退回的图.get()[sessionId]??[]
  const attachment=image?{from:"bytes" as const,...image}:undefined
  if(attachment&&quote.source.kind==='literature'){
    if(reserved.get(sessionId)?.some(row=>same(row,quote)))return
    studyImages.add(attachment)
  }
  const append=attachment&&!duplicateStudyImage(attachment,pending)
  if(append&&pending.length>=5)throw Error(t("图片草稿已满，请先发送或移除图片"))
  const text=question?.trim()
  addSelectionQuote(sessionId,quote)
  if(append)退回输入框(sessionId,[{text:"",images:[attachment]}])
  if(text){const previous=draftOf(sessionId);setDraft(sessionId,previous?`${previous}\n\n${text}`:text)}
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
