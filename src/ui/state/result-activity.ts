import { computed } from "nanostores"
import { $items } from "./transcript.js"
import type { TranscriptItem } from "../../protocol/index.js"

// The dock needs execution transitions, not streamed prose or image bytes.
let previous: readonly TranscriptItem[] = []
export const $resultActivity = computed($items, (items) => {
  const next = items.filter(
    (item) =>
      (item.type === "turn" && item.who === "user") ||
      (item.type === "tool" && (item.name === "run_code" || item.name === "bash")) ||
      item.type === "cell",
  )
  if (next.length !== previous.length || next.some((item, i) => previous[i] !== item)) previous = next
  return previous
})
