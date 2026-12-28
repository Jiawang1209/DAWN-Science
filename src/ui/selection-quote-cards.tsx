import type {SelectionQuote} from '../protocol/selection-quotes.js'
import {Button} from './primitives.js'
import {t,tf} from './i18n/index.js'
import {requestSelectionQuoteSource} from './state/selection-quotes.js'
import {useJumpDockSource} from './pdf-reading-context.js'
import {fail} from './state/sync.js'
// The card already names the paper and page. Show the passage rather than
// its generated citation link, leaving the outgoing evidence untouched.
function previewText(quote: SelectionQuote) {
  const key = quote.source.literature?.dockKey
  if (!key) return quote.text
  const marker = '](#dawn-ref-' + key + ')'
  const at = quote.text.indexOf(marker)
  if (at < 0) return quote.text
  return quote.text.slice(at + marker.length).trimStart() || quote.text
}

export function SelectionQuoteCards({quotes,onRemove,disabled=false}:{quotes:readonly SelectionQuote[];onRemove:(id:string)=>void;disabled?:boolean|undefined}){
  const jump=useJumpDockSource()
  if(!quotes.length)return null
  return <div className="selection-quote-cards" aria-label={t("待发引用")}>{quotes.map((quote,index)=><div className="selection-quote-card" key={quote.id}>
    <Button variant="ghost" size="inline" className="selection-quote-source" onClick={()=>quote.source.literature?.dockKey?void jump(quote.source.literature.dockKey).catch(fail):requestSelectionQuoteSource(quote)} aria-label={tf("查看引用来源 {0}",index+1)}>{quote.source.label}</Button>
    <Button variant="ghost" size="icon" disabled={disabled} aria-label={tf("移除引用 {0}",index+1)} onClick={()=>onRemove(quote.id)}>×</Button>
    <div className="selection-quote-preview" title={quote.text}>{previewText(quote)}</div>
  </div>)}</div>
}
