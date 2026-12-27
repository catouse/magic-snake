import { Check, ChevronRight, Pointer } from 'lucide-preact'
import { playable, stepCount } from '../data/catalog.ts'
import type { Model } from '../data/catalog.ts'
import { practiceStep } from '../model/play.ts'
import { isScreen } from '../storage.ts'
import type { Library, Session } from '../storage.ts'
import { Art, Stars } from './Common.tsx'
import type { Choose } from './Common.tsx'

const favorites=['heart','card-4','card-11','butterfly','card-1'].map(id=>playable.find(m=>m.id===id)!)

export function screenStart(library:Library,id:string,challenge=false):Session {
  const mode=challenge?'challenge':'practice'
  return library.progress.find(p=>p.id===id && p.mode===mode) ?? {id,mode,turns:[]}
}

function bookmark(p:Session,model:Model) {
  if (p.mode==='challenge') return '继续闯关'
  if (p.mode==='guess') return '继续挑战'
  let n=p.step
  if (isScreen(p)){
    const pair=model.pair
    const short=pair && p.short
    const moves=short ? pair.moves : model.moves
    const step=practiceStep(moves,short??p.turns)
    if(!step && pair) return short?'合起来':'换短尺'
    n=(step?.index??moves.length-1)+1+(short?model.moves.length+1:0)
  }
  return n ? (model.pair?'双尺 · ':'')+'第 '+n+' / '+stepCount(model)+' 步' : '准备摆直'
}

type ActionsProps = {
  model:Model
  library:Library
  resume:(p:Session)=>void
  context:'home'|'quest'|'gallery'
}

// Home continues the most recently used screen activity. The gallery
// always opens guided practice, even with a free challenge in progress.
export function PlayChoices({model,library,resume,context}:ActionsProps) {
  const id=model.id, challenge=context==='quest', home=context==='home'
  const saved=library.progress.filter(p=>p.id===id)
  const digital=saved.find(p=>isScreen(p) && (home || p.mode===(challenge?'challenge':'practice')))
  const physical=saved.find(p=>!isScreen(p))
  const screen=digital ?? screenStart(library,id,challenge)
  const hands:Session={id,mode:challenge?'guess':home && physical?.mode==='guess'?'guess':'learn',step:physical?.step??0}
  return <div class={home?'home-actions':'pair play-choices'}>
    <button class="primary" onClick={()=>resume(screen)}>
      <Pointer/><span>{challenge?'屏幕闯关':'屏幕上拼'}</span>
      {digital && <small>{bookmark(digital,model)}</small>}
    </button>
    <button class="secondary" onClick={()=>resume(hands)}>
      <svg viewBox="0 0 40 32" aria-hidden="true" fill="none" stroke="currentColor" strokeLinejoin="round" class="toy-icon">
        <path d="M2 17 20 2l18 15v12l-5-4-4 4-9-8-9 8-4-4-5 4z"/>
        <path d="M2 17l9 12V10l9 11V2m0 19 9-11v19l9-12"/>
      </svg>
      <span>{challenge?'实物挑战':'实物跟拼'}</span>
      {physical && (home || hands.mode==='learn') && <small>{bookmark(hands,model)}</small>}
    </button>
  </div>
}

interface HomeProps {
  model:Model
  library:Library
  resume:(p:Session)=>void
  select:Choose
  choose:Choose
  gallery:()=>void
}

export function Home({model,library,resume,select,choose,gallery}:HomeProps) {
  const done=library.completed.includes(model.id)
  return <main class="home">
    <div class="showcase">
      <button class="hero-toy" key={model.id} onClick={()=>choose(model)} aria-label={'查看'+model.name+'立体图'}>
        {!model.personal && <img class="cast" src={'./shapes/'+model.id+'.webp'} alt="" draggable={false}/>}
        <Art model={model} eager/>
      </button>
      <div class="home-info">
        <div class="model-title">
          <h1>{model.name}</h1>
          <Stars n={model.level}/>
          {model.pair && <span class="pair-tag">双尺</span>}
          {done && <span class="checked" aria-label="已拼好"><Check/></span>}
        </div>
        <PlayChoices context="home" model={model} library={library} resume={resume}/>
      </div>
    </div>
    <section class="shelf">
      <div class="section-head"><h2>换个造型</h2>
        <button class="link" onClick={gallery}>全部造型<ChevronRight/></button>
      </div>
      <div class="suggestions">
        {favorites.filter(m=>m.id!==model.id).slice(0,4).map(m=>
          <button key={m.id} onClick={()=>select(m)}>
            <Art model={m} eager/>
            <b>{m.name}{library.completed.includes(m.id) && <Check aria-label="已拼好"/>}</b>
          </button>
        )}
      </div>
    </section>
  </main>
}
