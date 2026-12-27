import type { OPS, PDFPageProxy } from 'pdfjs-dist'
import type { PdfTextItem } from '../../protocol/pdf-layout.js'
import type { PdfRect } from '../../protocol/pdf-reading.js'

type Viewport = { width: number; height: number; transform: number[] }
type Token = { text: string; rect: PdfRect }
type Codes = Pick<
  typeof OPS,
  | 'save'
  | 'restore'
  | 'transform'
  | 'constructPath'
  | 'stroke'
  | 'fill'
  | 'eoFill'
  | 'paintFormXObjectBegin'
  | 'paintFormXObjectEnd'
>
export type Rule = { left: number; right: number; y: number }
const tag = /^[（(]\s*\d{1,3}[a-z]?\s*[)）]$/i

/** Only inspect pages with a numbered display or an isolated equals glyph. Keep raster
 * images and long/complex paths out of the layout measurement. */
export async function equationRules(
  page: PDFPageProxy,
  items: PdfTextItem[],
  v: Viewport,
  ops: Codes,
): Promise<Rule[]> {
  if (
    items.length > 12000 ||
    !items.some((t) => tag.test(t.str.trim()) || t.str.trim() === '=') ||
    !items.some((t) => t.str.includes('=') && t.str.length <= 36)
  )
    return []
  try {
    const { fnArray, argsArray } = await page.getOperatorList()
    if (fnArray.length > 120000) return []
    const rules: Rule[] = []
    let matrix = v.transform
    const stack: number[][] = []
    let forms = 0
    for (let i = 0; i < fnArray.length; i++) {
      const op = fnArray[i],
        args = argsArray[i]
      if (op === ops.paintFormXObjectBegin) {
        forms++
        continue
      }
      if (op === ops.paintFormXObjectEnd) {
        forms--
        continue
      }
      if (forms) continue
      if (op === ops.save) {
        stack.push(matrix)
        continue
      }
      if (op === ops.restore) {
        matrix = stack.pop() ?? v.transform
        continue
      }
      if (op !== ops.transform && op !== ops.constructPath) continue
      const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = matrix
      if (op === ops.transform) {
        const [x1, y1, x2, y2, x, y] = args
        matrix = [
          a * x1 + c * y1,
          b * x1 + d * y1,
          a * x2 + c * y2,
          b * x2 + d * y2,
          a * x + c * y + e,
          b * x + d * y + f,
        ]
        continue
      }
      if (!args?.[2] || !(args[0] === ops.stroke || args[0] === ops.fill || args[0] === ops.eoFill)) continue
      const [x1, y1, x2, y2] = args[2]
      if (Math.abs(b * (x2 - x1)) + Math.abs(d * (y2 - y1)) > 1.1) continue
      const x0 = (a * x1 + c * y1 + e) / v.width,
        x3 = (a * x2 + c * y2 + e) / v.width
      const left = Math.min(x0, x3),
        right = Math.max(x0, x3),
        y = (b * x1 + d * y1 + f) / v.height
      if (left >= 0 && right <= 1 && y > 0 && y < 1 && right - left >= 0.003 && right - left < 0.45)
        rules.push({ left, right, y })
      if (rules.length > 400) return []
    }
    return rules
  } catch {
    // Unreadable graphics on an otherwise readable page.
    return []
  }
}

