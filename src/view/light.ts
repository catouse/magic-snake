import { Vector3 as V } from 'three'
import { gripPoint } from '../model/guide.ts'
import { hinge, vertices } from '../model/snake.ts'
import type { Piece } from '../model/snake.ts'
import type { Face } from './surface.ts'

export const KEY_LIGHT = new V(-.445,.85,.285).normalize()
export const FIXED_OPACITY = .77

function smooth(t:number) {
  const a=Math.max(0,Math.min(1,t))
  return a*a*(3-2*a)
}

// The outline of a projected triangular prism has four possible edge
// directions. Measure how far inside it a marker falls, fading across the
// edge so a slight change of view doesn't switch a whole piece on or off.
const edges = [[0,1],[0,2],[1,2],[0,3]]
function cover(part:Piece, point:V, eye:V) {
  const v=vertices(part), axis=new V()
  let inside=Infinity
  for (const [a,b] of edges) {
    axis.subVectors(v[a],v[b]).cross(eye)
    if (axis.lengthSq()<1e-10) continue
    axis.normalize()
    const marker=point.dot(axis)
    let lo=Infinity, hi=-Infinity
    for (const p of v) {
      const d=p.dot(axis)
      lo=Math.min(lo,d)
      hi=Math.max(hi,d)
    }
    inside=Math.min(inside,marker-lo,hi-marker)
  }
  return smooth((inside+.12)/.23)
}

// A prism's centre of mass is inside the coloured half of its enclosing cube.
// Its projection stays distinct from the opposite wedge on a tight fold.
export function lighting(parts: Piece[], right: V, up: V, normal: V, joint = 0, eye?:V) {
  const centers = parts.map(p=>p.center.clone().addScaledVector(p.leave,1/6).addScaledVector(p.enter,-1/6))
  const light = right.clone().multiplyScalar(KEY_LIGHT.x).addScaledVector(up,KEY_LIGHT.y).addScaledVector(normal,KEY_LIGHT.z)
  const depths = centers.map(p=>p.dot(normal))
  const front = Math.max(...depths), span = front-Math.min(...depths)
  const distance = depths.map(z=>(front-z)/(span+1.8))
  const working = (i:number) => joint>0 && (i===joint-1 || i===joint)
  const targets = joint ? [gripPoint(parts,joint), hinge(parts,joint).pivot, centers[joint]].map(point=>({
    point, ray:eye ? eye.clone().sub(point).normalize() : normal
  })) : []
  const delta=new V()
  // Keep the working seam readable through any piece dragged in front.
  // Apply this independently of how the shell itself transmits light.
  const visibility = centers.map((p,i)=>{
    if (!joint || working(i)) return 1
    let overlap=0
    for (const {point,ray} of targets) {
      const dz=delta.subVectors(p,point).dot(ray)
      if (dz<=0 || delta.lengthSq()-dz*dz>1.44) continue
      overlap=Math.max(overlap,smooth(dz/.65)*cover(parts[i],point,ray))
    }
    return 1-.78*overlap
  })

  // Approximate the solid angle occupied by neighbouring pieces in the
  // hemisphere over a face. A corner in a fold gets less light than an open
  // edge. The falloff is continuous, including during a turn or a slide.
  // All samples of one prism share the same shortlist. A corner is at most
  // sqrt(.75) from the centre; the shadow falls to zero at sqrt(5).
  const neighbors:V[]=[]
  const reach2=(Math.sqrt(.75)+Math.sqrt(5))**2
  let owner=-1, count=0
  function exposure(i:number, point:V, normal:V) {
    if (owner!==i) {
      owner=i
      count=0
      for (let k=0;k<centers.length;k++) {
        if (k!==i && parts[i].center.distanceToSquared(centers[k])<=reach2) neighbors[count++]=centers[k]
      }
    }
    let shadow=0
    for (let k=0;k<count;k++) {
      const p=neighbors[k]
      const x=p.x-point.x, y=p.y-point.y, z=p.z-point.z
      const d2=x*x+y*y+z*z
      if (d2>=5) continue
      const height=normal.x*x+normal.y*y+normal.z*z
      if (height<=0) continue
      const inv=1/Math.sqrt(d2)
      const lit=Math.max(0,(light.x*x+light.y*y+light.z*z)*inv)
      shadow+=height*inv*(.26+.52*lit*lit)*(1-d2/5)**2/(.27+d2)
    }
    return (working(i) ? 1.28 : 1-.46*distance[i])/(1+shadow*1.23)
  }

  // Canvas previews and the non-WebGL renderer sample the same light once
  // per face, in place of per-vertex shading and a depth buffer.
  const opacity=visibility.map((v,i)=>v*(working(i) ? .99 : i<joint ? FIXED_OPACITY : .97-.07*distance[i]))
  const center = new V()
  function shade({i,points,normal:n}: Face) {
    center.set(0,0,0)
    for (const p of points) center.add(p)
    center.divideScalar(points.length)
    const sky=.39+.14*Math.max(0,n.dot(up))+.18*Math.max(0,n.dot(normal))
    const lamp=sky+1.06*Math.max(0,n.dot(light))
    return Math.min(1.24,(lamp*exposure(i,center,n))**(1/2.2))
  }
  return {opacity, exposure, shade, working, depths, visibility}
}
