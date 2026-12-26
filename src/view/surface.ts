import type { Vector3 as V } from 'three'
import type { Piece } from '../model/snake.ts'
import { COUNT } from '../model/snake.ts'
import { faces } from '../model/view.ts'

export const TILE = 192
export const GAP = 4
export const ROW = TILE * 1.5 + 2 * GAP
export const COLUMN = TILE + 2 * GAP
export type Face = {
  i: number, points: V[], normal: V, shade: number, depth: number,
  sx: number, sy: number, w: number, h: number, tri: boolean, inner: boolean
}

// Atlas columns contain the triangular side, the long face and the joint cap.
export function surfaces(parts: Piece[], right: V, up: V, normal: V, fixed = 0) {
  const result: Face[] = []
  parts.forEach((part, i) => {
    const depth = part.center.dot(normal) + .0001 * (part.leave.dot(normal) - part.enter.dot(normal))
    for (const { n, side, points } of faces(part)) {
      if (n.dot(normal) < 0.0001) continue
      // In an assembly the 36th and 37th pieces belong to different rulers.
      const inner = side === 3 && i > 0 && i !== COUNT ||
        side === 4 && i < parts.length - 1 && i+1 !== COUNT
      if (inner && (!fixed || (side === 3 ? i : i+1) !== fixed)) continue
      const shade = .96 + n.dot(up) * .13 - n.dot(right) * .09 - (i < fixed - 1 ? .16 : 0)
      result.push({
        i, points, normal: n, depth, shade,
        sx: GAP + (side < 2 ? 0 : side === 2 ? COLUMN : 2 * COLUMN),
        sy: GAP + i % 6 * ROW,
        w: TILE, h: side === 2 ? TILE * Math.SQRT2 : TILE, tri: side < 2, inner
      })
    }
  })
  // Keep the axle visible between the two caps while the joint has play.
  if (fixed) {
    const held = parts[fixed-1], moving = parts[fixed]
    const axis = held.leave
    const base = held.center.clone().addScaledVector(axis, .5)
    const end = moving.center.clone().addScaledVector(axis, -.5)
    if (end.distanceToSquared(base) > 1e-12) {
      const rim = (k: number) => held.enter.clone().multiplyScalar(.21).applyAxisAngle(axis, k*Math.PI/4)
      const depth = (base.dot(normal) + end.dot(normal)) / 2
      for (let k = 0; k < 8; k++) {
        const n = rim(k+.5).normalize()
        if (n.dot(normal) < .0001) continue
        const a = rim(k), b = rim(k+1)
        result.push({
          i: fixed-1, normal: n, depth, shade: .75, inner: true, tri: false,
          points: [base.clone().add(a), base.clone().add(b), end.clone().add(b), end.clone().add(a)],
          sx: GAP + 2*COLUMN, sy: GAP + (fixed-1)%6*ROW, w: TILE, h: TILE
        })
      }
    }
  }
  return result.sort((a, b) => a.depth - b.depth)
}
