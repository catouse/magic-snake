import { useImperativeHandle, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Ref } from 'preact'
import { Expand, Focus, Rotate3D, ZoomIn } from 'lucide-preact'
import { Quaternion, Vector3 as V } from 'three'
import { hinge, rotated, vertices } from '../model/snake.ts'
import { assemble, shape } from '../model/pair.ts'
import type { Pair } from '../model/pair.ts'
import type { Move, Piece, Pose } from '../model/snake.ts'
import { gripPoint, turnView } from '../model/guide.ts'
import { cameraDistance, displayView, framing, orientation, START_VIEW, toView } from '../model/view.ts'
import type { View } from '../model/view.ts'
import { atlas, painter, projection, seamOutline, turnArrow } from './draw.ts'
import type { Shot } from './draw.ts'
import { surfaces } from './surface.ts'
import { overviewScale, reorient } from './reorient.ts'

export type Phase = 'turning' | 'waiting' | 'approaching' | 'playing' | 'idle'

type StageProps = {
  pose: Pose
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
  loop?: boolean
  replay?: number
  editor?: boolean
  onPick?: (j: number) => void
  onFinish?: () => void
  onView?: (view: View) => void
  label: string
}

const clamp = (x: number, min: number, max: number) => Math.min(Math.max(x,min),max)
const axisX = new V(1,0,0), axisY = new V(0,1,0)

