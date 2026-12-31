import { Quaternion, Vector3 } from 'three'
import type { Move, Piece } from '../model/snake.ts'
import { cameraDistance, framing, orientation, toView } from '../model/view.ts'
import type { View } from '../model/view.ts'
import { projection } from './draw.ts'
import type { Shot } from './draw.ts'

const ease = (t:number) => t*t*(3-2*t)

// Adjacent steps share a landing pose. Keep the exact hinge path so that
// changing direction mid-transition also reverses the clearance movement.
export type Fold = {parts:Piece[],move:Move,from:number,to:0|1,ms:number}

export function foldAmount(f:Fold,left:number) {
  return f.from+(f.to-f.from)*ease(1-left/f.ms)
}

// The most recently requested hinge is last to play. If the user goes
// back, cancel just its unplayed part and start from the visible angle.
export function queueFold(folds:Fold[],left:number,parts:Piece[],move:Move,from:number,to:0|1) {
  const last=folds[0]
  if (last?.move===move && last.to!==to) {
    from=foldAmount(last,Math.min(left,last.ms))
    left=Math.max(0,left-last.ms)
    folds.shift()
  }
  if (from!==to) {
    const ms=Math.ceil(260*Math.abs(move[1]*(to-from)))
    folds.unshift({parts,move,from,to,ms})
    left+=ms
  }
  return left
}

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
export function zoom(a:Shot, b:Shot, t:number):Shot {
  const scale=a.scale+(b.scale-a.scale)*t
  const distance=a.distance+(b.distance-a.distance)*t
  const shot={...b, scale, distance, origin:a.origin.clone().lerp(b.origin,t*b.scale/scale)}
  if (a.pan || b.pan) shot.pan={
    x:(a.pan?.x??0)*(1-t)+(b.pan?.x??0)*t,
    y:(a.pan?.y??0)*(1-t)+(b.pan?.y??0)*t
  }
  return shot
}

// The ruler stays rigid throughout the turn. Continuous playback also
// approaches the seam. A paused lesson can keep the aligned shot instead.
export function reorient(from:Shot, target:View, points:Vector3[], continuous:boolean, distance=cameraDistance(points), turnMs?:number) {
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
  const turn=turnMs??550+Math.round(Math.abs(path.arc)/Math.PI*1350)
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
    const {width,height}=dest
    const full={width,height,view,distance,origin:b.center,scale:Math.min(scale,fit(dest,b.width,b.height))*magnification}
    if (ms<pullBack) return zoom(from,full,ease(ms/pullBack))
    // Leave room for the moving tail before stopping, never after Continue.
    if (stop && settle>0) return zoom(full,{...dest,view},settle)
    if (ms>approach) return zoom(full,dest,ease((ms-approach)/(duration-approach)))
    return full
  }
  return {frame, duration, pullBack, aligned}
}

// Follow a shared seam between close-ups. Counting shots use a screen
// crop, so interpolating just the camera centre would lose the seam.
export function refocus(from:Shot, to:Shot, pivot:Vector3, points:Vector3[]) {
  const start=orientation(from.view), end=orientation(to.view)
  const angle=start.angleTo(end)
  const a=projection(from).project(pivot), b=projection(to).project(pivot)
  const visible=(p:Vector3,s:Shot)=>p.x>=0 && p.y>=0 && p.x<=s.width && p.y<=s.height
  // A change of ends needs the full pull-back and approach times, even
  // when the screen exercise uses a quicker rotation than a real ruler.
  const distant=!visible(a,from) || !visible(b,to)
  const turnMs=420+Math.round(600*angle/Math.PI)
  const wide=distant && reorient(from,to.view,points,true,to.distance,turnMs)
  const duration=wide ? wide.duration : distant ? 840 : turnMs
  function frame(ms:number, dest:Shot):Shot {
    if (ms<=0 && from.width===dest.width && from.height===dest.height) return from
    if (ms>=duration) return dest
    // Apply a drag relative to the moving camera. Recalculating the
    // shortest arc part way through a half turn can reverse its direction.
    const drag=dest.view!==to.view && end.clone().invert().multiply(orientation(dest.view))
    if (wide) {
      const shot=wide.frame(ms,{...dest,view:to.view})
      if (drag) shot.view=toView(orientation(shot.view).multiply(drag))
      return shot
    }
    const t=ease(ms/duration)
    const shot=zoom(from,dest,t)
    const rotation=start.clone().slerp(end,t)
    if (drag) rotation.multiply(drag)
    shot.view=toView(rotation)
    shot.scale*=1-(distant ? .65 : .25*angle/Math.PI)*4*t*(1-t)
    // Anchor the orbit to the seam even when the viewport changes size.
    shot.pan=undefined
    const p=projection(shot).project(pivot), q=projection(dest).project(pivot)
    shot.pan={x:a.x+(q.x-a.x)*t-p.x,y:a.y+(q.y-a.y)*t-p.y}
    return shot
  }
  return {frame,duration,pullBack:0,aligned:0}
}
