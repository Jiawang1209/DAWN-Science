import {workerData,parentPort} from 'node:worker_threads'
import {readFileSync} from 'node:fs'
import {readZotero} from '../literature/zotero-import.js'
import {parseBibliography} from '../literature/bibliography.js'
try{const entries=workerData.sqlite?readZotero(workerData.path):parseBibliography(readFileSync(workerData.path,'utf8'),workerData.path);if(Buffer.byteLength(JSON.stringify(entries))>8_000_000)throw Error('题录解析结果超过 8 MB，请分批导入');parentPort!.postMessage({entries})}catch(error){parentPort!.postMessage({error:String(error instanceof Error?error.message:error)})}
