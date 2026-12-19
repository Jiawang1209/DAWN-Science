import { DEFAULT_COMPACTION_SETTINGS, estimateTokens, type AgentSession } from '@earendil-works/pi-coding-agent'
import type { ImageContent } from '@earendil-works/pi-ai'

type Overrides = { reserveTokens?: number; keepRecentTokens?: number }

// Pi uses the same reserve for the trigger and summary generation. Increasing
// headroom for the next turn must not turn a 1M window into a 160k summary.
export const SUMMARY_OUTPUT_LIMIT = Math.floor(DEFAULT_COMPACTION_SETTINGS.reserveTokens * 0.8)

// Pi rebuilds merged settings on save (including model / thinking changes).
// Apply only in memory, leaving enabled and per-model overrides to pi.
export function configureCompaction(session: AgentSession, overrides?: Overrides) {
  const { model, settingsManager } = session
  const window = model?.contextWindow
  if (!window || window <= 0) return
  const global = settingsManager.getGlobalSettings().compaction
  const project = settingsManager.getProjectSettings().compaction
  // Normally leave 20% for growth. Keep pi's minimum on medium windows,
  // but never reserve more than a third by default on small models.
  const reserve = Math.min(Math.floor(window / 3),
    Math.max(DEFAULT_COMPACTION_SETTINGS.reserveTokens, Math.ceil(window / 5)))
  settingsManager.applyOverrides({ compaction: {
    reserveTokens: overrides?.reserveTokens ?? project?.reserveTokens ?? global?.reserveTokens ?? reserve,
    keepRecentTokens: overrides?.keepRecentTokens ?? project?.keepRecentTokens ?? global?.keepRecentTokens ??
      Math.min(DEFAULT_COMPACTION_SETTINGS.keepRecentTokens, Math.floor(window / 5)),
  } })
}

// Pi checks the last response before adding a fresh prompt. Include the new
// content in that check only. Once streaming starts pi counts it in usage.
export function reserveIncoming(session: AgentSession, text: string, images?: ImageContent[]) {
  const { model, settingsManager } = session
  if (!model?.contextWindow || model.contextWindow <= 0) return
  const settings = settingsManager.getCompactionSettings(model)
  if (!settings.enabled) return
  const tokens = estimateTokens({
    role: 'user', timestamp: Date.now(), content: [{ type: 'text', text }, ...images ?? []],
  })
  const reserveTokens = Math.min(model.contextWindow, settings.reserveTokens + tokens)
  if (reserveTokens <= settings.reserveTokens) return
  // Override only this model, so an explicit per-model policy is restored too.
  const key = `${model.provider}/${model.id}`
  const setReserve = (value: number) => settingsManager.applyOverrides({
    compaction: { modelOverrides: { [key]: { reserveTokens: value } } },
  })
  setReserve(reserveTokens)
  return () => setReserve(settings.reserveTokens)
}
