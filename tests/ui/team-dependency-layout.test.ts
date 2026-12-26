import {expect, it} from 'vitest'
import {layoutDependencies} from '../../src/ui/team-dependency-layout.js'

const node = (id: string, ...dependencies: string[]) => ({id, dependencies})

it('returns no reserved space for an empty graph', () => {
  expect(layoutDependencies([])).toEqual({positions:new Map(), columns:0, lanes:0, edges:[]})
})

it('keeps independent workers in input order and centers a split and join between them', () => {
  const layout = layoutDependencies([
    node('check'), node('worker-z', 'check'), node('worker-a', 'check'),
    node('review', 'worker-z', 'worker-a'), node('delivery', 'review'),
  ])
  expect(layout.columns).toBe(4)
  expect(layout.lanes).toBe(2)
  expect([...layout.positions]).toEqual([
    ['check', {column:0, lane:0.5}],
    ['worker-z', {column:1, lane:0}],
    ['worker-a', {column:1, lane:1}],
    ['review', {column:2, lane:0.5}],
    ['delivery', {column:3, lane:0.5}],
  ])
  expect(layout.edges).toEqual([
    {from:'check', to:'worker-z'}, {from:'check', to:'worker-a'},
    {from:'worker-z', to:'review'}, {from:'worker-a', to:'review'}, {from:'review', to:'delivery'},
  ])
})

it('uses the longest chain even for forward references and draws no implicit links', () => {
  const layout = layoutDependencies([
    node('join', 'short', 'analysis'), node('analysis', 'check'), node('short'), node('check'),
  ])
  expect(layout.positions.get('join')).toEqual({column:2,lane:0.5})
  expect(layout.positions.get('short')!.column).toBe(0)
  expect(layout.positions.get('check')!.column).toBe(0)
  expect(layout.edges).toHaveLength(3)
  for (const {from,to} of layout.edges) {
    expect(layout.positions.get(from)!.column).toBeLessThan(layout.positions.get(to)!.column)
  }
})

it('ignores missing references, duplicate edges, duplicate ids and self loops', () => {
  const layout = layoutDependencies([
    node(''), node('a','a','missing'), node('b','a','a','b','missing'), node('a','b'),
  ])
  expect(layout.columns).toBe(2)
  expect(layout.lanes).toBe(1)
  expect(layout.positions.size).toBe(2)
  expect(layout.edges).toEqual([{from:'a',to:'b'}])
})

it('drops every cyclic edge while retaining real nodes and valid external handoffs', () => {
  const layout = layoutDependencies([
    node('start'), node('a','start','c'), node('b','a','c'), node('c','b'), node('end','b'),
  ])
  expect(layout.edges).toEqual([{from:'start',to:'a'},{from:'b',to:'end'}])
  expect(layout.positions.size).toBe(5)
  expect(layout.columns).toBe(2)
})
