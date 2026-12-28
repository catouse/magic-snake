import { useImperativeHandle, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Ref } from 'preact'
import { Expand, Focus, Rotate3D, ZoomIn } from 'lucide-preact'
import { Quaternion, Vector3 as V } from 'three'
import { hinge, rotated, vertices } from '../model/snake.ts'
import { assemble, shape } from '../model/pair.ts'
import type { Pair } from '../model/pair.ts'
import type { Move, Piece, Pose } from '../model/snake.ts'
import { gripPoint, obscured, turnView } from '../model/guide.ts'
import { cameraDistance, displayView, framing, orientation, START_VIEW, toView } from '../model/view.ts'
import type { View } from '../model/view.ts'
import { atlas, countHint, countShot, painter, projection, seamMarker, seamOutline, snapshot, turnArrow } from './draw.ts'
import type { Shot } from './draw.ts'
import { surfaces } from './surface.ts'
import { overviewScale, reorient } from './reorient.ts'

export type Phase = 'turning' | 'waiting' | 'approaching' | 'playing' | 'idle'

type StageProps = {
  pose: Pose
  pieces?: Piece[]
  view?: View
  tiltFlat?: boolean
  move?: Move
  step?: number
  speed?: number
  pauseAfterTurn?: boolean
  paused?: boolean
  onPhase?: (phase: Phase) => void
  onProgress?: (fraction:number) => void
  seekRef?: Ref<(fraction:number)=>void>
  pair?: Pair
  joining?: boolean
  selected?: number
  previous?: number
  firstSeam?: number
  loop?: boolean
  replay?: number
  editor?: boolean
  focus?: boolean
  range?: [number,number]
  canRepeat?: boolean
  blocked?: [number,number]
  onTurn?: (d:1|-1)=>void
  onPick?: (j: number) => void
  onFinish?: () => void
  onView?: (view: View) => void
  label: string
}

const clamp = (x: number, min: number, max: number) => Math.min(Math.max(x,min),max)
const axisX = new V(1,0,0), axisY = new V(0,1,0)

function Arrow(){
  return <svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
    <path d="M37 37A16.8 16.8 0 0 0 13 15"/>
    <path d="M10 8 7.5 21 21 19Z" fill="currentColor" stroke-width="3.5"/>
  </svg>
}

function drawCountHint(ctx:CanvasRenderingContext2D,hint:NonNullable<ReturnType<typeof countHint>>,first:V){
  const {x,y,dx,dy,tail,offset}=hint
  ctx.save()
  ctx.lineCap=ctx.lineJoin='round'
  function line(width:number){
    ctx.strokeStyle='#fff';ctx.lineWidth=width+3;ctx.stroke()
    ctx.strokeStyle='#084d40';ctx.lineWidth=width;ctx.stroke()
  }
  if(offset){
    ctx.beginPath();ctx.moveTo(first.x,first.y);ctx.lineTo(x,y);line(2)
  }
  ctx.save()
  ctx.translate(x,y);ctx.rotate(Math.atan2(dy,dx))
  ctx.beginPath();ctx.moveTo(-tail,0);ctx.lineTo(-16,0)
  ctx.moveTo(-22,-6);ctx.lineTo(-16,0);ctx.lineTo(-22,6);line(3.5)
  ctx.restore()
  ctx.beginPath();ctx.arc(x,y,11.5,0,Math.PI*2)
  ctx.fillStyle='#086c56';ctx.fill()
  ctx.strokeStyle='#fff';ctx.lineWidth=2.5;ctx.stroke()
  ctx.fillStyle='#fff';ctx.font='bold 16px system-ui';ctx.textAlign='center';ctx.textBaseline='middle'
  ctx.fillText('1',x,y+1)
  ctx.restore()
}

