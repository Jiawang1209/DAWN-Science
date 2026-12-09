/** Isolated software acceptance: echo only links from the actual pdf_read result. */
export function pdfReadingScenario(){
 const text=value=>typeof value==='string'?value:Array.isArray(value)?value.map(item=>item.text??'').join('\n'):''
 const turn=body=>{
  const messages=body.messages??[],system=text(messages.find(message=>message.role==='system'||message.role==='developer')?.content)
  if(system.includes('为用户建议下一句'))return
  const index=messages.findLastIndex(message=>message.role==='user')
  if(!text(messages[index]?.content).includes('PDF工具来源验收'))return
  const current=messages.slice(index+1),calls=current.flatMap(message=>message.tool_calls??[])
  const read=calls.find(call=>call.function?.name==='pdf_read')
  const result=read&&current.find(message=>message.role==='tool'&&message.tool_call_id===read.id)
  return{read,result}
 }
 return{
  toolCall(body){const state=turn(body);if(state&&!state.read)return{toolName:'pdf_read',args:{file_path:'papers/tool-source (draft.pdf',start_page:2,end_page:2},say:'读取合成论文的第 2 个物理页，来源由实际工具返回。'}},
  reply(body){
   const state=turn(body);if(!state)return
   if(!state.result)return'等待 PDF 工具实际读取。'
   const links=text(state.result.content).match(/\[PDF p\.\d+\]\(#dawn-pdf=[^\s)]+\)/g)??[]
   if(!links.length)return'实际 PDF 读取未返回可点击来源，不编造来源。'
   return'已读取合成材料的实际物理页。来源：\n\n'+links.join('\n\n')+'\n\n确定性夹具仅验证读取和定位链路，不证明真实模型的科学判断质量。'
  },
 }
}
