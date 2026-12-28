// Indices refer to the user's ordered visible panes. Keep the same slot numbers
// in the icon, the interactive preview and the workbench, even for nested cuts.
type Axis = 'x' | 'y'
export type Split = number | { axis: Axis; parts: Split[] }
const across = (...parts: Split[]): Split => ({ axis: 'x', parts })
const down = (...parts: Split[]): Split => ({ axis: 'y', parts })

const two = { columns: across(0, 1), right: down(0, 1) }
const three = {
  columns: across(0, 1, 2), left: across(down(0, 1), 2), right: across(0, down(1, 2)),
  rows: down(0, 1, 2), top: down(across(0, 1), 2), bottom: down(0, across(1, 2)),
}
const four = {
  columns: across(0, 1, 2, 3),
  left: across(down(0, 1), 2, 3),
  center: across(0, down(1, 2), 3),
  right: across(0, 1, down(2, 3)),
  grid: across(down(0, 1), down(2, 3)),

  rows: down(0, 1, 2, 3),
  top: down(across(0, 1), 2, 3),
  middle: down(0, across(1, 2), 3),
  bottom: down(0, 1, across(2, 3)),

  leftFull: across(0, down(1, 2, 3)),
  rightFull: across(down(0, 1, 2), 3),
  topFull: down(0, across(1, 2, 3)),
  bottomFull: down(across(0, 1, 3), 2),

  leftTop: across(0, down(across(1, 3), 2)),
  leftBottom: across(0, down(1, across(2, 3))),
  rightTop: across(down(across(0, 1), 2), 3),
  rightBottom: across(down(0, across(1, 2)), 3),

  topLeft: down(0, across(down(1, 2), 3)),
  topRight: down(0, across(1, down(2, 3))),
  bottomLeft: down(across(down(0, 1), 3), 2),
  bottomRight: down(across(0, down(1, 3)), 2),
}

export type Arrangement = keyof typeof four
export function plans(count: number): Partial<Record<Arrangement, Split>> {
  return count === 4 ? four : count === 3 ? three : count === 2 ? two : { columns: 0 }
}
export const arrangements = (count: number) => Object.keys(plans(count)) as Arrangement[]
export function span(node: Split, axis: Axis): number {
  if (typeof node === 'number') return 1
  const units = node.parts.map(child => span(child, axis))
  return node.axis === axis ? units.reduce((a, b) => a + b) : Math.max(...units)
}

export type Box = { x: number; y: number; width: number; height: number }
export function splitBox(box: Box, axis: Axis, offset: number, size: number): Box {
  return axis === 'x' ? { ...box, x: box.x + offset, width: size } : { ...box, y: box.y + offset, height: size }
}

// A twelve-unit grid represents halves, thirds and quarters exactly.
export function diagram(count: number, arrangement: Arrangement) {
  const boxes: Box[] = []
  const visit = (node: Split, box: Box) => {
    if (typeof node === 'number') { boxes[node] = box; return }
    const size = (node.axis === 'x' ? box.width : box.height) / node.parts.length
    node.parts.forEach((part, i) => visit(part, splitBox(box, node.axis, i * size, size)))
  }
  visit(plans(count)[arrangement] ?? 0, { x: 0, y: 0, width: 12, height: 12 })
  return boxes
}
