/** Run with DEEPSEEK_API_KEY and tsx scripts/benchmark-deepseek-latency.ts --live.
 * Synthetic data only. No user workspace, tool implementations or conversation history.
 */
import {getBuiltinModel} from '@earendil-works/pi-ai/providers/all'
import {streamSimple} from '@earendil-works/pi-ai/compat'
import {Type,normalizeContext} from '@earendil-works/pi-ai'
import {quickRequest} from '../src/runtime/response-latency.js'

const prompts = [
  ['我想让应用只访问白名单内的目录，限制其他目录的读取。','是的，所以我设置这个白名单限制，你觉得可以吗？'],
  ['我想先给同事看一页摘要，再根据反馈补充说明。','你觉得这个做法合理吗？'],
  ['我准备把组会时间从一小时缩短到半小时，留下十分钟讨论。','你觉得这样可以吗？'],
]
const tools = Array.from({length:90}, (_,i) => ({
  name:'demo_catalog_'+i,
  description:'Read a synthetic catalog entry for collection '+i+'. ' +
    'Use this only when explicitly asked to access the sample catalog. '.repeat(10),
  parameters:Type.Object({entry:Type.String({description:'Synthetic catalog identifier'}),limit:Type.Optional(Type.Number())}),
}))
export async function run(apiKey:string) {
  const model = getBuiltinModel('deepseek','deepseek-flash')
  if (!model || model.baseUrl !== 'https://api.deepseek.com') throw Error('Unexpected model')
  for (let round=0; round<2; round++) for (const [i,[context,question]] of prompts.entries()) {
    for (const quick of (i+round)%2 ? [true,false] : [false,true]) {
      const start=performance.now(), ms=()=>Math.round(performance.now()-start)
      let prepareMs, headersMs, firstThinkingMs, firstTextMs, bytes, count, status
      const contextForTrial=normalizeContext({messages:[
        {role:'system',content:'用中文简短回答，不超过100字。背景信息：'+context,toolsAdded:tools,timestamp:Date.now()},
        {role:'user',content:question!,timestamp:Date.now()},
      ]})
      const opts={reasoning:'high' as const}
      const candidate=quick ? quickRequest(model,contextForTrial,opts) : undefined
      const stream=streamSimple(model,candidate?.context ?? contextForTrial,{
        ...(candidate?.options ?? opts),apiKey,maxTokens:2048,signal:AbortSignal.timeout(60000),maxRetries:0,
        onPayload(raw) {
          const sent = raw as {tools?:unknown[],thinking?:{type:string}}
          count=sent.tools?.length??0
          if (count!==(quick?0:90) || sent.thinking?.type!==(quick?'disabled':'enabled')) throw Error('Unexpected payload')
          bytes=Buffer.byteLength(JSON.stringify(sent))
          prepareMs=ms()
          return sent
        },
        onResponse(r) {headersMs=ms();status=r.status},
      })
      for await (const event of stream) {
        if (event.type==='thinking_delta' && event.delta) firstThinkingMs??=ms()
        if (event.type==='text_delta' && event.delta) firstTextMs??=ms()
      }
      const r=await stream.result()
      console.log(JSON.stringify({round,i,quick,count,bytes,prepareMs,headersMs,firstThinkingMs,firstTextMs,totalMs:ms(),status,
        stop:r.stopReason,input:r.usage.input+r.usage.cacheRead,cached:r.usage.cacheRead,output:r.usage.output,
        answer:r.content.filter(b=>b.type==='text').map(b=>b.text).join('')}))
      if (r.stopReason!=='stop' || firstTextMs===undefined) throw Error('Incomplete trial')
    }
  }
}
if (process.argv[2]==='--live' && process.env.DEEPSEEK_API_KEY) await run(process.env.DEEPSEEK_API_KEY)
