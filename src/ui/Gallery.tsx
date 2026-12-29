import { useRef, useState } from 'preact/hooks'
import { ArrowRight, Award, Check, ChevronRight, CirclePlay, Image, Pencil, Rotate3D, Shapes, Trophy } from 'lucide-preact'
import { catalog, playable } from '../data/catalog.ts'
import type { Model } from '../data/catalog.ts'
import { frames } from '../model/snake.ts'
import { PlayChoices, screenStart } from './Home.tsx'
import type { Piece } from '../model/snake.ts'
import type { View } from '../model/view.ts'
import type { Library, Session } from '../storage.ts'
import { hasProgress } from '../storage.ts'
import { Stage } from '../view/Stage.tsx'
import { Art, Back, CardNumber, Dialog, LinkButton, Stars, Tile } from './Common.tsx'
import type { Choose } from './Common.tsx'

interface Props {
  library: Library
  choose: Choose
  resume: (p: Session) => void
}

type Remix = (view?:View)=>void
export function Preview({ model:m, library, resume, choose, close, challenge, remix }: Props & {model: Model,close:()=>void,challenge:boolean,remix?:Remix}) {
  const [original, setOriginal]=useState(false)
  const angle=useRef<View>()
  const variant=m.pair && playable.find(other=>other.variantOf===m.id)
  const source=m.variantOf ? catalog.find(item=>item.id===m.variantOf) : m.card ? m : undefined
  return <Dialog label={m.name} onClose={close} className="preview">
    <div class="heading"><h2>{m.name}</h2><Stars n={m.level}/>
      {remix && <button class="tool remix" onClick={()=>remix(angle.current)}><Pencil/>改一改</button>}
      {m.inferred && <span class="pair-tag">推算版</span>}
      {source && !source.inferred && <button class="tool" onClick={()=>setOriginal(!original)}>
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
      <Stage pose={frames(m.moves).at(-1)!} pair={m.pair} view={m.view} tiltFlat={!m.personal} label={m.name}
        onView={v=>angle.current=v}/>}
    {original && (m.variantOf || m.pair) && <p class="variant-note">{m.note}</p>}
    <PlayChoices model={m} resume={resume} library={library} context={challenge?'quest':'gallery'}/>
    {variant && <button class="variant" onClick={()=>choose(variant)}>
      <Art model={variant}/>36 段改编版「{variant.name}」<ChevronRight size={20}/>
    </button>}
    {m.variantOf && source?.pair && <button class="variant" onClick={()=>choose(source)}>
      <Art model={source}/>双尺版「{source.name}」<ChevronRight size={20}/>
    </button>}
  </Dialog>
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

export function Gallery({library,choose,archive,back}:Omit<Props,'resume'> & {archive:()=>void,back:()=>void}) {
  const [filter,setFilter]=useState(0)
  const list=gallery.filter(m=>filter===0 || (filter===-2 ? m.pair : filter===-1 ? !m.card : m.level===filter))
  return <main class="main">
    <div class="section-head">
      <div class="heading gallery-title"><Back name="首页" back={back}/><h1>全部造型</h1></div>
      <LinkButton action={archive}>按卡号找</LinkButton>
    </div>
    <Filter selected={filter} change={setFilter}/>
    <div class="grid">
      {list.map((m,i)=><Tile key={m.id} model={m} index={i} library={library} choose={choose}/>)}
    </div>
    {!list.length && <p class="empty">这一组没有其他造型了，换一组看看吧。</p>}
  </main>
}

const cards:Model[][]=[]
for(const m of catalog) if(m.card) (cards[m.card-1]??=[]).push(m)

export function Archive({library,choose,back}:Omit<Props,'resume'> & {back:()=>void}) {
  return <main class="main">
    <div class="section-head"><Back back={back} name="图鉴"/><h1>全部卡片</h1><span class="meta">共 {cards.length} 张</span></div>
    <div class="grid archive">
      {cards.map((items,i)=>{
        if(items.length===1) return <Tile key={i} model={items[0]} choose={choose} index={i} library={library}/>
        return <section class={'double tone-'+i%8} key={i}>
          <div class="tile-meta"><CardNumber model={items[0]}/><Stars n={items[0].level}/></div>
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
  const recent=library.progress.find(p=>p.mode==='challenge' && hasProgress(p) && !library.completed.includes(p.id))
  const last=playable.find(m=>m.id===recent?.id)
  const [level,setLevel]=useState(last?.pair?4:last?.level??left[0]?.level??1)
  const inGroup=journey.filter(m=>m.level===level)
  const current=last && (last.pair?4:last.level)===level ? last : left.find(m=>m.level===level)
  const game=current && screenStart(library,current.id,true)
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
      {game && <button class="link" onClick={()=>resume(game)}>
        <CirclePlay size={19}/>{hasProgress(game)?'继续闯关':'开始闯关'}<ArrowRight size={18}/>
      </button>}
    </div>
    <div class="grid">
      {inGroup.map((m,i)=><Tile key={m.id} model={m} choose={choose} library={library} index={i} challenge/>)}
    </div>
    {level===4 && <>
      <div class="section-head">
        <h2>双尺加练</h2>
        <span class="meta">{pairs.filter(m=>library.completed.includes(m.id)).length} / {pairs.length}</span>
      </div>
      <div class="grid">
        {pairs.map((m,i)=><Tile key={m.id} model={m} choose={choose} library={library} index={i} challenge/>)}
      </div>
    </>}
  </main>
}

export function Success({ model, library, home, again, pieces, remix }: { model: Model, library: Library, home:()=>void, again:Choose, pieces?:Piece[], remix?:Remix }) {
  const next=(model.pair ? pairs : journey).find(m=>!library.completed.includes(m.id))
  const angle=useRef<View>()
  return <Dialog label="拼好啦" className="success" onClose={home}>
    <div class="celebrate"><Trophy/><h2>{model.name}拼好啦！</h2></div>
    {pieces?<Stage pose={[]} pieces={pieces} view={model.view} tiltFlat={!model.personal} label={model.name+'作品'}
      onView={v=>angle.current=v}/>:<Art model={model}/>}
    <div class="pair">
      <button class={remix && next?'link':'secondary'} onClick={home}>{pieces?'回首页':'回到图鉴'}</button>
      {remix && <button class={'remix '+(next?'secondary':'primary')} onClick={()=>remix(angle.current)}><Pencil size={18}/>改一改</button>}
      {next && <button class="primary" onClick={()=>again(next)}>再拼一个<ChevronRight/></button>}
    </div>
  </Dialog>
}
