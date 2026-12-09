import {useState} from 'react'
import type {PdfAnnotation} from '../protocol/pdf-reading.js'
import {Button} from './primitives.js'
import {t,tf} from './i18n/index.js'

export function PdfAnnotations({annotations,onChange,onJump,disabled}:{annotations:readonly PdfAnnotation[];onChange:(marks:PdfAnnotation[])=>void;onJump:(page:number,quote:string)=>void;disabled:boolean}){
 return <aside className="pdf-annotations" aria-label={t("PDF 标注列表")}>
  <p className="hint">{tf("共 {0} 条标注，原 PDF 保持不变",annotations.length)}</p>
  {!annotations.length?<p className="hint">{t("选中原文后，可高亮或划线并添加笔记")}</p>:null}
  {annotations.map(mark=><PdfAnnotationNote key={mark.id} mark={mark} disabled={disabled} onJump={()=>onJump(mark.page,mark.quote)} onSave={note=>onChange(annotations.map(value=>value.id===mark.id?{...value,note}:value))} onDelete={()=>onChange(annotations.filter(value=>value.id!==mark.id))}/>)}
 </aside>
}
function PdfAnnotationNote({mark,disabled,onJump,onSave,onDelete}:{mark:PdfAnnotation;disabled:boolean;onJump:()=>void;onSave:(note:string)=>void;onDelete:()=>void}){
 const [note,setNote]=useState(mark.note)
 return <article className="pdf-annotation-note">
  <div className="pdf-note-actions"><Button variant="ghost" size="sm" onClick={onJump}>{tf("第 {0} 页",mark.page)}</Button><span className="hint">{mark.kind==='highlight'?t("高亮"):t("划线")}</span><Button variant="ghost" size="sm" disabled={disabled} aria-label={tf("删除阅读标注：第 {0} 页",mark.page)} onClick={onDelete}>{t("删除")}</Button></div>
  <blockquote>{mark.quote}</blockquote>
  <textarea className="control" aria-label={tf("第 {0} 页的阅读笔记",mark.page)} value={note} maxLength={10000} onChange={event=>setNote(event.currentTarget.value)} disabled={disabled}/>
  <Button variant="outline" size="sm" disabled={disabled||note===mark.note} aria-label={tf("保存阅读笔记：第 {0} 页",mark.page)} onClick={()=>onSave(note)}>{t("保存")}</Button>
 </article>
}
