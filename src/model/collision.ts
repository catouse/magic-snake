import { Vector3 as V } from 'three'
import { COUNT, geometry, hinge, needsClearance, next, overhang, QUARTER, straight, vertices } from './snake.ts'
import type { Move, Piece, Pose } from './snake.ts'

const EPS = 1e-8
const edges = [[0, 1], [0, 2], [1, 2], [3, 4], [3, 5], [4, 5], [0, 3], [1, 4], [2, 5]]
const faces = [0, 3, 0, 0, 1]
function prism(p: Piece, pivot: V) {
  const points = vertices(p).map(v => v.sub(pivot))
  const { enter, leave } = p
  const w = new V().crossVectors(enter, leave)
  const axes = [w, enter, leave, enter.clone().add(leave)]
  const normals = [w, w, enter, leave, enter.clone().sub(leave)]
  const lines = edges.map(([i, j]) => {
    const u = points[j].clone().sub(points[i])
    return { u, moment: new V().crossVectors(points[i], u) }
  })
  return { points, normals, axes, lines }
}
type Prism = ReturnType<typeof prism>

// Strict separation test, including face and edge contact as legal states.
function separated(a: V[], b: V[], n: V) {
  if (n.lengthSq() < EPS * EPS) return false
  let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity
  for (let i = 0; i < 6; i++) {
    const x = a[i].dot(n), y = b[i].dot(n)
    minA = Math.min(minA, x); maxA = Math.max(maxA, x)
    minB = Math.min(minB, y); maxB = Math.max(maxB, y)
  }
  return minA + EPS >= maxB || minB + EPS >= maxA
}

function overlap(a: Prism, b: Prism) {
  for (const n of a.normals) if (separated(a.points, b.points, n)) return false
  for (const n of b.normals) if (separated(a.points, b.points, n)) return false
  const axis = new V()
  for (const u of a.axes) for (const v of b.axes)
    if (separated(a.points, b.points, axis.crossVectors(u, v))) return false
  return true
}

export function intersects(p: Piece, q: Piece) {
  if (p.center.distanceToSquared(q.center) >= 3 - EPS) return false
  return overlap(prism(p, p.center), prism(q, p.center))
}

// Split a polynomial into monotone intervals at the roots of its derivative.
// Only crossings inside (0,1) matter. Tangencies alone cannot start overlap.
function crossings(c: number[]): number[] {
  while (c.length && !c.at(-1)) c.pop()
  if (c.length < 2) return []
  // For 0 < t < 1 the powers decrease. Prefix sums of one
  // sign therefore certify that the entire polynomial has that sign.
  let sum = 0, positive = false, negative = false
  for (const v of c) {
    sum += v
    if (sum > 0) positive = true
    if (sum < 0) negative = true
  }
  if (!positive || !negative) return []
  if (c.length === 2) return [-c[0] / c[1]]
  function value(t: number) {
    let result = 0
    for (let i = c.length - 1; i >= 0; i--) result = result * t + c[i]
    return result
  }
  const extrema = crossings(c.slice(1).map((k, i) => (i+1) * k))
  const roots: number[] = []
  let start = 0
  for (const end of [...extrema, 1]) {
    const sign = value(start)
    if (sign * value(end) < 0) {
      let lo = start, hi = end
      while (hi - lo > 1e-11) {
        const mid = (lo + hi) / 2
        if (sign * value(mid) > 0) lo = mid
        else hi = mid
      }
      roots.push((lo + hi) / 2)
    } else if (end < 1 && value(end) === 0) roots.push(end)
    start = end
  }
  return roots
}

