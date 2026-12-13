// Deliberately small grammar. No strings, member access, shell escapes, dynamic calls or imports.
export function retryable(code: string, language: string) {
  if (!code.trim() || code.length > 2000 || (language !== 'python' && language !== 'R')) return false
  const lines = code.trim().split(/\r?\n/)
  if (lines.length > 12) return false
  return lines.every((raw) => {
    let line = raw.trim()
    if (!line) return true
    const assignment = /^([A-Za-z][\w]*)\s*(=|<-)\s*/.exec(line)
    if (assignment) {
      if (assignment[2] === '<-' && language !== 'R') return false
      line = line.slice(assignment[0].length)
    }
    const output = /^print\(([^()]*)\)$/.exec(line)
    if (output) line = output[1]!.trim()
    return (
      !!line &&
      !/\*\*|\/\/|\+\+|--|\b(?:import|from|del|global|return|raise|yield|quit|exit|break|next|pass)\b/.test(
        line,
      ) &&
      /^[+-]?(?:[A-Za-z]\w*|\d{1,16}(?:\.\d{1,16})?)(?:[ \t]*[+*/-][ \t]*(?:[A-Za-z]\w*|\d{1,16}(?:\.\d{1,16})?))*$/.test(
        line,
      )
    )
  })
}
