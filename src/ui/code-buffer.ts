import type { ChangeSet, EditorState } from '@codemirror/state'

/** Offsets agree for LF. Preserve CodeMirror's own serialization when separators differ. */
export function updateBuffer(previous: string, changes: ChangeSet, state: EditorState) {
  if (state.lineBreak !== '\n' || previous.length !== changes.length || previous.length < 32768) return state.sliceDoc()
  const chunks: string[] = []
  let pos = 0
  changes.iterChanges((from, to, _a, _b, inserted) => {
    chunks.push(previous.slice(pos, from), inserted.toString())
    pos = to
  })
  chunks.push(previous.slice(pos))
  return chunks.join('')
}

export function selectionContext(state: EditorState, from: number, to: number) {
  return {
    prefix: state.sliceDoc(Math.max(0, from - 4000), from),
    selected: state.sliceDoc(from, to),
    suffix: state.sliceDoc(to, to + 4000),
    clipped: from > 4000 || state.doc.length - to > 4000,
  }
}

import {outline} from './code-navigation.js'
export function relatedDefinitions(state: EditorState,from:number,to:number,language:string){
 if(state.doc.length>150000)return []
 try{
 const names=new Set(state.sliceDoc(from,to).match(/[\p{L}_][\p{L}_\d.]*/gu))
 const line=state.doc.lineAt(from).number
 return outline(state,language).filter(s=>s.kind!=='section'&&(names.has(s.name)||s.line<=line&&line<=s.end))
 .filter(s=>Math.abs(state.doc.line(s.line).from-from)>4000||state.doc.line(s.line).from>to+4000)
 .slice(0,6).map(s=>state.doc.line(s.line).text.slice(0,300))
 }catch{return []}
}
