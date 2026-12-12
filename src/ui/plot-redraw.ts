// Only replay a single plot with the same data references and literal style arguments.
// This limits the submitted text, not the behaviour of objects in a live kernel.
export function plotSignature(source: string, language: string | undefined) {
  if (source.length > 2000) return
  const scatter = language === 'python' && source.trim().startsWith('plt.scatter(')
  const match = language === 'R'
    ? /^plot\(([^()\r\n]+)\)$/.exec(source.trim())
    : language === 'python'
      ? /^plt\.(?:plot|scatter)\(([^()\r\n]+)\)(?:[ \t]*\r?\nplt\.show\(\))?$/.exec(source.trim())
      : undefined
  if (!match) return
  const data: string[] = []
  const styles = language === 'R'
    ? /^(col|main|xlab|ylab|type|pch|lwd|lty|cex)$/
    : scatter ? /^(color|label|s|alpha|marker|edgecolors|linewidths)$/
    : /^(color|label|linewidth|linestyle|marker|markersize|alpha)$/
  const named = new Set<string>()
  for (const arg of match[1]!.split(',')) {
    const value = arg.trim()
    if (!named.size && data.length < 2 && /^[A-Za-z]\w*$/.test(value)) {
      data.push(value)
      continue
    }
    const pair = /^(\w+)\s*=\s*(?:\d{1,3}(?:\.\d{1,5})?|"[^"\\\r\n]*"|'[^'\\\r\n]*')$/.exec(value)
    if (!pair || !styles.test(pair[1]!) || named.has(pair[1]!)) return
    named.add(pair[1]!)
  }
  if (scatter) return data.length === 2 ? 'scatter:' + data.join(',') : undefined
  return data.length ? data.join(',') : undefined
}