const center = (t: Token) => (t.rect[0] + t.rect[2]) / 2
const byX = (a: Token, b: Token) => center(a) - center(b)
const height = (t: Token) => t.rect[3] - t.rect[1]
function mathText(parts: Token[], rules: Rule[], size: number) {
  const seen = new Set<Token>()
  const sorted = [...parts].sort(byX)
  const sums = new Map<Token, string>()
  for (const s of sorted.filter((t) => t.text === '∑')) {
    const near = sorted.filter(
      (t) =>
        t !== s &&
        !seen.has(t) &&
        height(t) < 0.9 * size &&
        center(t) > s.rect[0] - 0.004 &&
        center(t) < s.rect[2] + 0.004 &&
        /^[a-z0-9=+-]$/i.test(t.text),
    )
    const upper = near
      .filter((t) => t.rect[3] < s.rect[3])
      .map((t) => t.text)
      .join('')
    const lower = near
      .filter((t) => t.rect[3] > s.rect[3])
      .map((t) => t.text)
      .join('')
    if (!upper || !lower.includes('=')) continue
    for (const n of near) seen.add(n)
    sums.set(s, '∑_{' + lower + '}^{' + upper + '}')
  }
  let out = ''
  let base: Token | undefined
  for (const part of sorted) {
    if (seen.has(part)) continue
    let str = sums.get(part) ?? part.text
    if (str === 'ˆ' && /\p{L}$/u.test(out)) str = '\u0302'
    if (
      base &&
      /^[a-zA-Z,]{1,5}$/.test(str) &&
      height(part) < height(base) * 0.87 &&
      part.rect[3] > base.rect[3] + 0.08 * size &&
      part.rect[3] < base.rect[3] + 0.53 * size
    ) {
      out = out.endsWith('}') && out.includes('_{') ? out.slice(0, -1) + str + '}' : out + '_{' + str + '}'
      continue
    }
    if (
      /^\p{L}$/u.test(str) &&
      rules.some(
        (r) =>
          Math.abs(r.left - part.rect[0]) < 0.0015 &&
          Math.abs(r.right - part.rect[2]) < 0.0015 &&
          part.rect[3] - r.y >= size * 0.42 &&
          part.rect[3] - r.y < size * 1.25,
      )
    )
      str += '\u0305'
    if (
      /^[0-9]$/.test(str) &&
      base?.text === ')' &&
      height(part) < 0.85 * size &&
      sorted.some((t) => t.rect[3] - part.rect[3] > 0.26 * size && height(t) >= size * 0.9)
    )
      str = '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(str)]!
    out += str
    base = part
  }
  return out.trim()
}

function compactFractions(
  runs: Token[],
  rules: Rule[],
  consumed: Set<Token>,
  save: (tokens: Token[], text: string) => void,
) {
  // An unnumbered compact fraction must be directly adjacent to an
  // isolated equals sign, with only a short identifier to its left.
  const equals = runs.filter((t) => t.text === '=')
  for (const eq of equals.length <= 30 ? equals : []) {
    const size = height(eq),
      y = eq.rect[3]
    if (!size || consumed.has(eq)) continue
    const row = runs.filter((t) => Math.abs(t.rect[3] - y) < size * 0.84)
    const lhs = row.filter((t) => t.rect[2] <= eq.rect[0] && Math.abs(t.rect[3] - y) < size * 0.12)
    const name = lhs[0]
    if (!name || lhs.length !== 1 || !/^\p{L}[\p{L}\d]{0,5}$/u.test(name.text) || eq.rect[0] - name.rect[2] > 0.015)
      continue
    const near = rules.filter(
      (r) =>
        r.left >= eq.rect[2] - 0.001 &&
        r.left - eq.rect[2] < 0.012 &&
        r.right - r.left < 0.18 &&
        y - r.y > size * 0.1 &&
        y - r.y < size * 0.42,
    )
    const bar = near[0]
    if (!bar || near.length !== 1 || row.length < 4 || row.length > 24) continue
    const parts = row.filter((t) => t !== name && t !== eq)
    if (
      parts.some(
        (t) =>
          t.rect[0] < bar.left - 0.002 ||
          t.rect[2] > bar.right + 0.002 ||
          height(t) > 0.9 * size ||
          !/^[\p{L}\d.×−+\-·]+$/u.test(t.text),
      )
    )
      continue
    const upper = parts.filter((t) => t.rect[3] < bar.y),
      lower = parts.filter((t) => t.rect[3] > bar.y)
    if (!upper.length || !lower.length || upper.length + lower.length !== parts.length) continue
    const expr = (arr: Token[]) =>
      arr
        .sort(byX)
        .map((t) => t.text)
        .join('')
    const a = expr(upper),
      b = expr(lower)
    if (upper.some((t) => bar.y - t.rect[3] < size * 0.07) || lower.some((t) => t.rect[3] - bar.y < size * 0.35))
      continue
    if (!/[\d\p{L}]/u.test(a) || !/[\d\p{L}]/u.test(b) || !/[×−+\-·]/.test(a + b)) continue
    if (
      [upper, lower].some(
        (arr) => Math.max(...arr.map((t) => t.rect[3])) - Math.min(...arr.map((t) => t.rect[3])) > size * 0.09,
      )
    )
      continue
    save(row, name.text + '=(' + a + ') / (' + b + ')')
  }
}

