// A compact trigram filter keeps the list view independent of the total
// number of pages. It only skips impossible matches. Verify every hit in
// the original page (including numbers, signs and case-normalized units).
export const searchForm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
function position(text: string, i: number) {
  return (
    (Math.imul(text.charCodeAt(i), 21767) ^
      Math.imul(text.charCodeAt(i + 1), 14947) ^
      Math.imul(text.charCodeAt(i + 2), 911)) &
    32767
  )
}
export function pageFilter(pages: string[]) {
  const bits = new Uint8Array(4096)
  for (const value of pages) {
    const text = searchForm(value)
    for (let i = 0; i + 2 < text.length; i++) {
      const pos = position(text, i)
      bits[pos >> 3]! |= 1 << (pos & 7)
    }
  }
  return bits
}
export function possible(bits: Uint8Array, needle: string) {
  for (let i = 0; i + 2 < needle.length; i++) {
    const pos = position(needle, i)
    if (!((bits[pos >> 3] ?? 0) & (1 << (pos & 7)))) return false
  }
  return true
}
export function locatePage(pages: string[], needle: string) {
  for (let i = 0; i < pages.length; i++) {
    const text = pages[i]!.normalize('NFKC').replace(/\s+/g, ' ').trim()
    const at = text.toLowerCase().indexOf(needle)
    if (at >= 0) return { page: i + 1, context: text.slice(Math.max(0, at - 65), at + needle.length + 100) }
  }
  return undefined
}
