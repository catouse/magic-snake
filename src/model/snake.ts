import { Vector3 as Vec } from 'three'

export const COUNT = 36
export const SHORT_COUNT = 24
export const QUARTER = Math.PI / 2
export const COLORS = ['#3059dc', '#f0518c', '#42b9ee', '#ff9825', '#a05adc', '#16c19c']
export const NAMES = ['深蓝', '粉', '浅蓝', '橙', '紫', '绿']
export const color = (i: number) => COLORS[i % 6]
export const colorName = (i: number) => NAMES[i % 6]

// Count from the closest landmark. On a tie prefer a physical end.
export function locate(joint: number, previous?: number, pose?: Pose) {
  const count=pose ? pose.length+1 : COUNT
  const end=joint<=count/2 ? 0 : count
  const delta=previous ? Math.abs(joint-previous) : Infinity
  let start=previous && delta<Math.abs(joint-end) ? previous : end
  // A long count through a folded section can take the child around the
  // back. When an adjacent bend is available, mark that bend with a dot.
  if (Math.abs(joint-start)>7) {
    const neighbor=joint+Math.sign(start-joint)
    if (pose?.[neighbor-1]) start=neighbor
  }
  return { start, distance:Math.abs(joint-start), direction:Math.sign(joint-start) }
}

// Joint j connects pieces j and j+1 (counted from the dark blue end).
// Positive turns follow the right-hand rule along the axis towards green.
export type Turn = -2 | -1 | 1 | 2
export type Move = readonly [joint: number, turns: Turn]
export type Pose = readonly number[]
export type Piece = { center: Vec, enter: Vec, leave: Vec }

export const straight = (count=COUNT): number[] => Array(count - 1).fill(0)
export function next(pose: Pose, [j, delta]: Move) {
  const result = pose.slice()
  result[j - 1] = (result[j - 1] + delta + 4) % 4
  return result
}

export function frames(moves: readonly Move[], count=COUNT) {
  const result = [straight(count)]
  for (const move of moves) result.push(next(result[result.length - 1], move))
  return result
}

// A piece occupies half a unit cube. The chain visits square-face centres.
// Snapped poses only use signed cardinal axes, so thousands of turns never drift.
export function geometry(pose: Pose): Piece[] {
  let center = new Vec(), enter = new Vec(1, 0, 0), leave = new Vec(0, 1, 0)
  const parts = [{ center, enter, leave }]
  for (const q of pose) {
    center = center.clone().add(leave)
    let out = enter
    if (q === 2) out = enter.clone().negate()
    if (q === 1 || q === 3) out = new Vec().crossVectors(leave, enter).multiplyScalar(q === 1 ? 1 : -1)
    enter = leave
    leave = out
    parts.push({ center, enter, leave })
  }
  return parts
}

export function hinge(parts: Piece[], j: number) {
  const { center, enter } = parts[j]
  return { pivot: center.clone().addScaledVector(enter, -0.5), axis: enter }
}

// On a return fold a sloping face can sit flush against the rim of the
// turning square. Only that local arrangement needs joint travel. Checking
// both sides by geometry also works in reverse and with the other end held.
export function needsClearance(parts: Piece[], j: number) {
  const axis = parts[j].enter
  const offset = new Vec(), slope = new Vec()
  return parts.some(({ center, enter, leave }, i) => {
    if (i === j || i === j - 1) return false
    offset.subVectors(center, parts[i < j ? j : j - 1].center)
    if (offset.lengthSq() !== 1 || offset.dot(axis) !== 0) return false
    return slope.subVectors(leave, enter).equals(offset.addScaledVector(axis, i < j ? -1 : 1))
  })
}

// Model the play in the joint by the overhang of a rotating unit square
// against the 45° slope. At every click the two caps meet exactly again.
export function overhang(angle: number) {
  return (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)) - 1) / 2
}

export function rotated(parts: Piece[], [j, delta]: Move, t: number): Piece[] {
  if (t === 0) return parts
  const { pivot, axis } = hinge(parts, j)
  const angle = t * delta * QUARTER
  const rotate = (v: Vec) => v.applyAxisAngle(axis, angle)
  const origin = needsClearance(parts, j) ? pivot.clone().addScaledVector(axis, overhang(angle)) : pivot
  return parts.map(({ center, enter, leave }, i) => i < j ? parts[i] : {
    center: rotate(center.clone().sub(pivot)).add(origin),
    enter: rotate(enter.clone()), leave: rotate(leave.clone())
  })
}

// Each triangle starts at the right angle. Vertices 0..2 and 3..5
// correspond across the two ends of the extruded prism.
export function vertices({ center, enter, leave }: Piece) {
  const normal = new Vec().crossVectors(enter, leave).multiplyScalar(0.5)
  const corner = center.clone().addScaledVector(enter, -0.5).addScaledVector(leave, 0.5)
  const tri = [corner, corner.clone().sub(leave), corner.clone().add(enter)]
  return [...tri.map(p => p.clone().add(normal)), ...tri.map(p => p.sub(normal))]
}
