import { useLayoutEffect, useRef } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { ArrowLeft, Check, ChevronRight, Star, X } from 'lucide-preact'
import { color, colorName, frames, vertices, COUNT } from '../model/snake.ts'
import type { Move, Pose } from '../model/snake.ts'
import { collision } from '../model/collision.ts'
import { undoMove } from '../model/play.ts'
import { shape } from '../model/pair.ts'
import type { Pair } from '../model/pair.ts'
import { bounds } from '../model/view.ts'
import type { View } from '../model/view.ts'
import type { Model } from '../data/catalog.ts'
import type { Library } from '../storage.ts'
import { hasProgress } from '../storage.ts'
import { atlas, snapshot } from '../view/draw.ts'

export type Choose = (model: Model) => void

// Only probe the other direction after a blocked turn. Keep the marks
// and (in the studio) colours from the direction the child actually tried.
export function blockedText(pose:Pose, move:Move, canUndo:boolean, contact?:[number,number]) {
  if (collision(pose,undoMove(move)))
    return canUndo?'这里两边都挡住了，换一道缝或撤销':'这里两边都挡住了，换一道缝试试'
  const why=contact?'会碰到'+colorName(contact[0]-1)+'色和'+colorName(contact[1]-1)+'色的部分':'这两段会碰到'
  return why+'，换个方向试试'
}

export function PieceName({ i }: { i: number }) {
  return <b class="color-name"><span style={{background:color(i)}}/>{colorName(i)}</b>
}

export function Stars({ n }: { n: number }) {
  return n ? <span class="stars" aria-label={n+' 星难度'}>
    {Array.from({length:n},(_,i)=><Star key={i} size={16} fill="currentColor" strokeWidth={2.5}/>)}
  </span> : null
}

export function Dialog({ children, label, onClose, className='' }: {
  children: ComponentChildren, label: string, onClose: () => void, className?: string
}) {
  const ref=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const el=ref.current!
    el.showModal()
    const overflow=document.body.style.overflow
    document.body.style.overflow='hidden'
    return ()=>{el.close();document.body.style.overflow=overflow}
  },[])
  return <dialog class={className} ref={ref} aria-label={label} onCancel={e=>{e.preventDefault();onClose()}}
    onClick={e=>{if(e.target===ref.current)onClose()}}>
    <div class="sheet">
      <button class="circle dismiss" onClick={onClose} aria-label="关闭"><X/></button>
      {children}
    </div>
  </dialog>
}

export function CanvasArt({ pose, view, pair }: { pose: Pose, view: View, pair?: Pair }) {
  const ref=useRef<HTMLCanvasElement>(null)
  useLayoutEffect(()=>{
    const el=ref.current!
    const img=atlas()
    const render=()=>{
      const parts=shape(pose,pair)
      const box=bounds(parts.flatMap(vertices),view)
      snapshot(el.getContext('2d')!,parts,{
        view, origin:box.center, distance:Infinity, width:el.width, height:el.height,
        scale: Math.min((el.width-12)/box.width,(el.height-10)/box.height)
      })
    }
    if (img.naturalWidth) render()
    else img.addEventListener('load',render)
    return ()=>img.removeEventListener('load',render)
  },[pose.join(''),view.join(','),pair])
  return <canvas ref={ref} width="480" height="332" class="art" aria-hidden="true"/>
}

export function Art({ model, reference = false, eager = false }: { model: Model, reference?: boolean, eager?: boolean }) {
  if (model.personal) return <CanvasArt pose={frames(model.moves).at(-1)!} view={model.view}/>
  const original = model.card && !model.inferred && reference
  const src = original ? './cards/'+model.id.slice(5)+'.webp' : './shapes/'+model.id+'.webp'
  return <img src={src} loading={eager?"eager":"lazy"} decoding="async" class={'art'+(original?' reference':'')}
    draggable={false} alt={original ? model.name+'原卡' : ''}/>
}

export function CardNumber({ model }: { model: Model }) {
  return <span class="number">{String(model.card).padStart(2,'0')}{model.inferred?' · 推算版':model.pair?' · 双尺':''}</span>
}

export function Tile({ model: m, choose, library, index, challenge }: { model: Model, choose: Choose, library: Library, index: number, challenge?:boolean }) {
  const done=library.completed.includes(m.id)
  const started=library.progress.some(p=>p.id===m.id && hasProgress(p) &&
    (challenge ? p.mode==='challenge' : p.mode!=='challenge'))
  return <button class={'tile tone-'+index%8} onClick={()=>choose(m)} aria-label={m.name+(m.pair?'，双尺':'')+(done?'，已拼好':'')}
    aria-description={m.inferred?'推算版':undefined}>
    <div class="tile-meta">
      {m.card ? <CardNumber model={m}/> : <span class="extra-label">{m.personal?'作品':'拓展'}</span>}
      {done ? <span class="checked"><Check size={17} strokeWidth={3.5}/></span> : started && <span class="started">继续拼</span>}
    </div>
    <Art model={m}/>
    <div class="tile-label"><b>{m.name}</b><Stars n={m.level}/></div>
  </button>
}

export function Back({ back, name }: { back: () => void, name: string }) {
  return <button class="back" onClick={back} aria-label={'返回'+name}><ArrowLeft/>{name}</button>
}
export function LinkButton({ action, children }: { action: () => void, children: ComponentChildren }) {
  return <button class="link" onClick={action}>{children}<ChevronRight size={20}/></button>
}

export function Locator({ joint, pick, previous, count=COUNT }: { joint: number, pick?: (j:number)=>void, previous?: number, count?: number }) {
  const pos=(joint+1)*20
  const width=count*20+40
  return <svg class={'locator'+(pick?' interactive':'')} role="img" viewBox={'0 0 '+width+' 64'} aria-label={'从深蓝端数第 '+joint+' 道缝'}
    onClick={e=>{
      if(!pick)return
      const bounds=e.currentTarget.getBoundingClientRect()
      const x=(e.clientX-bounds.left)*width/bounds.width
      pick(Math.max(1,Math.min(count-1,Math.round((x-20)/20))))
    }}>
    {Array.from({length:count},(_,i)=>{
      const y=i%2?25:45
      const x=10+20*i
      return <path key={i} d={'M'+x+' '+y+'h40l-20 '+(i%2?20:-20)+'Z'}
        fill={color(i)} stroke="#fff" stroke-width="1" opacity={i===joint||i===joint-1?1:.65}/>
    })}
    {previous && previous!==joint && <circle cx={(previous+1)*20} cy="35" r="6.5" fill="#244b48" stroke="white" stroke-width="3"/>}
    <path d={'M'+(pos-10)+' '+(joint%2?25:45)+'l20 '+(joint%2?20:-20)} stroke="#fff" stroke-width="7" stroke-linecap="round"/>
    <path d={'M'+(pos-10)+' '+(joint%2?25:45)+'l20 '+(joint%2?20:-20)} stroke="#113e38" stroke-width="4.5" stroke-linecap="round"/>
    <path d={'M'+(pos-9)+' 3h18l-9 14z'} fill="var(--pointer,#113e38)" stroke="var(--pointer,#113e38)" stroke-linejoin="round" stroke-width="3"/>
  </svg>
}
