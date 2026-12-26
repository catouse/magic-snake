import { useState } from 'preact/hooks'
import { ArrowRight, Award, Check, ChevronRight, CirclePlay, Eye, Image, Play, Rotate3D, Shapes, Trophy } from 'lucide-preact'
import { catalog, playable, stepCount } from '../data/catalog.ts'
import type { Model } from '../data/catalog.ts'
import { frames } from '../model/snake.ts'
import { find } from '../storage.ts'
import type { Library, Progress } from '../storage.ts'
import { Stage } from '../view/Stage.tsx'
import { Art, Back, Dialog, LinkButton, Stars, Tile } from './Common.tsx'
import type { Choose } from './Common.tsx'

interface Props {
  library: Library
  choose: Choose
  resume: (p: Progress) => void
}

export function Preview({ model:m, library, resume, choose, close }: Props & {model: Model,close:()=>void}) {
  const [original, setOriginal]=useState(false)
  const p=library.progress.find(a=>a.id===m.id)
  const variant=m.pair && playable.find(other=>other.variantOf===m.id)
  const source=m.variantOf ? catalog.find(item=>item.id===m.variantOf) : m.card ? m : undefined
  return <Dialog label={m.name} onClose={close} className="preview">
    <div class="heading"><h2>{m.name}</h2><Stars n={m.level}/>
      {source&&<button class="tool" onClick={()=>setOriginal(!original)}>
        {original?<><Rotate3D/>看立体图</>:<><Image/>{m.variantOf?'对照 '+source.card+' 号原卡':'看原卡'}</>}
      </button>}
    </div>
    {m.pair && <p class="pair-info">36 段 + 24 段，按原卡推导</p>}
    {original && m.pair ? <>
      <div class="clue">
        <figure><Art model={m} reference/><figcaption>原卡</figcaption></figure>
        <figure>
          <img class="art" src={'./clues/'+m.id.slice(5)+'.webp'} alt={m.name+'双尺分色示意图'}/>
          <figcaption><span>36 段</span><span>24 段</span></figcaption>
        </figure>
      </div>
    </> : original && source ? <Art model={source} reference/> :
      <Stage pose={frames(m.moves).at(-1)!} pair={m.pair} view={m.view} tiltFlat={!m.personal} label={m.name}/>}
    {original && (m.variantOf || m.pair) && <p class="variant-note">{m.note}</p>}
    <div class="pair">
      <button class="primary" onClick={()=>resume({id:m.id, step:p?.step??0, mode:'learn'})}>
        <Play fill="currentColor" size={19}/>{p?.step?'接着拼':'跟着拼'}
      </button>
      <button class="secondary" onClick={()=>resume({id:m.id,step:p?.step??0,mode:'guess'})}><Eye/>看图挑战</button>
    </div>
    {variant && <button class="variant" onClick={()=>choose(variant)}>
      <Art model={variant}/>36 段改编版「{variant.name}」<ChevronRight size={20}/>
    </button>}
    {m.variantOf && source?.pair && <button class="variant" onClick={()=>choose(source)}>
      <Art model={source}/>双尺版「{source.name}」<ChevronRight size={20}/>
    </button>}
  </Dialog>
}

function Resume({ m, progress, action }: { m: Model, progress: Progress, action: () => void }) {
  const guess=progress.mode==='guess'
  return <button class="resume" onClick={action}>
    <Art model={m}/>
    <div class="resume-info">
      <div class="heading"><h2>{m.name}</h2>
        <span>{m.pair?'双尺 · ':''}{guess?'看图挑战':progress.step?'第 '+progress.step+' / '+stepCount(m)+' 步':'准备摆直'}</span>
      </div>
      {!guess && <div class="bar"><i style={{width:100*progress.step/stepCount(m)+'%'}}/></div>}
      <span class="primary"><Play fill="currentColor" size={19}/>{guess?'继续挑战':'接着拼'}</span>
    </div>
  </button>
}

function Filter({ selected, change }: {selected: number, change:(n:number)=>void}) {
  return <div class="filters" role="group" aria-label="筛选造型">
    {[0,1,2,3,4,-2,-1].map(n=>
      <button key={n} aria-pressed={selected===n} onClick={()=>change(n)} aria-label={n===0?'全部难度':n===-2?'双尺':n<0?'拓展造型':n+' 星难度'}>
        {n===0?'全部':n===-2?'双尺':n<0?<><Shapes size={17}/>拓展造型</>:<Stars n={n}/>}
      </button>)}
  </div>
}

