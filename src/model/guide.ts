import { Vector3 as V } from 'three'
import { geometry, hinge, locate, rotated, vertices } from './snake.ts'
import type { Move, Piece, Pose } from './snake.ts'
import { basis, bestView, cameraDistance, framing, START_VIEW } from './view.ts'
import type { View } from './view.ts'

export function gripPoint(parts: Piece[], j: number) {
  const { axis, pivot } = hinge(parts, j)
  return pivot.addScaledVector(axis, -.68).addScaledVector(parts[j - 1].enter, -.44)
}

// Include the landmark, the counting path, and two or more neighbours
// beyond the goal so the end of the close-up doesn't reveal the answer.
export function countRange(ref:ReturnType<typeof locate>,size:number):[number,number] {
  const span=Math.max(8,ref.distance+2)
  return [Math.max(0,ref.start-(ref.direction>0?1:span)),
    Math.min(size,ref.start+(ref.direction>0?span:1))]
}

// Test the sight line to an annotation against the actual triangular prisms.
// Ignore the two pieces joined by this seam and allow for the rounded rim.
export function obscured(parts: Piece[], j: number, point: V, eye: V) {
  const offset = new V(), axis = new V(), negative = new V()
  for (let i = 0; i < parts.length; i++) {
    if (i === j - 1 || i === j) continue
    const { center, enter, leave } = parts[i]
    offset.subVectors(point, center)
    const distance = offset.dot(eye)
    if (distance > .87 || offset.lengthSq() - distance * distance > .75) continue
    let near = 0, far = Infinity
    function clip(normal: V, limit: number) {
      const speed = eye.dot(normal), gap = limit - offset.dot(normal)
      if (Math.abs(speed) < 1e-8) {
        if (gap < 0) far = -1
      } else if (speed > 0) far = Math.min(far, gap / speed)
      else near = Math.max(near, gap / speed)
    }
    for (const direction of [enter, leave, axis.crossVectors(enter, leave)]) {
      clip(direction, .497)
      clip(negative.copy(direction).negate(), .497)
      if (near >= far) break
    }
    if (near >= far) continue
    clip(axis.subVectors(enter, leave), -.001)
    if (near + .001 < far) return true
  }
  return false
}

// Keep the entire counting sequence in one view, including the starting
// landmark. Prefer the usual overview unless a fold hides a marker.
export function countView(pose: Pose, j: number, previous?: number): View {
  const initial = bestView(pose)
  const { start, distance, direction } = locate(j,previous,pose)
  if (!distance) return initial
  const parts = geometry(pose)
  const points=parts.flatMap(vertices), lens=cameraDistance(points)
  const path: { k: number, p: V }[] = []
  for (let i=0; i<=distance; i++) {
    const k = start + i*direction
    if (k && k < parts.length) path.push({ k, p: hinge(parts,k).pivot })
  }
  function score(view:View, normal:V) {
    let cost = 0
    const {center}=framing(points,view,lens)
    const eye=center.clone().addScaledVector(normal,lens)
    const marks:V[]=[]
    for (const {k,p} of path) {
      if (obscured(parts,k,p,eye.clone().sub(p).normalize())) cost += k === j ? 10000 : 100
      const mark=p.clone().sub(center)
      const z=mark.dot(normal)
      mark.addScaledVector(normal,-z).multiplyScalar(lens/(lens-z))
      for (const prev of marks) {
        const gap=mark.distanceTo(prev)
        cost+=gap<.24 ? 100 : Math.max(0,.44-gap)*16
      }
      marks.push(mark)
    }
    return cost
  }
  const { normal, right } = basis(initial)
  let cost = score(initial,normal), best = initial
  if (!cost) return initial
  // Refine only if a marker is still hidden or too close to another one.
  for (const samples of [128,2048]) {
    for (let i=0; i<samples; i++) {
      const z = 1-(2*i+1)/samples, a = i*Math.PI*(3-Math.sqrt(5))
      const s = Math.sqrt(1-z*z)
      const eye = new V(s*Math.cos(a),s*Math.sin(a),z)
      const loss = 1-eye.dot(normal) + Math.abs(eye.dot(right))
      if (loss >= cost) continue
      const r = right.clone().addScaledVector(eye,-eye.dot(right)).normalize()
      const u = new V().crossVectors(eye,r)
      const candidate:View=[r.x,r.y,r.z,u.x,u.y,u.z]
      const next = score(candidate,eye)+loss
      if (next >= cost) continue
      cost = next
      best = candidate
    }
    if (cost<100) break
  }
  return best
}

// Pick one camera for the entire turn. Check the seam, the grip and the
// moving piece before and after the turn, then at intermediate angles.
export function turnView(parts: Piece[], move: Move): View {
  const j = move[0]
  const { axis, pivot } = hinge(parts, j)
  const grip = gripPoint(parts, j)
  const points=parts.flatMap(vertices), lens=cameraDistance(points)
  const { enter, leave } = parts[j - 1]
  const face = new V().crossVectors(enter, leave).multiplyScalar(j % 2 ? 1 : -1)
  const tangent = enter.clone().add(leave).normalize()
  const checks = [0, 1, .5, .25, .75, .125, .375, .625, .875].map(t => {
    const shape = rotated(parts, move, t)
    const p = shape[j]
    const tip = p.center.clone().addScaledVector(p.enter, -1/6).addScaledVector(p.leave, 1/6)
    return { shape, tip, t }
  })
  let best: View = START_VIEW, cost = Infinity
  for (const angle of [0, Math.PI, .44, Math.PI - .44, 1.23, Math.PI - 1.23, -.44, .44 - Math.PI, -1.23, 1.23 - Math.PI]) {
    for (const tilt of [.48, .86, .24, 1.26, -.48, -.24, -.86, -1.26]) {
      const n = face.clone().multiplyScalar(Math.cos(angle))
        .addScaledVector(enter, Math.sin(angle)).addScaledVector(axis, tilt).normalize()
      const r = tangent.clone().addScaledVector(n, -tangent.dot(n)).normalize()
      // Prefer triangular faces, with the held side at screen left.
      let score = Math.abs(angle) * .45 + Math.abs(Math.abs(tilt) - .48) + (tilt < 0 ? 2 : 0)
      score += Math.max(0, .33 - axis.dot(r)) * 9 + Math.abs(n.dot(enter)) * 1.1
      if (score>=cost) continue
      const eye=pivot.clone().addScaledVector(n,lens)
      const holdRay=eye.clone().sub(grip).normalize()
      for (const { shape, tip, t } of checks) {
        if (score >= cost) break
        if (obscured(shape, j, pivot, n)) score += t === 0 ? 10000 : t === 1 ? 1800 : 80
        if (obscured(shape, j, grip, n) || obscured(shape, j, grip, holdRay)) score += t === 0 || t === 1 ? 220 : 18
        if (obscured(shape, j, tip, n) || obscured(shape, j, tip, eye.clone().sub(tip).normalize()))
          score += t === 0 || t === 1 ? 34 : 15
      }
      if (score >= cost) continue
      const u = new V().crossVectors(n, r)
      const candidate:View=[r.x,r.y,r.z,u.x,u.y,u.z]
      // At the alignment stop the camera is aimed at the whole ruler.
      const wide=framing(points,candidate,lens).center.addScaledVector(n,lens)
      if (obscured(parts,j,pivot,wide.sub(pivot).normalize())) score+=12
      if (score>=cost) continue
      cost = score
      best = candidate
      if (cost === 0) return best
    }
  }
  return best
}
