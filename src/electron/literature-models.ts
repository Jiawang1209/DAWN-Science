import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { LiteratureModel, LiteratureModels } from '../protocol/literature-window.js'

const identifier = z.string().min(1).max(1024).refine(s => s === s.trim() && !/[\u0000-\u001f]/.test(s))
const modelSchema = z.object({ provider: identifier, model: identifier }).strict()
type Directory = {
  providers: { providerId: string; name?: string | undefined; available?: string[] | undefined; models: string[] }[]
  agents: { kind: string; provider?: string | undefined; model?: string | undefined; agentId: string }[]
}

export function modelLabel(item: LiteratureModel | null) {
  return item ? item.provider + '/' + item.model : ''
}

function same(a: LiteratureModel, b: LiteratureModel) {
  return a.model === b.model && a.provider === b.provider
}

/** Resolve only the provider/model pairs the workbench offers. No credentials,
 * full provider records, local paths or session IDs are returned to the reader. */
export function literatureModels(
  directory: Directory,
  sessionId: string | null,
  live: LiteratureModel | undefined,
  saved: string | undefined,
  generation: number,
  choice?: unknown,
): LiteratureModels {
  const choices: LiteratureModel[] = []
  const names = new Map<string, string>()
  const seen = new Set<string>()
  for (const { providerId: provider, name, available, models } of directory.providers) {
    for (const model of available ?? models) {
      const key = JSON.stringify([provider, model])
      if (seen.has(key) || !modelSchema.safeParse({ provider, model }).success) continue
      seen.add(key)
      choices.push({ provider, model })
      if (name?.trim()) names.set(provider, name.trim())
    }
  }
  const find = (item: LiteratureModel | undefined) => item && choices.find(c => same(c, item)) || null
  const first = directory.agents.find(a => a.kind === 'native')
  // CLI/ACP and closed sessions have no live API route. Never send their
  // evidence to the home screen's default provider implicitly.
  const follow = sessionId !== null ? find(live) : find(first?.provider && first.model
    ? { provider: first.provider, model: first.model } : undefined)
  let selected: LiteratureModel | null = null
  if (choice !== undefined) {
    if (choice !== null) {
      const parsed = modelSchema.safeParse(choice)
      if (!parsed.success || !find(parsed.data)) throw Error('文献模型不可用，请在主窗口检查模型设置')
      selected = parsed.data
    }
  } else if (saved) {
    try { selected = modelSchema.parse(JSON.parse(saved)) }
    catch { throw Error('文献模型设置损坏，请重新选择模型') }
  }
  // Preserve an unavailable override so removing a provider never redirects a request.
  const effective = selected ? find(selected) : follow
  const source = !follow ? 'unavailable' : sessionId !== null ? 'session' : 'default'
  const revision = createHash('sha256')
    .update(JSON.stringify([generation, selected, effective, selected ? null : sessionId]))
    .digest('hex')
  return { choices, ...(names.size ? { providerNames: Object.fromEntries(names) } : {}), follow, source, selected, effective, revision }
}

export function approvedLiteratureModel(current: LiteratureModels, label: string, revision?: string) {
  if (!current.effective || modelLabel(current.effective) !== label ||
      (revision !== undefined && current.revision !== revision)) {
    throw Error('模型已切换，请重新确认文献模型')
  }
  return current.effective
}