export const levels=[1,2,3,4]
const badges=['初次出发','转弯能手','立体高手','魔尺大师']
// One ruler is enough to earn every badge. Dual-ruler cards keep their own checks.
const journey=playable.filter(m=>!m.pair).sort((a,b)=>a.level-b.level || a.moves.length-b.moves.length)
const pairs=playable.filter(m=>m.pair)
const gallery=[...journey,...pairs]

export function Gallery({library,choose,resume,archive}:Props & {archive:()=>void}) {
  const [filter,setFilter]=useState(0)
  const p=library.progress[0], current=p && find(library,p.id)
  const list=gallery.filter(m=>m.id!==current?.id && (filter===0 || (filter===-2 ? m.pair : filter===-1 ? !m.card : m.level===filter)))
  return <main class="main">
    {current && <Resume m={current} progress={p} action={()=>resume(p)}/>}
    <div class="section-head">
      <h1>{current?'换个造型':'选个造型'}</h1>
      <LinkButton action={archive}>全部卡片</LinkButton>
    </div>
    <Filter selected={filter} change={setFilter}/>
    <div class="grid">
      {list.map((m,i)=><Tile key={m.id} model={m} index={i} library={library} choose={choose}/>)}
    </div>
    {!list.length && <p class="empty">这一组没有其他造型了，换一组看看吧。</p>}
  </main>
}

export function Archive({library,choose,back}:Omit<Props,'resume'> & {back:()=>void}) {
  return <main class="main">
    <div class="section-head"><Back back={back} name="图鉴"/><h1>全部卡片</h1><span class="meta">41 / 42 张</span></div>
    <div class="grid archive">
      {Array.from({length:42},(_,i)=>{
        const items=catalog.filter(m=>m.card===i+1)
        if(!items.length) return <div key={i} class="tile missing"><span class="number">{i+1}</span><span>缺失</span></div>
        if(items.length===1) return <Tile key={i} model={items[0]} choose={choose} index={i} library={library}/>
        return <section class={'double tone-'+i%8} key={i}>
          <div class="tile-meta"><span class="number">{i+1}</span><Stars n={items[0].level}/></div>
          {items.map(m=><button key={m.id} onClick={()=>choose(m)}>
            <Art model={m}/>
            <b>{m.name}{library.completed.includes(m.id)&&<Check size={15}/>}</b>
          </button>)}
        </section>
      })}
    </div>
  </main>
}

export function Quest({library,choose,resume}:Props) {
  const left=journey.filter(m=>!library.completed.includes(m.id))
  const [level,setLevel]=useState(left[0]?.level ?? 1)
  const current=left[0]
  const inGroup=journey.filter(m=>m.level===level)
  return <main class="main">
    <div class="section-head">
      <h1>我的成就</h1>
      <span class="score"><Trophy size={21}/>已拼好 {journey.length-left.length} / {journey.length}</span>
    </div>
    <div class="awards">
      {levels.map(n=>{
        const group=journey.filter(m=>m.level===n)
        const count=group.filter(m=>library.completed.includes(m.id)).length
        return <button key={n} class={count?'lit':''} aria-pressed={level===n} onClick={()=>setLevel(n)}>
          {group.length && count===group.length?<Trophy/>:<Award/>}
          <b>{badges[n-1]}</b>
          <span>{count} / {group.length}</span>
        </button>
      })}
    </div>
    <div class="section-head">
      <div class="heading"><h2>第 {level} 组</h2><Stars n={level}/></div>
      {current && <button class="link" onClick={()=>resume({id:current.id,step:library.progress.find(p=>p.id===current.id)?.step??0,mode:'guess'})}>
        <CirclePlay size={19}/>继续闯关<ArrowRight size={18}/>
      </button>}
    </div>
    <div class="grid">
      {inGroup.map((m,i)=><Tile key={m.id} model={m} choose={choose} library={library} index={i}/>)}
    </div>
    {level===4 && <>
      <div class="section-head">
        <h2>双尺加练</h2>
        <span class="meta">{pairs.filter(m=>library.completed.includes(m.id)).length} / {pairs.length}</span>
      </div>
      <div class="grid">
        {pairs.map((m,i)=><Tile key={m.id} model={m} choose={choose} library={library} index={i}/>)}
      </div>
    </>}
  </main>
}

export function Success({ model, library, home, again }: { model: Model, library: Library, home:()=>void, again:Choose }) {
  const next=(model.pair ? pairs : journey).find(m=>!library.completed.includes(m.id))
  return <Dialog label="拼好啦" className="success" onClose={home}>
    <div class="celebrate"><Trophy/><h2>{model.name}拼好啦！</h2></div>
    <Art model={model}/>
    <div class="pair">
      <button class="secondary" onClick={home}>回到图鉴</button>
      {next && <button class="primary" onClick={()=>again(next)}>下一个<ChevronRight/></button>}
    </div>
  </Dialog>
}
