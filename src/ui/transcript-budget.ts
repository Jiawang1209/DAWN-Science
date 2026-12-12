/**
 * 一次放进 DOM 的转录块数（2026-09-22，`perf-render`，学自 Hermes `thread/list.tsx` 的 render budget）。
 *
 * 40 块 ≈ 20 轮一问一答。Hermes 用的是约 300 个 message part，形状同源、单位不同：
 * 我们的一块是一整条发言（里面可能有十几个 markdown 块），比它的 part 重得多。
 *
 * **不是配置项**：它是个性能阈值，不是口味；真要看更早的，屏幕上那颗按钮就是入口。
 *
 * **单独一个文件**，因为 e2e 也要用它算「说几句才超预算」，而 `views.tsx` 一路带进 CSS，
 * Node 直接 import 会当场报 `Unknown file extension ".css"`。
 */
export const 默认转录预算 = 40

import type { 转录块 } from './tool-group.js'

// Count heavy completed messages once. Streaming updates should not move the
// boundary with each token, nor repeatedly scan all markdown in the session.
const costs = new WeakMap<object, number>()
function renderCost(block: 转录块): number {
  if (block.kind !== 'item') return 1
  const {item} = block
  if (item.type === 'kernelOutput') {
    const output = item.output
    return (output.kind === 'display' || output.kind === 'result') && output.mediaType.startsWith('image/') ? 4 : 1
  }
  if (item.type !== 'turn' || !item.final || item.who !== 'agent') return 1
  const known = costs.get(item)
  if (known) return known
  const fences = item.text.slice(0, 16384).match(/^ {0,3}(?:```|~~~)/gm)?.length ?? 0
  const cost = 1 + Math.min(6, Math.floor(fences / 2) + Math.floor(item.text.length / 4096))
  costs.set(item, cost)
  return cost
}

export function transcriptStart(blocks: readonly 转录块[], expanded?: number) {
  if (expanded !== undefined) return Math.max(0, blocks.length - expanded)
  let start = blocks.length
  let remaining = 默认转录预算
  while (start > 0 && (remaining > 0 || blocks.length - start < 10)) {
    remaining -= renderCost(blocks[--start]!)
  }
  const first = blocks[start]
  const prior = blocks[start - 1]
  if (first?.kind === 'item' && first.item.type === 'turn' && first.item.who === 'agent' &&
      prior?.kind === 'item' && prior.item.type === 'turn' && prior.item.who === 'user') start--
  return start
}
