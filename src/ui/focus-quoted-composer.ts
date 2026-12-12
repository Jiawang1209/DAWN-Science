/** A composer can be mounted before it is focusable (snapshot/loading/inert).
 * Keep navigation ownership and stop immediately for a newer user action. */
export function focusQuotedComposer(selector:string,sessionId:string,current:()=>boolean,caret?:number){
 let disposed=false,frame=0,attempts=30
 const stop=()=>{if(disposed)return;disposed=true;cancelAnimationFrame(frame);document.removeEventListener('pointerdown',stop,true);document.removeEventListener('keydown',stop,true)}
 document.addEventListener('pointerdown',stop,true);document.addEventListener('keydown',stop,true)
 const focus=()=>{
  if(disposed||!current()){stop();return}
  const input=document.querySelector<HTMLTextAreaElement>(selector)
  if(input&&!input.disabled&&!input.closest('[inert]')&&input.getClientRects().length&&input.closest('.conversation')?.getAttribute('data-quote-session-id')===sessionId){
   // An intervening paste, text selection or keyboard focus owns the caret.
   if(caret!==undefined && document.activeElement===input){stop();return}
   input.focus()
   if(document.activeElement===input){
    if(caret!==undefined){
     input.setSelectionRange(caret,caret)
     if(!caret)input.scrollTop=0
    }
    stop();return
   }
  }
  if(--attempts>0)frame=requestAnimationFrame(focus);else stop()
 }
 // Editor requests start typing immediately after the menu closes. Let React
 // commit the draft, but do not wait for a repaint before moving the caret.
 if(caret!==undefined)queueMicrotask(focus)
 else frame=requestAnimationFrame(focus)
 return stop
}
