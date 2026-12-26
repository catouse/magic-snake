import type { Vector3 as V } from 'three'
import type { Piece } from '../model/snake.ts'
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
      const inner = side === 3 && i > 0 || side === 4 && i < parts.length - 1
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
  return result.sort((a, b) => a.depth - b.depth)
}
