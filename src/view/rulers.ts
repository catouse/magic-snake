import { Quaternion, Vector3 as V } from 'three'
import { assemble } from '../model/pair.ts'
import type { Pair } from '../model/pair.ts'
import { COUNT, SHORT_COUNT, vertices } from '../model/snake.ts'
import type { Piece } from '../model/snake.ts'
import { framing, orientation, toView } from '../model/view.ts'
import type { View } from '../model/view.ts'
import type { Shot } from './draw.ts'
import { zoom } from './reorient.ts'

const front:View=[1,0,0,0,1,0]
const ease=(t:number)=>t*t*(3-2*t)

// Put both views in camera coordinates. A solved ruler may have been
// built from either end, so use its actual first prism as the local frame.
function body(parts:Piece[], eye:Quaternion, origin:V) {
  if (!parts.length) return
  const center=parts.reduce((sum,p)=>sum.add(p.center),new V()).divideScalar(parts.length)
  const {enter:x,leave:y}=parts[0]
  const axes=orientation([x.x,x.y,x.z,y.x,y.y,y.z])
  return {parts,center,axes,position:center.clone().sub(origin).applyQuaternion(eye),rotation:eye.clone().multiply(axes)}
}
type Body=NonNullable<ReturnType<typeof body>>

function layout(parts:Piece[], shot:Shot, distance:number) {
  const bounds=framing(parts.flatMap(vertices),shot.view,distance)
  const eye=orientation(shot.view).invert()
  const split=parts.length===SHORT_COUNT ? 0 : COUNT
  const long=body(parts.slice(0,split),eye,bounds.center)
  const short=body(parts.slice(split),eye,bounds.center)
  return {bounds,long,short}
}

// An absent ruler waits just beyond the edge on its own side of the
// assembly. During a swap the long ruler leaves to the left.
function outside(b:Body, other:Body|undefined, shot:Shot) {
  const side=other ? b.position.clone().sub(other.position) : new V(b.parts.length===COUNT?-1:1,0,0)
  const horizontal=Math.abs(side.x)>=Math.abs(side.y)
  const axis=horizontal?'x':'y', sign=Math.sign(side[axis]) || 1
  const edge=((horizontal?shot.width:shot.height)/2+8)/shot.scale
  const rotation=b.rotation.clone().multiply(b.axes.clone().invert())
  let shift=0
  for (const p of b.parts.flatMap(vertices)) {
    p.sub(b.center).applyQuaternion(rotation).add(b.position)
    shift=Math.max(shift,edge*(1-p.z/shot.distance)-sign*p[axis])
  }
  const position=b.position.clone()
  position[axis]+=sign*shift
  return {...b,position}
}

// Interpolate a single rigid transform per ruler, never its individual
// joints. Colours and the distance between consecutive prisms stay fixed.
function path(a:Body,b:Body) {
  const local=a.axes.clone().invert()
  const angle=a.rotation.angleTo(b.rotation)
  function at(t:number) {
    const center=a.position.clone().lerp(b.position,t)
    const rotation=a.rotation.clone().slerp(b.rotation,t).multiply(local)
    return a.parts.map(p=>({
      center:p.center.clone().sub(a.center).applyQuaternion(rotation).add(center),
      enter:p.enter.clone().applyQuaternion(rotation),leave:p.leave.clone().applyQuaternion(rotation)
    }))
  }
  return {angle,at}
}

// Pull out of the last close-up, move the two independent rulers in one
// scene, then approach the next seam. Back from a join first retraces the
// actual assembly offset, including a partially played slide.
export function changeRulers(from:Shot,before:Piece[],to:Shot,after:Piece[],split?:{pair:Pair,amount:number}) {
  const start=split ? assemble(before,split.pair,0) : before
  const distance=Math.max(from.distance,to.distance,32)
  const a=layout(start,from,distance), b=layout(after,to,distance)
  const {width,height}=to
  const holdingLong=a.long && b.long && path(a.long,b.long)
  const holdingShort=a.short && b.short && path(a.short,b.short)
  // An elbow can project farther halfway through the turn than it does
  // at either end. Size the whole sweep before placing the other ruler.
  let w=Math.max(a.bounds.width,b.bounds.width), h=Math.max(a.bounds.height,b.bounds.height)
  for (const held of [holdingLong,holdingShort]) if (held && held.angle>.01) {
    for (let k=1;k<16;k++) for (const p of held.at(k/16).flatMap(vertices)) {
      const scale=2*distance/(distance-p.z)
      w=Math.max(w,Math.abs(p.x)*scale)
      h=Math.max(h,Math.abs(p.y)*scale)
    }
  }
  const scale=Math.max(.1,Math.min((width-48)/w,(height-40)/h))
  const wide={view:front,origin:new V(),width,height,scale,distance}
  const long=holdingLong ?? (a.long ? path(a.long,outside(a.long,a.short,wide)) : b.long && path(outside(b.long,b.short,wide),b.long))
  const short=holdingShort ?? (a.short ? path(a.short,outside(a.short,a.long,wide)) : b.short && path(outside(b.short,b.long,wide),b.short))
  const separate=split ? Math.round(600*split.amount) : 0
  const travel=720+Math.round(540*Math.max(long?.angle??0,short?.angle??0)/Math.PI)
  const approach=340, leave=separate+approach, arrive=leave+travel, duration=arrive+approach
  const first={...wide,view:from.view,origin:a.bounds.center}
  const last={...wide,view:to.view,origin:b.bounds.center}
  // Align the short ruler before the long one gets close to it. On
  // the way back, clear the long ruler before turning the short one.
  const entering=holdingShort && !a.long && b.long
  const leaving=holdingShort && a.long && !b.long
  function move(t:number) {
    const early=ease(Math.min(1,t/.68)), late=ease(Math.max(0,(t-.32)/.68))
    const l=long?.at(entering ? late : leaving ? early : ease(t))??[]
    const s=short?.at(entering ? early : leaving ? late : ease(t))??[]
    return l.concat(s)
  }
  function frame(ms:number,dest:Shot,magnification=1):Shot & {pieces?:Piece[]} {
    if (ms>=duration) return dest
    // Keep a drag or a viewport rotation continuous at the boundary
    // between camera coordinates and the destination ruler's axes.
    const ratio=magnification*Math.min(dest.width/width,dest.height/height)
    if (ms>=arrive) return {...zoom({...last,scale:scale*ratio},dest,ease((ms-arrive)/approach)),pieces:after}
    const shot=split && ms<separate ? {...from,pieces:assemble(before,split.pair,split.amount*(1-ease(ms/separate)))} :
      ms<leave ? {...zoom(from,first,ease((ms-separate)/approach)),pieces:start} :
      {...wide,pieces:move((ms-leave)/travel)}
    shot.width=dest.width
    shot.height=dest.height
    shot.scale*=ratio
    if (dest.view!==to.view) {
      const drag=orientation(to.view).invert().multiply(orientation(dest.view))
      shot.view=toView(orientation(shot.view).multiply(drag))
    }
    return shot
  }
  return {frame,duration,pullBack:leave,aligned:0,rulers:true}
}
