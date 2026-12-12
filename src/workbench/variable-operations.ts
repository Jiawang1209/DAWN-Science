import type { WorkbenchBackend } from './server.js'
import type { WorkbenchBackendOptions } from './backend.js'

export function variableReader({sessions,kernels}: Pick<WorkbenchBackendOptions,'sessions'|'kernels'>): WorkbenchBackend['listVariables'] {
  return async ({ sessionId, language, editor,sample,sampleOffset,sampleColumn }) => {
    type 变量答复 = { supported: false; reason: string } | { supported: true; variables: unknown[] } | undefined
    const v = sample?undefined:(await sessions.variables(sessionId)) as 变量答复
    if (v) return v as never
    /**
     * 不是内核会话——那看它是不是**挂了内核的普通对话**（笔记本，2026-08-26）。
     * `language` 缺省取第一台（协议里写明的约定，不是随便选一台）；指名了一台没起过的，
     * 要说清是「这台没起」而不是「这个会话没内核」——两句话让人做的事不一样。
     */
    const 列 = kernels?.列(sessionId) ?? []
    if (列.length) {
      const lang = language ?? 列[0]!
      if (!列.includes(lang)) {
        return { supported: false as const, reason: `这段对话没起过 ${lang} 内核，看不到它的变量` }
      }
      const kv = (sample && sampleColumn
        ? await kernels!.变量(sessionId, lang, editor, sample, sampleOffset ?? 0, sampleColumn)
        : sample && sampleOffset
        ? await kernels!.变量(sessionId, lang, editor, sample, sampleOffset)
        : await kernels!.变量(sessionId, lang, editor,...(sample?[sample] as const:[] as const))) as 变量答复
      if (kv) return kv as never
      return { supported: false as const, reason: `${lang} 内核的运行时不支持列变量` }
    }
    // 不是内核会话，也没挂过内核，或会话不在。**如实说，不返回空列表**
    return { supported: false as const, reason: "这个会话没有内核，看不到变量" }
  }
}
