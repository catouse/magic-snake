import { Quaternion, Vector3 } from 'three'
import { cameraDistance, framing, orientation, toView } from '../model/view.ts'
import type { View } from '../model/view.ts'
import type { Shot } from './draw.ts'

const ease = (t:number) => t*t*(3-2*t)

// Fit the complete fold. Tall shapes can use the space between the corner
// controls instead of losing the full height of the toolbar on both sides.
export function overviewScale(w:number,h:number,width:number,height:number) {
  const margin=Math.min(66,h*.24)
  return Math.max(.1,
    Math.min((w-56)/width,(h-2*margin)/height),
    Math.min((w-440)/width,(h-40)/height))
}

// Blend the two screen projections at a fixed angle. Interpolating the
// world-space centres directly would swing a distant joint off the screen.
function zoom(a:Shot, b:Shot, t:number):Shot {
  const scale=a.scale+(b.scale-a.scale)*t
  const distance=a.distance+(b.distance-a.distance)*t
  return {...b, scale, distance, origin:a.origin.clone().lerp(b.origin,t*b.scale/scale)}
}

// The ruler stays rigid throughout the turn. Continuous playback also
// approaches the seam. A paused lesson can keep the aligned shot instead.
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
  const pullBack=continuous && (from.pan || offset>1 || Math.abs(from.scale-fit(from))>.001) ? 420 : 0
  const turn=550+Math.round(Math.abs(path.arc)/Math.PI*1350)
  const aligned=pullBack+turn
  const approach=aligned+180
  const duration=approach+420

  function frame(ms:number, dest:Shot, magnification=1, stop=false):Shot {
    if (ms>=duration || stop && ms>=aligned) return dest
    const t=Math.max(0,Math.min(1,(ms-pullBack)/turn))
    const view=t===0 ? from.view : t===1 ? dest.view : path.at(ease(t))
    const b=view===target ? alignedBounds : framing(points,view,distance)
    // A vertical sweep can make a horizontal ruler tiny in landscape.
    // Ease back to a readable whole-ruler view as the rotation slows.
    const wide=fit(dest), final=fit(dest,alignedBounds.width,alignedBounds.height)
    const settle=ease(Math.max(0,(t-.7)/.3))
    const scale=stop ? wide : wide+(final-wide)*settle
    const full={...dest,view,distance,origin:b.center,scale:Math.min(scale,fit(dest,b.width,b.height))*magnification}
    if (ms<pullBack) {
      const t=ease(ms/pullBack)
      const shot=zoom(from,full,t)
      if (from.pan) shot.pan={x:from.pan.x*(1-t),y:from.pan.y*(1-t)}
      return shot
    }
    // Leave room for the moving tail before stopping, never after Continue.
    if (stop && settle>0) return zoom(full,{...dest,view},settle)
    if (ms>approach) return zoom(full,dest,ease((ms-approach)/(duration-approach)))
    return full
  }
  return {frame, duration, pullBack, aligned}
}