// A fixed vertex crossing a moving plane (or vice versa), and two
// coplanar edges, are the only events where penetration can change.
// Divide the sweep at their roots, then test each open interval with SAT.
function swept(a: Prism, b: Prism, axis: V, limit: number, travel?: V) {
  const cuts = [0, limit]
  if (travel && limit > QUARTER) cuts.push(QUARTER)
  const temp = new V()
  function roots(x: V, y: V, constant: number, lift: number, x2?: V, y2?: V) {
    // x . R(t)y + x2 . R(t)y2 + constant (Rodrigues' formula)
    let parallel = x.dot(axis) * y.dot(axis)
    let total = x.dot(y)
    let sin = x.dot(temp.crossVectors(axis, y))
    if (x2 && y2) {
      parallel += x2.dot(axis) * y2.dot(axis)
      total += x2.dot(y2)
      sin += x2.dot(temp.crossVectors(axis, y2))
    }
    const cos = total - parallel
    const offset = constant + parallel
    if (travel) {
      // Translating an edge adds travel × R(t)y2 to its moment.
      const cross = y2 && new V().crossVectors(x, travel)
      const dc = cross && y2 ? cross.dot(y2) : 0
      const ds = cross && y2 ? cross.dot(temp.crossVectors(axis, y2)) : 0
      if (lift || dc || ds) {
        // Within a quarter turn u = tan(t/2), so cos, sin and overhang
        // have numerators 1-u², 2u and u-u² over the same 1+u².
        // Clearing the two denominators gives a polynomial of degree ≤ 4.
        for (let at = 0; at < limit; at += QUARTER) {
          const x = at ? sin : cos, y = at ? -cos : sin
          const dx = at ? ds : dc, dy = at ? -dc : ds
          const p = lift + dx, q = 2 * dy, r = lift - dx
          const poly = !dx && !dy
            ? [offset+x, 2*y+lift, offset-x-lift]
            : [offset+x, 2*y+p, 2*offset+q-p, 2*y+r-q, offset-x-r]
          for (const u of crossings(poly)) cuts.push(at + 2 * Math.atan(u))
        }
        return
      }
    }
    const norm2 = sin * sin + cos * cos
    if (norm2 <= EPS || offset * offset > norm2 + EPS) return
    const theta = Math.atan2(sin, cos)
    const phi = Math.acos(Math.min(1, Math.max(-1, -offset / Math.sqrt(norm2))))
    for (let angle of [theta - phi, theta + phi]) {
      if (angle < 0) angle += 2 * Math.PI
      if (angle > EPS && angle < limit - EPS) cuts.push(angle)
    }
  }
  for (let i = 0; i < 5; i++) {
    const n = a.normals[i], m = b.normals[i]
    const ca = -n.dot(a.points[faces[i]]), cb = -m.dot(b.points[faces[i]])
    for (const v of b.points) roots(n, v, ca, travel ? n.dot(travel) : 0)
    for (const v of a.points) roots(v, m, cb, travel ? -m.dot(travel) : 0)
  }
  for (const u of a.lines) for (const v of b.lines) roots(u.u, v.moment, 0, 0, u.moment, v.u)
  cuts.sort((x, y) => x - y)
  const points = b.points.map(() => new V()), normals = b.normals.map(() => new V())
  const axes = b.axes.map(() => new V())
  const rotated = { ...b, points, normals, axes }
  for (let i = 1; i < cuts.length; i++) {
    if (cuts[i] - cuts[i - 1] < EPS) continue
    const angle = (cuts[i] + cuts[i - 1]) / 2
    for (let k = 0; k < 6; k++) points[k].copy(b.points[k]).applyAxisAngle(axis, angle)
    if (travel) for (const p of points) p.addScaledVector(travel, overhang(angle))
    for (let k = 0; k < 5; k++) normals[k].copy(b.normals[k]).applyAxisAngle(axis, angle)
    for (let k = 0; k < 4; k++) axes[k].copy(b.axes[k]).applyAxisAngle(axis, angle)
    if (overlap(a, rotated)) return true
  }
  return false
}

export function collision(pose: Pose, [j, delta]: Move): [number, number] | null {
  const pieces = geometry(pose)
  const { axis, pivot } = hinge(pieces, j)
  const spin = axis.clone().multiplyScalar(Math.sign(delta))
  const travel = needsClearance(pieces, j) ? axis : undefined
  const limit = Math.abs(delta) * QUARTER
  const layers = pieces.map(p => p.center.dot(axis))
  const radii = pieces.map(p => p.center.clone().sub(pivot).cross(axis).length())
  const shapes: Prism[] = []
  const get = (i: number) => shapes[i] ??= prism(pieces[i], pivot)
  for (let i = j - 1; i >= 0; i--) for (let k = j; k < pieces.length; k++) {
    // The square can move into the next layer during a return fold.
    const gap = layers[i] - layers[k]
    if (gap !== 0 && !(travel && gap === 1)) continue
    if (Math.abs(radii[i] - radii[k]) >= Math.SQRT2 - EPS) continue
    if (swept(get(i), get(k), spin, limit, travel)) return [i + 1, k + 1]
  }
  return null
}

export function replay(moves: readonly Move[], count=COUNT) {
  let pose = straight(count)
  for (const move of moves) {
    if (collision(pose, move)) return null
    pose = next(pose, move)
  }
  return pose
}

export function simplify(moves: readonly Move[]): Move[] {
  const result: Move[] = []
  let pose = straight()
  const seen = new Map([[pose.join(''), 0]])
  for (const move of moves) {
    pose = next(pose, move)
    const key = pose.join('')
    const past = seen.get(key)
    if (past === undefined) {
      result.push(move)
      seen.set(key, result.length)
    } else {
      result.length = past
      for (const [state, index] of seen) if (index > past) seen.delete(state)
    }
  }
  return replay(result)?.join('') === pose.join('') ? result : moves.slice()
}
