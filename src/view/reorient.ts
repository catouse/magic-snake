import { Quaternion, Vector3 } from 'three'
import { cameraDistance, framing, orientation, toView } from '../model/view.ts'
import type { View } from '../model/view.ts'
import type { Shot } from './draw.ts'

const ease = (t:number) => t*t*(3-2*t)

// Blend the two screen projections at a fixed angle. Interpolating the
// world-space centres directly would swing a distant joint off the screen.
function zoom(a:Shot, b:Shot, t:number):Shot {
  const scale=a.scale+(b.scale-a.scale)*t
  const distance=a.distance+(b.distance-a.distance)*t
  return {...b, scale, distance, origin:a.origin.clone().lerp(b.origin,t*b.scale/scale)}
}

// The ruler stays rigid throughout this sequence. Only once both the
// turn and the approach have finished may the lesson advance the hinge.
export function reorient(from:Shot, target:View, points:Vector3[], continuous:boolean, distance=cameraDistance(points)) {
  const start=orientation(from.view), end=orientation(target)
  const angle=start.angleTo(end)
  if (angle<.01) return
  const delta=start.clone().invert().multiply(end)
  const axis=new Vector3(delta.x,delta.y,delta.z).normalize()
  if (delta.w<0) axis.negate()

  // Near a half turn either direction is possible. Prefer the arc that
  // keeps a long tail visible instead of pointing it straight at the eye.
  function sweep(arc:number) {
    const at=(t:number)=>toView(start.clone().multiply(new Quaternion().setFromAxisAngle(axis,arc*t)))
    let width=0, height=0, shortest=Infinity
    for (let i=0;i<=16;i++) {
      const b=framing(points,at(i/16),distance)
      width=Math.max(width,b.width)
      height=Math.max(height,b.height)
      shortest=Math.min(shortest,Math.hypot(b.width,b.height))
    }
    return {at,width,height,shortest,arc}
  }
  let path=sweep(angle)
  if (angle>=Math.PI*8/9) {
    const other=sweep(angle-2*Math.PI)
    if (other.shortest>path.shortest*1.1) path=other
  }

  // Keep the ruler in frame throughout the arc, with room for the controls.
  function fit(shot:Shot, width=path.width, height=path.height) {
    const margin=Math.min(60,shot.height*.18)
    return Math.max(.1,Math.min((shot.width-56)/width,(shot.height-2*margin)/height))
  }
  const alignedBounds=framing(points,target,distance)
  const {center}=framing(points,from.view,distance)
  const offset=center.distanceTo(from.origin)*from.scale
  const pullBack=continuous && (offset>1 || Math.abs(from.scale-fit(from))>.001) ? 420 : 0
  const turn=550+Math.round(Math.abs(path.arc)/Math.PI*1350)
  const aligned=pullBack+turn
  const approach=aligned+180
  const duration=approach+420

  function frame(ms:number, dest:Shot, magnification=1):Shot {
    if (ms>=duration) return dest
    const t=Math.max(0,Math.min(1,(ms-pullBack)/turn))
    // Once aligned the child can inspect the whole ruler before zooming in.
    const view=t===0 ? from.view : t===1 ? dest.view : path.at(ease(t))
    const b=view===target ? alignedBounds : framing(points,view,distance)
    // A vertical sweep can make a horizontal ruler tiny in landscape.
    // Ease back to a readable whole-ruler view as the rotation slows.
    const wide=fit(dest), final=fit(dest,alignedBounds.width,alignedBounds.height)
    const scale=wide+(final-wide)*ease(Math.max(0,(t-.7)/.3))
    const full={...dest,view,distance,origin:b.center,scale:Math.min(scale,fit(dest,b.width,b.height))*magnification}
    if (ms<pullBack) return zoom(from,full,ease(ms/pullBack))
    if (ms>approach) return zoom(full,dest,ease((ms-approach)/(duration-approach)))
    return full
  }
  return {frame, duration, pullBack, aligned}
}