export function Stage(props: StageProps) {
  const host=useRef<HTMLDivElement>(null)
  const model=useRef<HTMLCanvasElement>(null)
  const overlay=useRef<HTMLCanvasElement>(null)
  const latest=useRef(props)
  latest.current=props
  const [close,setClose]=useState(!!props.move && !props.editor)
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
    const paint=painter(canvas)
    let disposed=false, raf=0, gestureFrame=0, timer=0
    let parts: Piece[]=[], shown: Piece[]=[]
    let joining: Pair|undefined
    let sample: V[]=[]
    let joint=0, move: Move|undefined, view: View=START_VIEW, preset: View=START_VIEW
    let near=close, zoom=1, shot: Shot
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
      const pivot=joint?hinge(parts,joint).pivot:null
      const turning=phase==='turning'
      const stop=turning && latest.current.pauseAfterTurn
      if (near && pivot && !stop) {
        shot={view,origin:pivot,distance,scale:Math.min(w/9,h/5.2,112)*zoom,width:w,height:h}
      } else {
        // Orbit at the original magnification. Pull back only to avoid
        // clipping, never zoom in just because the ruler points at us.
        if (view!==framedView) {
          full=view===preset ? initial : framing(sample,view,distance)
          framedView=view
        }
        const width=Math.max(full.width,initial.width), height=Math.max(full.height,initial.height)
        const scale=aligned || stop ? overviewScale(w,h,width,height)
          : Math.max(.1,Math.min((w-56)/width,(h-46)/height))
        // Keep the chosen seam visible when zooming into a long ruler.
        const origin=aligned && pivot && zoom>1 ? full.center.clone().lerp(pivot,1-1/(zoom*zoom)) : full.center
        shot={view,origin,distance,scale:scale*zoom,width:w,height:h}
      }
      if (turn && phase!=='waiting') shot=turn.frame(elapsed,shot,zoom,stop)
      if (pan && pivot && !turning) {
        // Leave the seam clear of the controls along the top and bottom.
        const p=projection(shot).project(pivot)
        const margin=clamp(shot.scale*.8,28,64)
        const mx=Math.min(margin,w/4), my=Math.min(margin+60,h*.36)
        pan.x=clamp(pan.x,Math.min(0,mx-p.x),Math.max(0,w-mx-p.x))
        pan.y=clamp(pan.y,Math.min(0,my-p.y),Math.max(0,h-my-p.y))
        shot.pan=pan
      }
      // A camera gesture changes the projection, not the hinge positions.
      if (shownAt!==amount) {
        shown=move ? rotated(parts,move,amount) : joining ? assemble(parts,joining,amount) : parts
        shownAt=amount
      }
      const drawn=paint.draw(shown,shot,turning ? 0 : joint,moving())
      // The overlay stays empty until the new seam comes into view.
      if (turning && elapsed>0) return
      ctx.clearRect(0,0,w,h)
      if (turning) return
      const {scale}=shot
      const camera=projection(shot)
      const {project}=camera
      if (joint) hits=shown.slice(1).map((_,k)=>project(hinge(shown,k+1).pivot))
      if (!joint || !pivot) return
      const middle=project(pivot)
      const previous=latest.current.previous
      if (!turn && previous && previous!==joint) {
        const p=hits[previous-1]
        if (Math.hypot(p.x-middle.x,p.y-middle.y)>Math.max(17,scale*.44)){
          ctx.beginPath();ctx.arc(p.x,p.y,7,0,Math.PI*2)
          ctx.fillStyle='#244b48';ctx.fill()
          ctx.lineWidth=3;ctx.strokeStyle='#fff';ctx.stroke()
        }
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
      guide(corners,visible,'#075f54',clamp(scale*.055,2.5,5),'rim')
      ctx.beginPath();ctx.arc(middle.x,middle.y,clamp(scale*.075,4,7),0,Math.PI*2)
      ctx.fillStyle='#fff';ctx.fill()
      ctx.lineWidth=2;ctx.strokeStyle='#075f54';ctx.stroke()
      const small=!near && !aligned && scale<24
      if (turn || !latest.current.editor && (!move || small)) return
      // A short leader from the fixed side to the hold label.
      const tag=project(gripPoint(parts,joint))
      const labelX=clamp(tag.x-26,36,w-36)
      const offset=(latest.current.editor || tag.y<middle.y?-1:1)*Math.max(43,scale*.85)
      let labelY=clamp(tag.y+offset,18,h-18)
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
      outline('#244b48',2)
      ctx.fillStyle='#244b48'
      ctx.beginPath();ctx.arc(tag.x,tag.y,4,0,Math.PI*2);ctx.fill()
      ctx.beginPath();ctx.roundRect(labelX-29,labelY-15,58,30,15);ctx.fill()
      ctx.fillStyle='#fff';ctx.font='bold 15px system-ui';ctx.textAlign='center';ctx.textBaseline='middle'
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
      if ((aligned || pan) && !turn && !changing) {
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
      parts=shape(p.pose,p.pair)
      shownAt=-1
      joining=p.joining ? p.pair : undefined
      move=p.move
      duration=p.editor ? 380 : joining ? 2800 : move && Math.abs(move[1])===2 ? 2100 : 1550
      joint=p.selected || move?.[0] || 0
      const holdView=(p.editor || p.selected && p.view) && !!sample.length
      preset=p.view ?? (move && !p.editor ? turnView(parts,move) : START_VIEW)
      if (p.tiltFlat) preset=displayView(parts,preset)
      if (!holdView) {view=preset;resetFraming();setAdjusted(false)}
      if (move && !p.editor) p.onView?.(view)
      if (!joint) near=false
      else if (move && !p.editor && (wasSetup || aligned)) near=true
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
      const folding=move && step!==undefined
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
      if (e.type!=='pointerup' || drag>7 || !latest.current.onPick || phase!=='idle') return
      if (performance.now()-pressed>900) return
      const pos=positions(e)
      const nearest=hits.map((p,i)=>({i:i+1,d:Math.hypot(p.x-pos.x,p.y-pos.y),z:p.z}))
        .sort((a,b)=>a.d-b.d||b.z-a.z)[0]
      if (nearest && nearest.d<Math.max(28,shot.scale*.8)) latest.current.onPick(nearest.i)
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
  useLayoutEffect(()=>control.current?.load(),[props.step,props.pose.join(''),props.pair,props.joining,props.move?.join(','),props.selected,props.replay,props.view?.join(','),props.tiltFlat])
  useLayoutEffect(()=>control.current?.loop(),[props.loop])
  useLayoutEffect(()=>control.current?.sync(),[props.paused,props.speed])
  const canZoom=!!props.move || !!props.selected
  return <div class="stage" ref={host} data-adjusted={adjusted || undefined} data-compact-peek={!!props.move && (!close || panned) || undefined}>
    <canvas ref={model} aria-hidden="true" />
    <canvas ref={overlay} role="img" aria-label={props.label+'，拖动旋转，双指缩放'+(props.move && props.step!==undefined?'，放大后双指拖动平移':'')} />
    <div class="view-tools">
      {canZoom && <button class="tool" onClick={()=>{control.current?.zoom(!close);setClose(!close)}}>
        {close?<Expand/>:<ZoomIn/>}{close?'看全尺':'看近点'}
      </button>}
      {(!props.pair || adjusted) && <button class="tool" onClick={()=>control.current?.home()}><Focus/>回正</button>}
    </div>
    {!props.move && !props.joining && !props.editor && <span class="spin-tip"><Rotate3D/>拖动看背面</span>}
  </div>
}
