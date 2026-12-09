/** Only returns links delivered by a real local-reading tool result. */
export function localReadingMockReply(body){
 const text=value=>typeof value==='string'?value:(value??[]).map(block=>block.text??'').join('\n'),messages=body.messages??[],start=messages.findLastIndex(message=>message.role==='user')
 if(!text(messages[start]?.content).includes('本地阅读证据验收'))return undefined
 const current=messages.slice(start+1),calls=current.flatMap(message=>message.tool_calls??[]),result=current.findLast(message=>message.role==='tool'&&(message.name??calls.find(call=>call.id===message.tool_call_id)?.function?.name)==='literature_search_local')
 if(!result)return undefined
 let data;try{data=JSON.parse(text(result.content))}catch{return '本地检索结果无法读取。'}
 if(data.error)return '本地检索失败：'+data.error
 return data.hits?.length?'已读取当前项目实际收藏的全文证据：\n\n'+data.hits.map(hit=>`${hit.text}\n\n[PDF p.${hit.page}](${hit.url})`).join('\n\n'):'已收藏文献中没有可用的当前版本证据。'
}
