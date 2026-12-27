import { it, expect } from 'vitest'
import { displayedFractions } from '../../src/ui/study/structure-equations.js'
import type { PdfRect } from '../../src/protocol/pdf-reading.js'

const glyph = (text: string, x: number, right: number, y = 400, size = 14) => ({
  text,
  rect: [x / 1000, (y - size) / 1000, right / 1000, y / 1000] as PdfRect,
})
const rule = (left: number, right: number, y: number) => ({ left: left / 1000, right: right / 1000, y: y / 1000 })
const mark = glyph('(8)', 910, 930)
it('retains an unnumbered compact denominator only when supported by a rule and two distinct rows', () => {
  const runs = [
    glyph('Rate', 310, 338),
    glyph('=', 342, 355),
    glyph('a−b', 360, 410, 394, 10),
    glyph('3×6', 371, 399, 405, 10),
  ]
  const bars = [rule(360, 410, 396)]
  expect(displayedFractions(runs, bars).formulas[0]?.text).toBe('Rate=(a−b) / (3×6)')
  expect(displayedFractions(runs.slice(0, 3), bars).formulas).toEqual([])
  expect(displayedFractions(runs, []).runs).toEqual(runs)
  expect(displayedFractions([...runs, glyph('text', 422, 470)], bars).formulas).toEqual([])
})

it('uses the radical overline to enclose the function, brackets and a fraction even when the label is across the gutter', () => {
  const runs = [
    glyph('v', 300, 312),
    glyph('=', 315, 328),
    glyph('√', 331, 351, 371),
    glyph('√', 331, 351, 395),
    glyph('ln', 351, 367),
    glyph('[', 369, 377, 378),
    glyph('1', 399, 408, 390),
    glyph('x', 397, 410, 412),
    glyph(']', 432, 444, 378),
    mark,
  ]
  const bars = [rule(351, 444, 371), rule(380, 430, 396)]
  const out = displayedFractions(runs, bars)
  expect(out.formulas[0]?.text).toBe('v=√(ln[(1) / (x)]) (8)')
  expect(out.runs).toEqual([])
  expect(
    displayedFractions(
      runs.filter((t) => t.text !== ']'),
      bars,
    ).formulas,
  ).toEqual([])
  expect(displayedFractions(runs, bars.slice(1)).formulas).toEqual([])
})

it('retains a left operand which straddles the column boundary, and rejects two bars', () => {
  const runs = [
    glyph('LHS', 483, 510),
    glyph('=', 514, 526),
    glyph('z', 531, 542),
    glyph('= −', 546, 578),
    glyph('(', 581, 588),
    glyph('y', 592, 602),
    glyph('−', 604, 618),
    glyph('a+b', 631, 660, 390),
    glyph('q', 638, 650, 412),
    glyph(')', 674, 680),
    mark,
  ]
  const bars = [rule(625, 670, 396)]
  expect(displayedFractions(runs, bars).formulas[0]?.text).toBe('LHS=z= −(y−(a+b) / (q)) (8)')
  expect(displayedFractions(runs, [...bars, rule(700, 750, 396)]).formulas).toEqual([])
})
it('keeps an isolated sum and its raised index in order, never invents a missing limit', () => {
  const runs = [
    glyph('∑', 100, 125, 388),
    glyph('N', 102, 113, 385, 10),
    glyph('j', 114, 121, 382, 7),
    glyph('i', 101, 105, 414, 10),
    glyph('=', 106, 118, 414, 10),
    glyph('0', 119, 125, 414, 10),
    glyph('x', 131, 140),
    glyph('=', 145, 160),
    glyph('1', 165, 174),
    glyph('(9)', 460, 484),
  ]
  const bars: ReturnType<typeof rule>[] = []
  expect(displayedFractions(runs, bars).formulas[0]?.text).toBe('∑_{i=0}^{N^{j}}x=1 (9)')
  expect(
    displayedFractions(
      runs.filter((t) => t.text !== '0'),
      bars,
    ).formulas,
  ).toEqual([])
})
it('does not silently concatenate an adjacent unresolved sum into the denominator', () => {
  const runs = [
    glyph('A', 530, 540),
    glyph('=', 545, 557),
    glyph('q', 585, 594, 390),
    glyph('b', 588, 596, 413),
    glyph('∑', 560, 580, 417),
    glyph('ₙ', 580, 586, 417),
    mark,
  ]
  expect(displayedFractions(runs, [rule(560, 605, 396)]).formulas).toEqual([])
})
