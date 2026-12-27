import { Vector3 as V } from 'three'
import { COUNT, SHORT_COUNT, frames, geometry } from './snake.ts'
import type { Move, Piece, Pose } from './snake.ts'
import type { View } from './view.ts'

type Point = readonly [number, number, number]

export interface Pair {
  names: [string, string]
  moves: Move[]
  // Centre, entry and exit axes of the first short piece in the long ruler's frame.
  origin: Point
  axes: readonly [Point, Point]
  // Straight path from the separated position to contact, with no extra hinge.
  offset: Point
  joinView?: View
  instruction: string
}

function basis({axes}: Pair) {
  const x = new V(...axes[0]), y = new V(...axes[1])
  return [x, y, new V().crossVectors(x,y)] as const
}

// Show each finished part in the orientation needed for the assembly step.
export function shortView(pair: Pair, view: View): View {
  const [x,y,z] = basis(pair)
  const right = new V().fromArray(view), up = new V().fromArray(view,3)
  return [right.dot(x),right.dot(y),right.dot(z),up.dot(x),up.dot(y),up.dot(z)]
}

export function shape(pose: Pose, pair?: Pair): Piece[] {
  const parts = geometry(pose)
  if (!pair) return parts
  return combine(parts,geometry(frames(pair.moves,SHORT_COUNT).at(-1)!),pair)
}

export function combine(parts:Piece[],short:Piece[],pair:Pair):Piece[] {
  const [x,y,z] = basis(pair)
  const rotate = (p: V) => x.clone().multiplyScalar(p.x).addScaledVector(y,p.y).addScaledVector(z,p.z)
  const origin = new V(...pair.origin)
  return parts.concat(short.map(({center,enter,leave}) => ({
    center: rotate(center).add(origin), enter: rotate(enter), leave: rotate(leave)
  })))
}

export function assemble(parts: Piece[], pair: Pair, t: number): Piece[] {
  if (t === 1) return parts
  const shift = new V(...pair.offset).multiplyScalar(1-t)
  return parts.map((p,i) => i<COUNT ? p : {...p, center:p.center.clone().add(shift)})
}