function stackedSum(local: Token[], mark: Token, rules: Rule[], left: number) {
  const y = mark.rect[3],
    size = height(mark)
  // Standalone sums: the limits are centered immediately above
  // and below each large operator. Preserve raised indices of N^k.
  const sums = local.filter((t) => t.text === '∑' && t.rect[3] < y - 0.6 * size && t.rect[3] > y - 1.25 * size)
  if (
    !sums.length ||
    sums.length > 6 ||
    rules.some((r) => r.left >= left && r.right < mark.rect[0] && Math.abs(y - r.y) < size)
  )
    return
  const base = local.filter((t) => Math.abs(t.rect[3] - y) < 0.16 * size)
  const used = [...base, mark]
  const operators: Token[] = []
  for (const sum of sums) {
    const limits = local
      .filter((t) => t !== sum && center(t) > sum.rect[0] && center(t) < sum.rect[2] && height(t) < size * 0.9)
      .sort(byX)
    const down = limits.filter((t) => t.rect[3] > y + 0.55 * size && t.rect[3] < y + 1.35 * size)
    const low = down.map((t) => t.text).join('')
    if (!/^[a-z]=[0-9]+$/i.test(low)) break
    const up = limits.filter((t) => t.rect[3] < sum.rect[3] && t.rect[3] > sum.rect[3] - 0.8 * size)
    const head = up[0],
      sup = up[1]
    if (!head || up.length > 2 || !up.every((t) => /^\p{L}$/u.test(t.text))) break
    if (sup && !(height(sup) < height(head) * 0.9 && head.rect[3] - sup.rect[3] > 0.14 * size)) break
    const high = head.text + (sup ? '^{' + sup.text + '}' : '')
    operators.push({ text: '∑_{' + low + '}^{' + high + '}', rect: sum.rect })
    used.push(sum, ...down, ...up)
  }
  if (
    operators.length !== sums.length ||
    base.some((t) => t.text.length > 6 || /\p{L}{4}/u.test(t.text)) ||
    local.some((t) => !used.includes(t) && Math.abs(t.rect[3] - y) < 1.5 * size)
  )
    return
  const text =
    [...base, ...operators]
      .sort(byX)
      .map((t) => t.text)
      .join('') +
    ' ' +
    mark.text
  return { used, text }
}

/** Accept a fraction only when a horizontal stroke coincides with a
 * displayed equation's math axis and there are operands on both sides.
 * All other layouts continue through the text-only equation collector. */
