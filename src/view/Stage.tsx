import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Expand, Focus, Rotate3D, ZoomIn } from 'lucide-preact'
import { Quaternion, Vector3 as V } from 'three'
import { hinge, QUARTER, rotated, vertices } from '../model/snake.ts'
import { assemble, shape } from '../model/pair.ts'
import type { Pair } from '../model/pair.ts'
import type { Move, Piece, Pose } from '../model/snake.ts'
import { gripPoint, turnView } from '../model/guide.ts'
import { bounds, displayView, orientation, START_VIEW, toView } from '../model/view.ts'
import type { View } from '../model/view.ts'
import { atlas, painter, projection } from './draw.ts'
import type { Shot } from './draw.ts'
import { reorient } from './reorient.ts'

type StageProps = {
  pose: Pose
  view?: View
  tiltFlat?: boolean
  move?: Move
  step?: number
  onOrient?: (active: boolean) => void
  pair?: Pair
  joining?: boolean
  selected?: number
  previous?: number
  loop?: boolean
  replay?: number
  still?: boolean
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
  const control=useRef<{
    load: () => void, loop: () => void, pause: () => void, home: () => void, zoom: (near: boolean) => void
  } | null>(null)

  useLayoutEffect(()=>{
    const root=host.current!, canvas=model.current!, top=overlay.current!
    const ctx=top.getContext('2d')!
    const paint=painter(canvas)
    let disposed=false, raf=0, timer=0
    let parts: Piece[]=[], shown: Piece[]=[]
    let joining: Pair|undefined
    let sample: V[]=[]
    let joint=0, move: Move|undefined, view: View=START_VIEW, preset: View=START_VIEW
    let near=close, zoom=1, shot: Shot
    let step: number|undefined, turn: ReturnType<typeof reorient>
    let elapsed=0
    let running=false, waitForRelease=false, amount=0
    let w=0,h=0
    let hits: V[]=[]
    const fingers=new Map<number,V>()
    let drag=0, pressed=0
    const redraw=()=>{
      if (disposed || !parts.length || !w || !h) return
      const full=bounds(sample,view)
      const fullScale=Math.max(.1,Math.min((w-56)/full.width,(h-46)/full.height))
      const pivot=joint?hinge(parts,joint).pivot:null
      const origin=near && pivot ? pivot : full.center
      shot={view,origin,scale:(near && pivot ? Math.min(w/9,h/5.2,112) : fullScale)*zoom,width:w,height:h}
      if (turn) shot=turn.frame(elapsed,shot)
      const turning=turn && elapsed<turn.aligned
      shown=move ? rotated(parts,move,amount) : joining ? assemble(parts,joining,amount) : parts
      paint.draw(shown,shot,turning ? 0 : joint)
      // The overlay stays empty until the new seam comes into view.
      if (turning && elapsed>0) return
      ctx.clearRect(0,0,w,h)
      if (turning) return
      const {scale}=shot
      const {project}=projection(shot)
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
      const {axis}=hinge(parts,joint)
      const across = parts[joint-1].enter
      const side=new V().crossVectors(axis,across)
      const corners=[[-1,-1],[-1,1],[1,1],[1,-1]].map(([a,b])=>
        project(pivot.clone().addScaledVector(across,a*.52).addScaledVector(side,b*.52)))
      const outline = (stroke:string,line:number) => {
        ctx.lineJoin='round'
        ctx.lineCap='round'
        ctx.lineWidth=line+4;ctx.strokeStyle='#fff';ctx.stroke()
        ctx.lineWidth=line;ctx.strokeStyle=stroke;ctx.stroke()
      }
      ctx.beginPath()
      corners.forEach((v,i)=>i===0?ctx.moveTo(v.x,v.y):ctx.lineTo(v.x,v.y))
      ctx.closePath()
      outline('#075f54',clamp(scale*.055,2.5,5))
      ctx.beginPath();ctx.arc(middle.x,middle.y,clamp(scale*.075,4,7),0,Math.PI*2)
      ctx.fillStyle='#fff';ctx.fill()
      ctx.lineWidth=2;ctx.strokeStyle='#075f54';ctx.stroke()
      if (turn || !latest.current.editor && (!move || !near && scale < 24)) return
      // A short leader from the fixed side to the hold label.
      const tag=project(gripPoint(parts,joint))
      const labelX=clamp(tag.x-26,36,w-36)
      const labelY=clamp(tag.y+(latest.current.editor || tag.y<middle.y?-1:1)*Math.max(43,scale*.85),18,h-18)
      ctx.beginPath();ctx.moveTo(tag.x,tag.y);ctx.lineTo(labelX,labelY)
      outline('#244b48',2)
      ctx.fillStyle='#244b48'
      ctx.beginPath();ctx.arc(tag.x,tag.y,4,0,Math.PI*2);ctx.fill()
      ctx.beginPath();ctx.roundRect(labelX-29,labelY-15,58,30,15);ctx.fill()
      ctx.fillStyle='#fff';ctx.font='bold 15px system-ui';ctx.textAlign='center';ctx.textBaseline='middle'
      ctx.fillText('握住',labelX,labelY+1)
      if (!move || !near && scale < 24) return
      // Arc in the joint's own plane. Its direction stays physical as the camera moves.
      const ray = parts[joint].leave.clone()
      const center = pivot.clone().addScaledVector(axis,1)
      const point=(t:number)=>project(center.clone().addScaledVector(
        ray.clone().applyAxisAngle(axis,move![1]*QUARTER*t),1.18))
      const end=amount*.4+.6
      const start=end-.9/Math.abs(move[1])
      ctx.beginPath()
      let a=point(start)
      ctx.moveTo(a.x,a.y)
      for(let k=1;k<=36;k++){
        a=point(start+(end-start)*k/36)
        ctx.lineTo(a.x,a.y)
      }
      const ink='#08796a'
      const size=clamp(scale*.18,10,17)
      outline(ink,size*.36)
      const last=point(end-.045)
      const theta=Math.atan2(a.y-last.y,a.x-last.x)
      ctx.beginPath()
      for(const s of [-1,1]){
        ctx.moveTo(a.x,a.y)
        ctx.lineTo(a.x-size*Math.cos(theta+s*.64),a.y-size*Math.sin(theta+s*.64))
      }
      outline(ink,size*.36)
    }
    const resize=()=>{
      w=root.clientWidth;h=root.clientHeight
      const ratio=Math.min(2,window.devicePixelRatio)
      top.width=Math.round(w*ratio);top.height=Math.round(h*ratio)
      ctx.setTransform(ratio,0,0,ratio,0,0)
      redraw()
    }
    function stop(){
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      running=waitForRelease=false
      if (turn) {
        turn=undefined
        if (!disposed) latest.current.onOrient?.(false)
      }
    }
    function orient(path:NonNullable<typeof turn>){
      turn=path
      elapsed=amount=0
      running=true
      latest.current.onOrient?.(true)
      redraw()
      const start=performance.now()
      function tick(now:number){
        elapsed=Math.max(0,now-start)
        if (elapsed>=path.duration) { play();return }
        redraw()
        raf=requestAnimationFrame(tick)
      }
      raf=requestAnimationFrame(tick)
    }
    function play(){
      if ((!move && !joining) || disposed || document.hidden || latest.current.still) return
      stop()
      amount=0; running=true
      const editor=latest.current.editor
      const duration=editor ? 380 : joining ? 2800 : Math.abs(move![1])===2 ? 2100 : 1550
      redraw()
      const start=performance.now()+(editor ? 0 : 420)
      function tick(now:number){
        const t=clamp((now-start)/duration,0,1)
        amount=t*t*(3-2*t)
        redraw()
        if (t<1) raf=requestAnimationFrame(tick)
        else {
          running=false
          latest.current.onFinish?.()
          if (latest.current.loop) timer=window.setTimeout(play,1400)
        }
      }
      timer=window.setTimeout(()=>{raf=requestAnimationFrame(tick)},Math.max(0,start-performance.now()-10))
    }
    function home(){
      view=preset;zoom=1
      setAdjusted(false)
      latest.current.onView?.(view)
      if (turn) play()
      else redraw()
    }
    function load(){
      const p=latest.current
      const changing=step!==undefined && p.step!==undefined && p.step!==step
      const sequential=p.step!==undefined && step===p.step-1
      const wasSetup=!move && !joining
      step=p.step
      stop()
      parts=shape(p.pose,p.pair)
      joining=p.joining ? p.pair : undefined
      move=p.move
      joint=p.selected || move?.[0] || 0
      const holdView=(p.editor || p.selected && p.view) && !!sample.length
      preset=p.view ?? (move && !p.editor ? turnView(parts,move) : START_VIEW)
      if (p.tiltFlat) preset=displayView(parts,preset)
      if (!holdView) {view=preset;zoom=1}
      if (move && !p.editor) p.onView?.(view)
      if (!joint) near=false
      else if (move && !p.editor && wasSetup) near=true
      setClose(near)
      sample=parts.flatMap(vertices)
      const path=changing && shot && move && !p.still && !document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? reorient(shot,preset,sample.slice(),sequential) : undefined
      if (move) for (const t of [.25,.5,.75,1]) sample.push(...rotated(parts,move,t).flatMap(vertices))
      if (joining) sample.push(...assemble(parts,joining,0).flatMap(vertices))
      amount=1
      if (path) orient(path)
      else if ((move || joining) && !p.still) play()
      else redraw()
    }
    const changeLoop=()=>{
      if (running) return
      clearTimeout(timer)
      if (latest.current.loop && (move || joining) && !latest.current.still) play()
    }
    function resume(){
      if(running || disposed || document.hidden) return
      redraw()
      clearTimeout(timer)
      if((move || joining) && latest.current.loop && !latest.current.still) timer=window.setTimeout(play,1400)
    }
    function pause(){
      if (latest.current.still) {
        stop()
        amount=1
        redraw()
      } else resume()
    }
    control.current={load,loop:changeLoop,pause,home,zoom(n){near=n;zoom=1;redraw()}}
    const positions = (e:PointerEvent)=>{
      const rect=root.getBoundingClientRect()
      return new V(e.clientX-rect.left,e.clientY-rect.top,0)
    }
    function down(e: PointerEvent) {
      if (e.button!==0) return
      if (!fingers.size) {drag=0;pressed=performance.now()}
      else drag=100
      top.setPointerCapture(e.pointerId)
      fingers.set(e.pointerId,positions(e))
    }
    function interrupt(){
      if (!turn) return
      view=shot.view
      stop()
      latest.current.onView?.(view)
      // Let the child choose the angle before the hinge starts moving.
      if (fingers.size) running=waitForRelease=true
      else play()
    }
    function motion(e: PointerEvent){
      const prev=fingers.get(e.pointerId)
      if(!prev)return
      const now=positions(e)
      if(fingers.size===1){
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
      }else{
        interrupt()
        const other=Array.from(fingers.values()).find(p=>p!==prev)!
        zoom=clamp(zoom*now.distanceTo(other)/Math.max(1,prev.distanceTo(other)),.5,4)
      }
      fingers.set(e.pointerId,now)
      if (latest.current.pair && drag>4) setAdjusted(true)
      redraw()
    }
    function up(e: PointerEvent) {
      if (!fingers.delete(e.pointerId)) return
      if (waitForRelease && !fingers.size) { play();return }
      if (e.type!=='pointerup' || drag>7 || !latest.current.onPick || running) return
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
      if (latest.current.pair) setAdjusted(true)
      redraw()
    }
    function hidden(){
      if(document.hidden) {
        stop()
        amount=1
        latest.current.onFinish?.()
        fingers.clear()
      } else resume()
    }
    function lost(e:Event){
      e.preventDefault()
      stop()
      amount=1
      latest.current.onFinish?.()
    }
    function restored(){queueMicrotask(resume)}
    top.addEventListener('pointerdown',down)
    top.addEventListener('pointermove',motion)
    top.addEventListener('pointerup',up)
    top.addEventListener('pointercancel',up)
    top.addEventListener('lostpointercapture',up)
    top.addEventListener('wheel',wheel,{passive:false})
    document.addEventListener('visibilitychange',hidden)
    canvas.addEventListener('webglcontextlost',lost)
    canvas.addEventListener('webglcontextrestored',restored)
    const observer=new ResizeObserver(resize)
    observer.observe(root)
    atlas().addEventListener('load',redraw)
    resize()
    return ()=>{
      disposed=true;stop();observer.disconnect()
      control.current=null
      document.removeEventListener('visibilitychange',hidden)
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
  useLayoutEffect(()=>control.current?.pause(),[props.still])
  const canZoom=!!props.move || !!props.selected
  return <div class="stage" ref={host}>
    <canvas ref={model} aria-hidden="true" />
    <canvas ref={overlay} role="img" aria-label={props.label+'，拖动旋转，双指缩放'} />
    <div class="view-tools">
      {canZoom && <button class="tool" onClick={()=>{control.current?.zoom(!close);setClose(!close)}}>
        {close?<Expand/>:<ZoomIn/>}{close?'看全尺':'看近点'}
      </button>}
      {(!props.pair || adjusted) && <button class="tool" onClick={()=>control.current?.home()}><Focus/>回正</button>}
    </div>
    {!props.move && !props.joining && !props.editor && <span class="spin-tip"><Rotate3D/>拖动看背面</span>}
  </div>
}
