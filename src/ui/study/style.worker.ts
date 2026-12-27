import { formatStyle } from './style-render.js'
import type { StyleJob } from './style-data.js'
self.onmessage = (event: MessageEvent<StyleJob>) => {
  try {
    self.postMessage(formatStyle(event.data))
  } catch {
    self.postMessage(null)
  }
}