export function displayedFractions(runs: Token[], rules: Rule[]) {
  const formulas: Array<Token & { kind: 'formula' }> = []
  const consumed = new Set<Token>()
  if (runs.length > 12000 || (!rules.length && !runs.some((t) => t.text === '∑'))) return { runs, formulas }
  const tags = runs.filter((p) => p.rect[0] > 0.35 && tag.test(p.text))
  if (tags.length > 50) return { runs, formulas }
  const save = (tokens: Token[], text: string) => {
    const rect: PdfRect = [
      Math.min(...tokens.map((t) => t.rect[0])),
      Math.min(...tokens.map((t) => t.rect[1])),
      Math.max(...tokens.map((t) => t.rect[2])),
      Math.max(...tokens.map((t) => t.rect[3])),
    ]
    formulas.push({ kind: 'formula', text, rect })
    for (const token of tokens) consumed.add(token)
  }
  if (rules.length) compactFractions(runs, rules, consumed, save)
  for (const mark of tags) {
    const size = height(mark),
      y = mark.rect[3]
    // A right-aligned label may belong to a full-width display. Extend
    // across the gutter only for a short, isolated mathematical line.
    const line = runs.filter((t) => t.rect[2] <= mark.rect[0] && Math.abs(t.rect[3] - y) < size * 0.5)
    const wide =
      mark.rect[0] > 0.72 &&
      line.some((t) => t.rect[0] < 0.5 && (t.text.includes('=') || t.rect[2] >= 0.5)) &&
      line.every((t) => t.text.length <= 10 && !/\p{L}{5}/u.test(t.text))
    const left = mark.rect[0] > 0.72 && !wide ? 0.5 : 0
    const local = runs.filter(
      (t) => t.rect[0] >= left && t.rect[2] <= mark.rect[0] && Math.abs(t.rect[3] - y) < size * 3.6 && !consumed.has(t),
    )
    if (local.length > 450) continue
    const main = local.filter((t) => t.text.includes('=') && Math.abs(t.rect[3] - y) < size * 0.16)
    if (main.length !== 1 && !(main.length === 2 && main.some((t) => /^=\s*[+−-]$/.test(t.text)))) continue
    const eq = main.sort(byX).at(-1)!
    const bars = rules.filter(
      (r) =>
        r.left >= eq.rect[2] - 0.003 &&
        r.right < mark.rect[0] &&
        r.right - r.left > 0.009 &&
        y - r.y >= size * 0.09 &&
        y - r.y <= size * 0.46,
    )
    if (!bars.length && !wide && main.length === 1) {
      const sum = stackedSum(local, mark, rules, left)
      if (sum) save(sum.used, sum.text)
      continue
    }
    if (bars.length !== 1) continue
    const bar = bars[0]!
    // An adjacent display can begin with several vertically tiled
    // radical glyphs. Bind them to their own fraction, never a neighbour's.
    // A radical can span a function and its bracketed argument. Only
    // bind it when both brackets coincide with the drawn radical bar.
    const broad = rules.find(
      (r) =>
        r.left > eq.rect[2] &&
        r.left < bar.left &&
        r.right > bar.right &&
        bar.y - r.y > size &&
        bar.y - r.y < 3 * size &&
        local.some(
          (t) => t.text === '√' && Math.abs(t.rect[2] - r.left) < 0.003 && Math.abs(t.rect[3] - r.y) < size * 0.2,
        ),
    )
    const brackets = broad
      ? local
          .filter(
            (t) =>
              (t.text === '[' || t.text === ']') &&
              t.rect[3] >= broad.y &&
              t.rect[3] < bar.y &&
              t.rect[0] >= broad.left &&
              t.rect[2] <= broad.right + 0.002,
          )
          .sort(byX)
      : []
    const fn =
      broad &&
      local.find(
        (t) =>
          /^(ln|log|sin|cos|tan)$/.test(t.text) &&
          Math.abs(t.rect[0] - broad.left) < 0.002 &&
          Math.abs(t.rect[3] - y) < size * 0.15,
      )
    if (
      broad &&
      (!fn ||
        brackets.length !== 2 ||
        brackets[0]!.text !== '[' ||
        brackets[1]!.text !== ']' ||
        brackets[0]!.rect[2] > bar.left ||
        brackets[1]!.rect[0] < bar.right ||
        Math.abs(brackets[1]!.rect[2] - broad.right) > 0.003)
    )
      continue
    const overbar =
      broad ??
      rules.find(
        (r) =>
          r.y < bar.y &&
          bar.y - r.y < 3.5 * size &&
          Math.abs(r.left - bar.left) < 0.005 &&
          Math.abs(r.right - bar.right) < 0.005,
      )
    const roots = local.filter(
      (t) =>
        t.text === '√' &&
        Math.abs(t.rect[2] - (overbar?.left ?? bar.left)) < 0.006 &&
        t.rect[3] <= y &&
        t.rect[3] >= (overbar?.y ?? y - size) - size * 0.12,
    )
    const operands = local.filter(
      (t) =>
        center(t) >= bar.left &&
        center(t) <= bar.right &&
        !roots.includes(t) &&
        Math.abs(t.rect[3] - bar.y) < size * 2.64,
    )
    const inside = operands.filter(
      (t) =>
        Math.abs(t.rect[3] - bar.y) < size * 1.5 ||
        operands.some((s) => s.text === '∑' && s.rect[3] < bar.y === t.rect[3] < bar.y),
    )
    // Do not promote a partial sum, an adjacent equation or a
    // nested fraction to a complete expression.
    if (
      inside.some(
        (t) =>
          t.text === '√' ||
          (t.text === '∑' && (wide || inside.some((n) => n.text === 'ₙ' && Math.abs(n.rect[0] - t.rect[2]) < 0.002))),
      )
    )
      continue
    if (bar.right - bar.left <= 0.02 && (inside.length !== 2 || !inside.every((t) => /^[\p{L}\d]$/u.test(t.text))))
      continue
    if (!inside.length || inside.some((t) => t.rect[0] < bar.left - 0.006 || t.rect[2] > bar.right + 0.006)) continue
    const upper = inside.filter((t) => t.rect[3] < bar.y),
      lower = inside.filter((t) => t.rect[3] >= bar.y)
    if (
      !upper.length ||
      !lower.length ||
      !lower.some((t) => t.rect[3] - bar.y > 0.5 * size) ||
      !upper.some((t) => bar.y - t.rect[3] > 0.2 * size)
    )
      continue
    const baseline = local.filter(
      (t) => Math.abs(t.rect[3] - y) < 0.5 * size && (center(t) < bar.left || center(t) > bar.right),
    )
    if (!baseline.includes(eq) || baseline.some((t) => t.text === '√' && !roots.includes(t))) continue
    if (broad && !roots.length) continue
    if (roots.length && !overbar && wide) continue
    const all = [...new Set([...baseline, ...inside, ...roots, ...brackets, mark])]
    if (wide) {
      // Never join two independent columns on a coincident baseline.
      let edge = 0
      const spans = all.filter((t) => t !== mark).sort((a, b) => a.rect[0] - b.rect[0])
      if (
        spans.some((t) => {
          const gap = edge && t.rect[0] - edge > 0.035
          edge = Math.max(edge, t.rect[2])
          return gap
        })
      )
        continue
    }
    if (all.length > 160 || all.some((t) => t.text.length > 24 || /[\p{L}]{6}/u.test(t.text))) continue
    const segment = (tokens: Token[]) => mathText(tokens, rules, size)
    const start = segment(baseline.filter((t) => center(t) < bar.left && !roots.includes(t) && t !== fn))
    if (/^\s*=/.test(start) || !start.includes('=') || !/\p{L}/u.test(start)) continue
    const end = segment(baseline.filter((t) => center(t) > bar.right))
    const fraction = '(' + segment(upper) + ') / (' + segment(lower) + ')'
    const text =
      start +
      (fn ? '√(' + fn.text + '[' + fraction + '])' : roots.length ? '√(' + fraction + ')' : fraction) +
      end +
      ' ' +
      mark.text
    if (text.length > 580 || (text.match(/\(/g)?.length ?? 0) !== (text.match(/\)/g)?.length ?? 0)) continue
    save(all, text)
  }
  return { runs: runs.filter((t) => !consumed.has(t)), formulas }
}
