import { truncateToWidth, visibleWidth } from '@earendil-works/pi-tui'
import type { SessionUsage, UsageField } from '../runtime/session-usage.js'
import { formatTokens } from '../format/tokens.js'
import { plain } from './presentation.js'
import type { ContextUsage } from '../runtime/types.js'

export type CliUsage = SessionUsage & { context?: ContextUsage }

export function usageLines(usage: CliUsage, width: number, fallbackModel?: string, contextSlot?: string, permission?: string, planning?: string): string[] {
  const number = (field: UsageField) => usage[field] === undefined ? '未提供'
    : usage.partial?.includes(field) && usage[field] === 0 ? '未确认'
    : (usage.partial?.includes(field) ? '≥' : '') + formatTokens(usage[field])
  const hit = usage.input !== undefined && usage.cacheRead !== undefined
    && !usage.partial?.includes('input') && !usage.partial?.includes('cacheRead') && usage.input + usage.cacheRead > 0
    ? Math.round(100 * usage.cacheRead / (usage.input + usage.cacheRead)) + '%' : '未提供'
  const lines: string[] = []
  const duration = (ms: number) => ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} m ${Math.round(ms % 60000 / 1000)} s`
  const tools = usage.tools ? `工具 ${usage.tools} 次 ${usage.toolMs === undefined ? '耗时未提供' : (usage.toolMsPartial ? '≥' : '') + duration(usage.toolMs)}` : undefined
  const context = usage.context, limit = context?.contextWindow
  const used = context?.afterCompaction ? '已压缩' : context?.usedTokens === undefined ? '未采集' : (context.estimated ? '约' : '') + formatTokens(context.usedTokens)
  const percent = !context?.afterCompaction && context?.usedTokens !== undefined && limit
    ? `（${context.usedTokens / limit < 0.01 ? '<1' : Math.round(100 * context.usedTokens / limit)}%）` : ''
  const contextText = '上下文 ' + used + (limit ? ' / ' + formatTokens(limit) : context?.usedTokens !== undefined && !context.afterCompaction ? ' / 上限未知' : '') + percent
  const statistics=['输入 '+number('input'),'输出 '+number('output'),'缓存 '+number('cacheRead'),'命中 '+hit,contextSlot??contextText]
  const turns = usage.turns === undefined ? '会话累计' : `${usage.turns} 轮`
  const present = (part: string | undefined): part is string => !!part
  const model = plain(context?.model || fallbackModel || '模型未提供')
  const full = [model, permission, planning, turns, tools, ...statistics].filter(present)
  // The desktop repeats model and permissions in the header. Drop redundant
  // fields first, then duration, before giving up counts to keep tokens visible.
  const fits = (parts: string[]) => visibleWidth(parts.join(' · ')) <= width
  let parts = full
  if (contextSlot !== undefined && !fits(full)) {
    const shortTools = usage.tools ? `工具 ${usage.tools} 次` : undefined
    const compact = [planning, ...statistics].filter(present)
    const candidates = [
      [permission, planning, turns, shortTools, ...statistics],
      [planning, turns, tools, ...statistics],
      [planning, turns, shortTools, ...statistics],
      [planning, turns, ...statistics],
    ]
    parts = candidates.map(fields => fields.filter(present)).find(fits) ?? compact
  }
  for (const part of parts) {
    if (!part) continue
    const last = lines.at(-1)
    if (last && visibleWidth(last + ' · ' + part) <= width) lines[lines.length - 1] = last + ' · ' + part
    else lines.push(truncateToWidth(part, width, ''))
  }
  return lines.map(line => ' '.repeat(Math.max(0, Math.floor((width - visibleWidth(line)) / 2))) + line)
}
