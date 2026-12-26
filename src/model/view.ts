import { Matrix4, Quaternion, Vector3 as V } from 'three'
import type { Piece, Pose } from './snake.ts'
import { geometry, vertices } from './snake.ts'

/** Screen right and up in the coordinates of the first piece. */
export type View = readonly [number, number, number, number, number, number]
export const START_VIEW: View = [Math.SQRT1_2, Math.SQRT1_2, 0, -Math.SQRT1_2, Math.SQRT1_2, 0]
export function basis(view: View) {
  const right = new V().fromArray(view).normalize()
  const normal = new V().crossVectors(right, new V().fromArray(view, 3)).normalize()
  const up = new V().crossVectors(normal, right)
  return { right, up, normal }
}
export function orientation(view: View) {
  const { right, up, normal } = basis(view)
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, up, normal))
}
export function toView(q: Quaternion): View {
  const r = new V(1, 0, 0).applyQuaternion(q), u = new V(0, 1, 0).applyQuaternion(q)
  return [r.x, r.y, r.z, u.x, u.y, u.z]
}

// Give a completely flat silhouette the same small tilt as its gallery
// picture. A layered shape needs its exact card angle to keep the folds aligned.
export function displayView(parts:Piece[], view:View):View {
  const {normal}=basis(view)
  if (!parts.every(p=>Math.abs(p.enter.dot(normal))<.001 && Math.abs(p.leave.dot(normal))<.001)) return view
  return toView(orientation(view).multiply(orientation([1,0,-.105,0,1,.18])))
}

// Prefer views where the triangle centroids are separated. Maximising the
// bounding rectangle alone tends to show a long straight tail diagonally.
export function bestView(pose: Pose): View {
  if (pose.every(v=>v===0)) return START_VIEW
  const centers=geometry(pose).map(({center,enter,leave})=>
    center.addScaledVector(enter,-1/6).addScaledVector(leave,1/6))
  const average=centers.reduce((v,c)=>v.add(c),new V()).divideScalar(centers.length)
  centers.forEach(c=>c.sub(average))
  let best=START_VIEW, quality=-Infinity
  for (const [x,y,z] of [
    [0,0,1], [1,0,0], [0,1,0],
    [.32,.25,1], [-.34,.28,1], [.3,-.39,1], [-.26,-.35,1],
    [1,.37,.28], [1,-.28,.36], [1,.3,-.29], [1,-.38,-.31],
    [.26,1,.38], [-.34,1,.25], [.39,1,-.28], [-.26,1,-.36]
  ]) {
    const n=new V(x,y,z).normalize()
    const r=new V(1,1,0)
    r.addScaledVector(n,-r.dot(n)).normalize()
    const u=new V().crossVectors(n,r)
    let a=0,b=0,c=0,overlap=0
    const xs:number[]=[], ys:number[]=[]
    for (const p of centers) {
      const x=p.dot(r), y=p.dot(u)
      a+=x*x; b+=x*y; c+=y*y
      for (let j=0;j<xs.length;j++) {
        const d=(x-xs[j])**2+(y-ys[j])**2
        if (d<.55) overlap+=.55-d
      }
      xs.push(x); ys.push(y)
    }
    const score=Math.log1p(a+c)-overlap
    if (score<=quality) continue
    quality=score
    if (Math.hypot(a-c,2*b)>.38*(a+c)) {
      r.applyAxisAngle(n,.5*Math.atan2(2*b,a-c))
      u.crossVectors(n,r)
    }
    best=[r.x,r.y,r.z,u.x,u.y,u.z]
  }
  return best
}

export function bounds(points: V[], view: View) {
  const { right, up, normal } = basis(view)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of points) {
    const x = right.dot(p), y = up.dot(p)
    x0 = Math.min(x0, x); x1 = Math.max(x1, x)
    y0 = Math.min(y0, y); y1 = Math.max(y1, y)
  }
  const center = right.clone().multiplyScalar((x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2)
  return { right, up, normal, center, x0, y0, x1, y1, width: x1 - x0, height: y1 - y0 }
}

export function faces(p: Piece) {
  const { enter: a, leave: b } = p
  const corners = vertices(p)
  const z = new V().crossVectors(a, b)
  return [
    { ids: [0, 1, 2], n: z }, { ids: [3, 5, 4], n: z.clone().negate() },
    { ids: [1, 4, 5, 2], n: a.clone().sub(b).normalize() },
    { ids: [0, 3, 4, 1], n: a.clone().negate() }, { ids: [0, 2, 5, 3], n: b }
  ].map(({ ids, n }, side) => ({ points: ids.map(i => corners[i]), n, side }))
}