export function Stage(props: StageProps) {
  const host=useRef<HTMLDivElement>(null)
  const model=useRef<HTMLCanvasElement>(null)
  const overlay=useRef<HTMLCanvasElement>(null)
  const arrows=useRef<HTMLDivElement>(null)
  const reverse=useRef(false)
  const swipe=useRef<{pointer:number,x:number,y:number,dir:1|-1}>()
  function rotate(dir:1|-1) {
    const p=latest.current
    if(!p.move || p.canRepeat) p.onTurn?.(reverse.current ? (dir===1?-1:1) : dir)
  }
  const latest=useRef(props)
  latest.current=props
  const [close,setClose]=useState(!!props.move && !props.editor || !!props.focus || !!props.range)
  const [inspecting,setInspecting]=useState(false)
  const [adjusted,setAdjusted]=useState(false)
  const [panned,setPanned]=useState(false)
  const control=useRef<{
    load: () => void, loop: () => void, sync: () => void, home: () => void, zoom: (near: boolean) => void,
    seek: (fraction:number) => void
  } | null>(null)
  useImperativeHandle(props.seekRef??null,()=>fraction=>control.current?.seek(fraction),[])

  useLayoutEffect(()=>{
    const root=host.current!, canvas=model.current!, top=overlay.current!
    const ctx=top.getContext('2d')!
    const paint=painter(canvas,()=>{
      ctx.clearRect(0,0,w,h)
      redraw()
    })
    let disposed=false, raf=0, gestureFrame=0, timer=0
    let parts: Piece[]=[], shown: Piece[]=[]
    let joining: Pair|undefined
    let sample: V[]=[]
    let joint=0, move: Move|undefined, view: View=START_VIEW, preset: View=START_VIEW
    let near=close, zoom=1, shot: Shot, lastView:View|undefined
    let inspect=0, region:V[]=[]
    let pan:Shot['pan']
    let distance=0, initial:ReturnType<typeof framing>
    let framedView:View, full:ReturnType<typeof framing>
    let step: number|undefined, turn: ReturnType<typeof reorient>
    let aligned=false
    let phase:Phase='idle', elapsed=0, last=0, duration=0, amount=0
    let shownAt=-1
    let waitForRelease=false, contextLost=false
    let w=0,h=0
    let hits: V[]=[]
    const covered=new Set<number>()
    const fingers=new Map<number,V>()
    let pinch:{gap:number,zoom:number,x:number,y:number}|undefined
    let drag=0, pressed=0
    function resetFraming(){
      if (!waitForRelease) {fingers.clear();pinch=undefined}
      zoom=1;pan=undefined;setPanned(false)
    }
    function moving(){
      if (fingers.size && drag>4) return true
      if (latest.current.paused || waitForRelease) return false
      return phase==='turning' || phase==='approaching' || (phase==='playing' && amount>0 && amount<1)
    }
    const redraw=()=>{
      if (gestureFrame) {
        cancelAnimationFrame(gestureFrame);gestureFrame=0
        setPanned(!!pan)
      }
      if (disposed || !parts.length || !w || !h) return
      const pin=joint || inspect
      const pivot=pin?hinge(parts,pin).pivot:null
      const turning=phase==='turning'
      const stop=turning && latest.current.pauseAfterTurn
      if (view!==framedView && (region.length || !near || !pivot || stop)) {
        full=view===preset ? initial : framing(sample,view,distance)
        framedView=view
      }
      if (near && region.length) {
        shot=countShot({view,origin:full.center,distance,scale:1,width:w,height:h},region,zoom)
      } else if (near && pivot && !stop) {
        const scale=latest.current.editor?Math.min(w/6.9,h/3.55,172):Math.min(w/9,h/5.2,112)
        shot={view,origin:pivot,distance,scale:scale*zoom,width:w,height:h}
      } else {
        // Orbit at the original magnification. Pull back only to avoid
        // clipping, never zoom in just because the ruler points at us.
        const width=Math.max(full.width,initial.width), height=Math.max(full.height,initial.height)
        const scale=aligned || stop ? overviewScale(w,h,width,height)
          : Math.max(.1,Math.min((w-56)/width,(h-46)/height))
        // Keep the chosen seam visible when zooming into a long ruler.
        const origin=aligned && pivot && zoom>1 ? full.center.clone().lerp(pivot,1-1/(zoom*zoom)) : full.center
        shot={view,origin,distance,scale:scale*zoom,width:w,height:h}
      }
      if (turn && phase!=='waiting') shot=turn.frame(elapsed,shot,zoom,stop)
      if (pan && !turning && (pivot || latest.current.editor)) {
        // Leave the seam clear of the controls along the top and bottom.
        const p=pivot?projection(shot).project(pivot):new V(w/2,h/2)
        const margin=clamp(shot.scale*.8,28,64)
        const mx=Math.min(margin,w/4), my=Math.min(margin+60,h*.36)
        pan.x=clamp(pan.x,Math.min(0,mx-p.x),Math.max(0,w-mx-p.x))
        pan.y=clamp(pan.y,Math.min(0,my-p.y),Math.max(0,h-my-p.y))
        shot.pan=shot.pan?{x:shot.pan.x+pan.x,y:shot.pan.y+pan.y}:pan
      }
      // A camera gesture changes the projection, not the hinge positions.
      if (shownAt!==amount) {
        shown=move ? rotated(parts,move,amount) : joining ? assemble(parts,joining,amount) : parts
        shownAt=amount
      }
      let drawn=paint.draw(shown,shot,turning ? 0 : joint,moving())
      // The overlay stays empty until the new seam comes into view.
      if (turning && elapsed>0 && !paint.pending) return
      ctx.clearRect(0,0,w,h)
      if(paint.pending){
        ctx.save()
        drawn=snapshot(ctx,shown,shot,turning?0:joint)
        ctx.restore()
      }
      if (turning) return
      const {scale}=shot
      const camera=projection(shot)
      const {project}=camera
      const choosing=near && !move && !!(region.length || inspect)
      covered.clear()
      const marker=(point:V,part:Piece)=>choosing?seamMarker(point,part,camera):project(point)
      if (joint || latest.current.onPick || latest.current.previous!==undefined)
        hits=shown.slice(1).map((_,k)=>{
          const {pivot:p}=hinge(shown,k+1)
          if(choosing && camera.eye && obscured(shown,k+1,p,camera.eye.clone().sub(p).normalize()))covered.add(k+1)
          return marker(p,shown[k])
        })
      for(const index of latest.current.blocked??[]){
        const piece=shown[index-1]
        const mark=project(piece.center.clone().addScaledVector(piece.leave,1/6).addScaledVector(piece.enter,-1/6))
        ctx.beginPath();ctx.arc(mark.x,mark.y,clamp(scale*.32,9,36),0,Math.PI*2)
        ctx.strokeStyle='#fff';ctx.lineWidth=7;ctx.stroke()
        ctx.strokeStyle='#b34613';ctx.lineWidth=4;ctx.stroke()
      }
      const {previous,firstSeam}=latest.current
      const middle=joint && pivot ? project(pivot):null
      if(choosing){
        const radius=clamp(scale*.047,3.5,6)
        const hint=previous && firstSeam ? countHint(hits,covered,previous,firstSeam,w,h) : undefined
        if(hint)drawCountHint(ctx,hint,hits[firstSeam!-1])
        for(const [i,p] of hits.entries()){
          if(i+1===previous || i+1===joint || (hint && !hint.offset && i+1===firstSeam) ||
            covered.has(i+1) || p.x<0 || p.x>w || p.y<0 || p.y>h)continue
          ctx.beginPath();ctx.arc(p.x,p.y,radius,0,Math.PI*2)
          ctx.fillStyle='#ffffffed';ctx.fill()
          ctx.strokeStyle='#18483f';ctx.lineWidth=1.8;ctx.stroke()
        }
      }
      if (!turn && previous!==undefined && (!joint || previous!==joint)) {
        const first=shown[0],last=shown.at(-1)!
        const p=previous===0 ? marker(first.center.clone().addScaledVector(first.enter,-.5),first) :
          previous===shown.length ? marker(last.center.clone().addScaledVector(last.leave,.5),last) : hits[previous-1]
        if (p && (!middle || Math.hypot(p.x-middle.x,p.y-middle.y)>Math.max(17,scale*.44))){
          ctx.beginPath();ctx.arc(p.x,p.y,7,0,Math.PI*2)
          ctx.fillStyle='#244b48';ctx.fill()
          ctx.lineWidth=3;ctx.strokeStyle='#fff';ctx.stroke()
        }
      }
      if (!joint || !middle) return
      // Place controls in the same projection as the seam. A camera drag
      // stays on the captured canvas even when crossing an arrow.
      const hand=arrows.current
      const room=clamp(scale*.86+46,60,Math.max(44,(h-(hand?.offsetHeight??72))/2-8))
      const above=middle.y>room+31 || middle.y>h/2
      if(hand && latest.current.onTurn){
        const half=hand.offsetWidth/2+4, pad=hand.offsetHeight/2+3
        const x=clamp(middle.x,half,w-half)
        const y=clamp(middle.y+(above?-room:room),pad,h-pad)
        hand.style.transform='translate3d('+Math.round(x)+'px,'+Math.round(y)+'px,0) translate(-50%,-50%)'
        reverse.current=parts[joint].enter.dot(camera.normal)<-1e-6
      }
      const list=drawn??surfaces(shown,camera.normal,joint,camera.eye)
      const outline = (stroke:string,line:number) => {
        ctx.lineJoin='round'
        ctx.lineCap='round'
        ctx.lineWidth=line+4;ctx.strokeStyle='#fff';ctx.stroke()
        ctx.lineWidth=line;ctx.strokeStyle=stroke;ctx.stroke()
      }
      const guide=(points:V[], visible:[V,V][], ink:string, line:number, kind:'rim'|'arc'|'head')=>{
        // Keep a covered arrowhead intact so the turn direction stays legible.
        ctx.save()
        ctx.globalAlpha=kind==='head' ? .62 : scale<28 ? .5 : .74
        if (scale>=28 && kind!=='head') ctx.setLineDash([line*1.25,line*2.1])
        ctx.beginPath()
        // Start a dash at the tip so a gap cannot detach the arrowhead.
        const path=kind==='arc' ? points.slice().reverse() : points
        path.forEach((v,i)=>i===0?ctx.moveTo(v.x,v.y):ctx.lineTo(v.x,v.y))
        if (kind==='rim') ctx.closePath()
        outline(ink,line*(kind==='head' ? .8 : .63))
        ctx.restore()
        ctx.beginPath()
        let last:V|undefined
        for (const [a,b] of visible) {
          if (a!==last) ctx.moveTo(a.x,a.y)
          ctx.lineTo(b.x,b.y)
          last=b
        }
        outline(ink,line)
      }
      const {corners,visible}=seamOutline(shown,joint,camera,list)
      guide(corners,visible,region.length?'#ae4d14':'#075f54',clamp(scale*.055,2.5,6),'rim')
      ctx.beginPath();ctx.arc(middle.x,middle.y,clamp(scale*.075,4,7),0,Math.PI*2)
      ctx.fillStyle='#fff';ctx.fill()
      ctx.lineWidth=2;ctx.strokeStyle='#075f54';ctx.stroke()
      const small=!near && !aligned && scale<24
      if (turn || !latest.current.editor && (!move || small) || latest.current.editor && !move && !latest.current.onTurn) return
      // A short leader from the fixed side to the hold label.
      const tag=project(gripPoint(parts,joint))
      const large=latest.current.editor && w>=600 && scale>=65
      const radius=large?20:15
      let labelX=clamp(tag.x-26,radius*2+4,w-radius*2-4)
      const offset=(latest.current.editor ? above ? 1 : -1 : tag.y<middle.y?-1:1)*Math.max(43,scale*.85)
      let labelY=clamp(tag.y+offset,radius+3,h-radius-3)
      // A completed shape can put the held piece directly above the
      // selected hinge. Keep the grip label clear of the seam itself.
      if(latest.current.editor && !near && Math.abs(labelX-middle.x)<radius*2+8 && Math.abs(labelY-middle.y)<radius+8){
        const y=middle.y+(above?1:-1)*(radius+12)
        if(y>=radius+3 && y<=h-radius-3)labelY=y
        else labelX=middle.x+(middle.x>w/2?-1:1)*(radius*2+12)
      }
      if (aligned && !near) {
        // Only use the stationary side, so the label never chases the fold.
        const overlaps=(y:number)=>hits.some((p,i)=>i<joint && Math.abs(p.x-labelX)<29+scale*.6 && Math.abs(p.y-y)<15+scale*.6)
        const other=clamp(tag.y-offset,18,h-18)
        if (overlaps(labelY) && !overlaps(other)) labelY=other
      }
      if (pan && labelX>w-240) {
        const gap=Math.min(78,h/2)
        if (labelY<gap || labelY>h-gap) labelY=clamp(tag.y-offset,gap,h-gap)
      }
      ctx.beginPath();ctx.moveTo(tag.x,tag.y);ctx.lineTo(labelX,labelY)
      outline('#124f42',large?3:2)
      ctx.fillStyle='#124f42'
      ctx.beginPath();ctx.arc(tag.x,tag.y,large?5:4,0,Math.PI*2);ctx.fill()
      ctx.beginPath();ctx.roundRect(labelX-radius*2,labelY-radius,radius*4,radius*2,radius);ctx.fill()
      ctx.fillStyle='#fff';ctx.font='bold '+(large?19:15)+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle'
      ctx.fillText('握住',labelX,labelY+1)
      if (!move || small) return
      const size=clamp(scale*.18,10,17)
      const {arc,head}=turnArrow(parts,move,amount,size,camera,list)
      guide(arc.points,arc.visible,'#08796a',size*.36,'arc')
      guide(head.points,head.visible,'#08796a',size*.36,'head')
    }
    const measure=()=>{
      w=root.clientWidth;h=root.clientHeight
      const ratio=Math.min(2,window.devicePixelRatio)
      const width=Math.round(w*ratio), height=Math.round(h*ratio)
      if (top.width!==width) top.width=width
      if (top.height!==height) top.height=height
      ctx.setTransform(ratio,0,0,ratio,0,0)
    }
    function cancel(){
      cancelAnimationFrame(raf)
      clearTimeout(timer)
    }
    function setPhase(next:Phase){
      phase=next
      latest.current.onPhase?.(next)
    }
    // A single clock drives both the camera and the hinge. Resuming starts
    // from the last painted instant, ignoring time spent in a dialog or away.
    function sync(){
      cancel()
      const p=latest.current
      if (disposed || contextLost || document.hidden) return
      if (p.paused || waitForRelease) {
        if (paint.reduced && !moving()) redraw()
        return
      }
      if (phase==='idle') {
        if (p.loop && (move || joining)) timer=window.setTimeout(play,1400/(p.speed??1))
        return
      }
      if (phase==='waiting') {play();return}
      last=performance.now()
      raf=requestAnimationFrame(tick)
    }
    function waitAtAngle(){
      cancel()
      elapsed=turn!.aligned
      aligned=true
      near=false
      setClose(false)
      setPhase('waiting')
      redraw()
    }
    // Scrubbing and playback share the same clock and easing. Only the
    // moving pieces change, so even an adjusted alignment shot stays put.
    function drawFold(t:number){
      amount=t*t*(3-2*t)
      latest.current.onProgress?.(t)
      redraw()
    }
    function seek(t:number){
      if ((!move && !joining) || (turn && phase!=='waiting')) return
      cancel()
      turn=undefined
      elapsed=t*duration
      setPhase(t===1?'idle':'playing')
      drawFold(t)
    }
    function tick(now:number){
      const p=latest.current
      elapsed+=Math.max(0,now-last)*(p.speed??1)
      last=now
      if (turn) {
        // Stop exactly at the wide shot, even if a slow frame would skip it.
        if (phase==='turning' && elapsed>=turn.aligned) {
          if (p.pauseAfterTurn) {waitAtAngle();return}
          setPhase('approaching')
        }
        if (elapsed>=turn.duration) {play();return}
        redraw()
      } else if (elapsed>=0) {
        const t=Math.min(1,elapsed/duration)
        drawFold(t)
        if (t===1) {
          setPhase('idle')
          p.onFinish?.()
          sync()
          return
        }
      }
      raf=requestAnimationFrame(tick)
    }
    function play(){
      turn=undefined
      elapsed=latest.current.editor ? 0 : -420
      setPhase('playing')
      drawFold(0)
      sync()
    }
    function home(){
      view=preset;resetFraming()
      if (aligned) {near=false;setClose(false)}
      setAdjusted(false)
      latest.current.onView?.(view)
      if (phase==='turning') {
        if (latest.current.pauseAfterTurn) waitAtAngle()
        else play()
      } else redraw()
    }
    function load(){
      const p=latest.current
      const changing=step!==undefined && p.step!==undefined && p.step!==step
      // Setup and playback have different controls. Use the new stage size
      // for the first frame even if ResizeObserver hasn't run yet.
      if (!parts.length || changing) measure()
      // Replay the fold from the chosen angle. Replaying the turn itself
      // or moving to another step starts a new camera path below.
      if (!p.editor && (aligned || pan) && !turn && !changing) {
        p.onView?.(view)
        play()
        return
      }
      const sequential=p.step!==undefined && step===p.step-1
      const wasSetup=!move && !joining
      const repeat=!changing && (phase==='turning' || phase==='waiting') ? turn : undefined
      step=p.step
      cancel()
      waitForRelease=false
      parts=p.pieces??shape(p.pose,p.pair)
      shownAt=-1
      joining=p.joining ? p.pair : undefined
      move=p.move
      duration=p.editor ? window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 235 :
        joining ? 2800 : move && Math.abs(move[1])===2 ? 2100 : 1550
      joint=p.selected || move?.[0] || 0
      region=p.range && !move?parts.slice(...p.range).flatMap(vertices):[]
      if(inspect){inspect=0;setInspecting(false)}
      const holdView=(p.editor ? lastView===p.view : p.selected && p.view) && !!sample.length
      lastView=p.view
      preset=p.view ?? (move && !p.editor ? turnView(parts,move) : START_VIEW)
      if (p.tiltFlat) preset=displayView(parts,preset)
      if (!holdView) {view=preset;resetFraming();setAdjusted(false);if(p.editor)near=!!p.focus || !!region.length}
      if (move && !p.editor) p.onView?.(view)
      if (!joint && !region.length) {near=false;pan=undefined}
      else if (move && !p.editor && (wasSetup || aligned)) near=true
      // A collision can involve the far end of the ruler. If either
      // marker falls outside this close-up, show both from the same side.
      if(p.blocked && shot && (near || zoom>1 || pan)){
        const {project}=projection(shot)
        const outside=p.blocked.some(i=>{
          const c=project(parts[i-1].center)
          const gap=clamp(shot.scale*.7,24,96)
          return c.x<gap || c.x>w-gap || c.y<gap || c.y>h-gap
        })
        if(outside){near=false;resetFraming()}
      }
      aligned=false
      setClose(near)
      sample=parts.flatMap(vertices)
      distance=cameraDistance(sample)
      turn=changing && shot && move && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? reorient(shot,preset,sample.slice(),sequential,distance) : repeat
      if (move) {
        const frames=turn && Math.abs(move[1])===2 ? 8 : 4
        for (let i=1;i<=frames;i++) sample.push(...rotated(parts,move,i/frames).flatMap(vertices))
      }
      if (joining) sample.push(...assemble(parts,joining,0).flatMap(vertices))
      framedView=preset
      full=initial=framing(sample,preset,distance)
      if (turn) {
        elapsed=amount=0
        p.onProgress?.(0)
        setPhase('turning')
        redraw()
        sync()
      } else if (move || joining) play()
      else {
        amount=1
        setPhase('idle')
        redraw()
      }
    }
    const changeLoop=()=>{
      if (phase!=='idle') return
      clearTimeout(timer)
      if (latest.current.loop && (move || joining)) play()
    }
    control.current={load,loop:changeLoop,sync,home,seek,zoom(n){
      near=n;resetFraming()
      if (phase==='waiting') setAdjusted(true)
      redraw()
    }}
    const positions = (e:PointerEvent)=>{
      const rect=root.getBoundingClientRect()
      return new V(e.clientX-rect.left,e.clientY-rect.top,0)
    }
    function down(e: PointerEvent) {
      if(!e.isPrimary)swipe.current=undefined
      if (e.button!==0 || fingers.size>=2) return
      const p=positions(e), other=fingers.values().next().value
      if (!other) {drag=0;pressed=performance.now()}
      else {
        drag=100
        // Both pointers move in separate events. Measure from the same
        // starting pair so translating at a zoom limit cannot change scale.
        pinch={gap:Math.max(1,p.distanceTo(other)),zoom,
          x:(p.x+other.x)/2-(pan?.x??0),y:(p.y+other.y)/2-(pan?.y??0)}
      }
      top.setPointerCapture(e.pointerId)
      fingers.set(e.pointerId,p)
    }
    function interrupt(){
      if (phase!=='turning') return
      view=shot.view
      latest.current.onView?.(view)
      if (latest.current.pauseAfterTurn) waitAtAngle()
      else {
        waitForRelease=fingers.size>0
        play()
      }
    }
    function motion(e: PointerEvent){
      const prev=fingers.get(e.pointerId)
      if(!prev)return
      const now=positions(e)
      const interrupted=phase==='turning'
      const folding=move && step!==undefined || latest.current.editor
      if(fingers.size===1){
        // Lifting two fingers a moment apart must not rotate the ruler.
        if (pinch && folding) {fingers.set(e.pointerId,now);return}
        const dx=now.x-prev.x,dy=now.y-prev.y
        drag+=Math.abs(dx)+Math.abs(dy)
        if(drag>4){
          interrupt()
          const q=orientation(view)
          q.multiply(new Quaternion().setFromAxisAngle(axisY,-dx*.009))
          q.multiply(new Quaternion().setFromAxisAngle(axisX,-dy*.009))
          view=toView(q.normalize())
          latest.current.onView?.(view)
        }
      }else if (pinch){
        interrupt()
        const other=Array.from(fingers.values()).find(p=>p!==prev)!
        zoom=clamp(pinch.zoom*now.distanceTo(other)/pinch.gap,.5,4)
        if (folding) {
          const x=(now.x+other.x)/2-pinch.x, y=(now.y+other.y)/2-pinch.y
          pan=(near || zoom>1) && (x || y) ? {x,y} : undefined
        }
      }
      fingers.set(e.pointerId,now)
      if (drag<=4) return
      if (phase==='waiting' || latest.current.pair || !joint) setAdjusted(true)
      // Keep every rotation delta, but paint only the latest view per frame.
      // A running fold consumes the pending gesture in its own redraw.
      if (interrupted) redraw()
      else if (!gestureFrame) gestureFrame=requestAnimationFrame(redraw)
    }
    function up(e: PointerEvent) {
      if (!fingers.delete(e.pointerId)) return
      if (gestureFrame || (paint.reduced && !moving())) redraw()
      if (!fingers.size) pinch=undefined
      if (waitForRelease && !fingers.size) { waitForRelease=false;sync();return }
      if (e.type!=='pointerup' || drag>4 || !latest.current.onPick || phase!=='idle') return
      if (performance.now()-pressed>900) return
      const pos=positions(e)
      const nearest=hits.map((p,i)=>({i:i+1,d:Math.hypot(p.x-pos.x,p.y-pos.y),z:p.z}))
        .filter(p=>!covered.has(p.i))
        .sort((a,b)=>a.d-b.d||b.z-a.z)[0]
      if (!nearest || nearest.d>clamp(shot.scale*.52,28,72))return
      // In a crowded overview, the first tap brings the neighbourhood
      // closer. Keep the child's camera angle and wait for a precise pick.
      if(!near && !joint && hits.some((p,k)=>k+1!==nearest.i && p.distanceTo(hits[nearest.i-1])<32)){
        inspect=nearest.i
        region=[]
        resetFraming()
        near=true;setClose(true);setInspecting(true)
        redraw()
        return
      }
      latest.current.onPick(nearest.i)
    }
    function wheel(e:WheelEvent){
      e.preventDefault()
      interrupt()
      zoom=clamp(zoom*Math.exp(-e.deltaY*.002),.5,4)
      if (!near && zoom<=1) {pan=undefined;setPanned(false)}
      if (phase==='waiting' || latest.current.pair || !joint) setAdjusted(true)
      redraw()
    }
    function visibility(){
      if (document.hidden || contextLost) {
        fingers.clear()
        pinch=undefined
        cancelAnimationFrame(gestureFrame);gestureFrame=0
        waitForRelease=false
        if (latest.current.editor && phase!=='idle') {
          amount=1
          setPhase('idle')
          latest.current.onFinish?.()
        }
      } else redraw()
      sync()
    }
    function lost(e:Event){
      e.preventDefault()
      contextLost=true
      visibility()
    }
    function restored(){contextLost=false;queueMicrotask(visibility)}
    top.addEventListener('pointerdown',down)
    top.addEventListener('pointermove',motion)
    top.addEventListener('pointerup',up)
    top.addEventListener('pointercancel',up)
    top.addEventListener('lostpointercapture',up)
    top.addEventListener('wheel',wheel,{passive:false})
    document.addEventListener('visibilitychange',visibility)
    canvas.addEventListener('webglcontextlost',lost)
    canvas.addEventListener('webglcontextrestored',restored)
    const observer=new ResizeObserver(()=>{
      // load() already sized and painted the first frame of a new step.
      if (w===root.clientWidth && h===root.clientHeight) return
      measure();redraw()
    })
    observer.observe(root)
    atlas().addEventListener('load',redraw)
    return ()=>{
      disposed=true;cancel();cancelAnimationFrame(gestureFrame);observer.disconnect()
      control.current=null
      document.removeEventListener('visibilitychange',visibility)
      atlas().removeEventListener('load',redraw)
      top.removeEventListener('pointerdown',down)
      top.removeEventListener('pointermove',motion)
      top.removeEventListener('pointerup',up)
      top.removeEventListener('pointercancel',up)
      top.removeEventListener('lostpointercapture',up)
      top.removeEventListener('wheel',wheel)
      canvas.removeEventListener('webglcontextlost',lost)
      canvas.removeEventListener('webglcontextrestored',restored)
      paint.dispose()
    }
  },[])
  useLayoutEffect(()=>control.current?.load(),[props.step,props.pose.join(''),props.pair,props.joining,props.move?.join(','),props.selected,props.replay,props.view?.join(','),props.tiltFlat,props.pieces,props.previous,props.firstSeam,props.blocked,!!props.onTurn,props.focus,props.range])
  useLayoutEffect(()=>control.current?.loop(),[props.loop])
  useLayoutEffect(()=>control.current?.sync(),[props.paused,props.speed])
  const canZoom=!!props.move || !!props.selected || !!props.range || inspecting
  return <div class="stage" ref={host} data-adjusted={adjusted || undefined} data-compact-peek={!!props.move && (!close || panned) || undefined}>
    <canvas ref={model} aria-hidden="true" />
    <canvas ref={overlay} role="img" aria-label={props.label+'，拖动旋转，双指缩放'+(props.move && props.step!==undefined?'，放大后双指拖动平移':'')} />
    {props.onTurn && <div class="turn-arcs" ref={arrows} role="group" aria-label="转动接缝"
      onPointerDown={e=>{
        if(!e.isPrimary){swipe.current=undefined;return}
        if(e.button!==0)return
        const key=(e.target as Element).closest('button')
        if(!key || key.disabled)return
        swipe.current={pointer:e.pointerId,x:e.clientX,y:e.clientY,dir:key===e.currentTarget.firstElementChild?1:-1}
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerCancel={()=>swipe.current=undefined}
      onLostPointerCapture={()=>swipe.current=undefined}
      onPointerUp={e=>{
        const start=swipe.current
        if(!start || start.pointer!==e.pointerId)return
        swipe.current=undefined
        const x=e.clientX-start.x, y=e.clientY-start.y
        if(Math.abs(x)>16 && Math.abs(x)>Math.abs(y))rotate(x<0?1:-1)
        else if(Math.hypot(x,y)<16 || Math.abs(y)>16)rotate(start.dir)
      }}>
      <button aria-label="左转一格" disabled={!!props.move && !props.canRepeat} onClick={e=>{if(!e.detail)rotate(1)}}><Arrow/></button>
      <button aria-label="右转一格" disabled={!!props.move && !props.canRepeat} onClick={e=>{if(!e.detail)rotate(-1)}}><Arrow/></button>
    </div>}
    <div class="view-tools">
      {canZoom && <button class="tool" onClick={()=>{control.current?.zoom(!close);setClose(!close)}}>
        {close?<Expand/>:<ZoomIn/>}{close?'看全尺':'看近点'}
      </button>}
      {(!props.pair || adjusted) && <button class="tool" onClick={()=>control.current?.home()}><Focus/>回正</button>}
    </div>
    {!props.move && !props.joining && !props.editor && <span class="spin-tip"><Rotate3D/>拖动看背面</span>}
  </div>
}
