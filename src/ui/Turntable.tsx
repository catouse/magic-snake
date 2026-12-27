import { useLayoutEffect, useMemo, useRef } from 'preact/hooks'
import type { Model } from '../data/catalog.ts'
import { atlas, painter } from '../view/draw.ts'
import { turntable } from '../view/turntable.ts'
import { Art, type Choose } from './Common.tsx'

const revolution=24000

export function Turntable({model,choose,paused}:{model:Model,choose:Choose,paused:boolean}){
  const canvas=useRef<HTMLCanvasElement>(null)
  const skipClick=useRef(false)
  const toy=useMemo(()=>turntable(model),[model.id,model.moves,model.view,model.pair])
  const update=useRef<(next:typeof toy,paused:boolean)=>void>()

  useLayoutEffect(()=>{
    const surface=canvas.current!, button=surface.closest('button')!
    const motion=matchMedia('(prefers-reduced-motion: reduce)')
    const events=new AbortController()
    const {signal}=events
    let current=toy, covered=paused, visible=false, lost=false
    let width=0,height=0,angle=0,last=0,frame=0,timer=0
    let hold:{id:number,x:number,time:number,angle:number}|undefined
    let paint:ReturnType<typeof painter>|undefined

    function draw(now:number){
      frame=0
      const spinning=!motion.matches && !hold && !timer
      if(spinning){
        frame=requestAnimationFrame(draw)
        // 30 paints/s at most on a 60 Hz display. Keep the speed in real
        // time without jumping forward after a blocked frame or a pause.
        if(last && now-last<30)return
        if(last)angle+=Math.min(100,now-last)*2*Math.PI/revolution
        last=now
      }
      paint!.draw(current.parts,current.shot(angle,width,height),0,true)
      button.toggleAttribute('data-live',true)
    }
    function sync(){
      cancelAnimationFrame(frame)
      frame=last=0
      if(signal.aborted || !visible || covered || document.hidden || lost || !width || !height)return
      if(!angle && motion.matches && !hold){
        delete button.dataset.live
        return
      }
      // Keep the original portrait until the first complete frame. Reuse
      // one renderer when picking several different toys from the shelf.
      paint??=painter(surface,sync)
      if(paint.pending || !atlas().complete)return
      frame=requestAnimationFrame(draw)
    }
    function down(e:PointerEvent){
      if(!e.isPrimary || e.button!==0)return
      clearTimeout(timer)
      timer=0
      skipClick.current=false
      hold={id:e.pointerId,x:e.clientX,time:e.timeStamp,angle}
      button.setPointerCapture(e.pointerId)
      cancelAnimationFrame(frame)
      frame=0
    }
    function move(e:PointerEvent){
      if(e.pointerId!==hold?.id || !width)return
      const dx=e.clientX-hold.x
      if(!skipClick.current && Math.abs(dx)<6)return
      skipClick.current=true
      angle=hold.angle+dx*Math.PI/width
      if(!frame)sync()
    }
    function release(e:PointerEvent){
      if(e.pointerId!==hold?.id)return
      if(e.timeStamp-hold.time>600)skipClick.current=true
      hold=undefined
      timer=window.setTimeout(()=>{timer=0;sync()},900)
    }
    function preference(){
      if(motion.matches && !hold)angle=0
      sync()
    }
    function visibility(){
      if(document.hidden)hold=undefined
      sync()
    }
    function lose(e:Event){
      e.preventDefault()
      lost=true
      delete button.dataset.live
      sync()
    }
    function restore(){lost=false;sync()}
    const resize=new ResizeObserver(([entry])=>{
      width=entry.contentRect.width
      height=entry.contentRect.height
      sync()
    })
    const intersection=new IntersectionObserver(([entry])=>{
      visible=entry.isIntersecting
      sync()
    })
    resize.observe(surface)
    intersection.observe(surface)
    motion.addEventListener('change',preference,{signal})
    document.addEventListener('visibilitychange',visibility,{signal})
    surface.addEventListener('webglcontextlost',lose,{signal})
    surface.addEventListener('webglcontextrestored',restore,{signal})
    button.addEventListener('pointerdown',down,{signal})
    button.addEventListener('pointermove',move,{signal})
    button.addEventListener('pointerup',release,{signal})
    button.addEventListener('pointercancel',release,{signal})
    button.addEventListener('lostpointercapture',release,{signal})
    atlas().addEventListener('load',sync,{signal})
    atlas().addEventListener('error',sync,{signal})
    update.current=(next,pause)=>{
      if(next!==current){
        clearTimeout(timer)
        timer=0
        current=next
        angle=0
        hold=undefined
        delete button.dataset.live
      }
      covered=pause
      sync()
    }
    return ()=>{
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      resize.disconnect()
      intersection.disconnect()
      events.abort()
      paint?.dispose()
    }
  },[])
  useLayoutEffect(()=>update.current?.(toy,paused),[toy,paused])

  return <button class="hero-toy" aria-label={'查看'+model.name+'立体图'}
    onClick={e=>{if(!e.detail || !skipClick.current)choose(model)}}>
    {!model.personal && <img class="cast" src={'./shapes/'+model.id+'.webp'} alt="" draggable={false}/>}
    <Art model={model} eager/>
    <span class="orbit"><canvas ref={canvas} aria-hidden="true"/></span>
  </button>
}
