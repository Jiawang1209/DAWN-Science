// Some providers return LaTeX delimiters even for a Markdown answer. Preserve
// fenced scripts and code spans literally. Never change the saved reply.
export function mathDelimiters(text: string) {
  if (!text.includes('\\[') && !text.includes('\\(')) return text
  return text.replace(
    /^( {0,3})(~{3,}|`{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\2[ \t]*$|(?![\s\S]))|(`+)[^`\n]*?\3|\\\[([\s\S]*?)\\\]|\\\(([^\n]*?)\\\)/gm,
    (original, _indent, _fence, _ticks, block, inline) => {
      if (block !== undefined) return '\n$$\n' + block.trim() + '\n$$\n'
      if (inline !== undefined) return '$' + inline + '$'
      return original
    },
  )
}
