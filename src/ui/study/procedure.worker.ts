import { extractProcedure, type ProcedurePaper } from './procedure.js'

self.onmessage = ({ data }: MessageEvent<ProcedurePaper>) => {
  try {
    self.postMessage(extractProcedure(data))
  } catch {
    self.postMessage(null)
  }
}
