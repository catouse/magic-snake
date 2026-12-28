import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { BookOpen, Blocks, Settings as Gear, Trophy } from 'lucide-preact'
import type { Model } from './data/catalog.ts'
import { playable } from './data/catalog.ts'
import type { Move, Piece } from './model/snake.ts'
import type { View } from './model/view.ts'
import { displayView, rulerView } from './model/view.ts'
import { screenRecipe } from './model/play.ts'
import { complete, emptyLibrary, find, isScreen, personal, readLibrary, saveProgress, writeLibrary } from './storage.ts'
import type { Library, Session, Work } from './storage.ts'
import { activateUpdate, prepareOffline, updateReady } from './offline.ts'
import { playSound } from './sound.ts'
import { Archive, Gallery, Preview, Quest, Success } from './ui/Gallery.tsx'
import { Lesson } from './ui/Lesson.tsx'
import { ScreenPlay } from './ui/ScreenPlay.tsx'
import { Home } from './ui/Home.tsx'
import { Editor, Studio } from './ui/Studio.tsx'
import type { EditorSource } from './ui/Studio.tsx'
import { Settings, watchAppearance } from './ui/Settings.tsx'
import './style.css'
import './home.css'
import './screen.css'
import './dark.css'

const tabs = [['gallery','图鉴',BookOpen],['quest','闯关',Trophy],['studio','创作',Blocks]] as const
type Page = typeof tabs[number][0] | 'archive' | 'home'

function UpdateNotice({saved}:{saved?:Promise<void>}) {
  const [state,setState]=useState<'ready'|'busy'|'failed'>('ready')
  async function apply(button:HTMLButtonElement) {
    setState('busy')
    try {
      await saved
      await activateUpdate()
      // Don't interrupt a preview, lesson or editor opened during activation.
      if(button.isConnected && !document.querySelector('dialog[open]')) location.reload()
      else setState('ready')
    } catch { setState('failed') }
  }
  return <div class="update-notice">
    <span role="status">{state==='failed'?'更新失败，请联网重试':'新版已下载'}</span>
    <button class="primary" disabled={state==='busy'} onClick={e=>apply(e.currentTarget)}>
      {state==='busy'?'正在更新…':'立即更新'}
    </button>
  </div>
}

function App() {
  const [library,setLibrary]=useState<Library>()
  const [page,setPage]=useState<Page>('home')
  const [featured,setFeatured]=useState<string>()
  const [dialog,setDialog]=useState<Model>()
  const [settings,setSettings]=useState(false)
  const [editing,setEditing]=useState<EditorSource>()
  const [lesson,setLesson]=useState<Session>()
  const [won,setWon]=useState<{model:Model,pieces?:Piece[],challenge:boolean,turns?:Move[]}>()
  const [warning,setWarning]=useState('')
  const [offline,setOffline]=useState('正在准备离线资源…')
  const [unreadable,setUnreadable]=useState(false)
  const saving=useRef<Promise<void>>()
  useEffect(()=>{
    readLibrary().then(setLibrary).catch(()=>{
      setUnreadable(true)
      setLibrary(emptyLibrary())
      setWarning('无法读取本机记录。当前进度只在本次打开时保留。')
    })
    prepareOffline(setOffline)
    return watchAppearance()
  },[])
  function update(l:Library) {
    setLibrary(l)
    if(unreadable) return
    saving.current=writeLibrary(l)
    saving.current.then(()=>setWarning('')).catch(()=>setWarning('本机保存失败，请导出备份。'))
  }
  if (!library) return <div class="loading"><img src="./mark.svg" alt="百变魔尺"/></div>
  function navigate(tab: Page){
    setPage(tab);window.scrollTo(0,0)
  }
  function start(p:Session){
    if(!lesson)playSound('pick')
    setDialog(undefined)
    setFeatured(p.id)
    setLesson(p)
    update(saveProgress(library!,p))
  }
  function edit(moves:Move[],view?:View,adjusted=false){
    playSound('pick')
    setEditing({moves,view,adjusted})
  }
  function store(w:Work){
    playSound('done')
    update({...library!,works:[w,...library!.works]})
    setEditing(undefined)
    setWon(undefined)
    if(page!=='studio')navigate('studio')
    setDialog(personal(w))
  }
  const handlers={library,choose:setDialog,resume:start}
  const current=lesson&&find(library,lesson.id)
  const favorite=find(library,featured??library.progress[0]?.id)??playable[0]
  function finish(pieces?:Piece[]){
    if(!lesson || !current)return
    playSound('done')
    const turns=isScreen(lesson) && !current.pair ? lesson.turns : undefined
    update(complete(library!,current.id,lesson.mode))
    setLesson(undefined)
    setWon({model:current,pieces,turns,challenge:lesson.mode==='challenge'||lesson.mode==='guess'})
  }
  function editWin(angle?:View){
    if(!won?.turns || !won.pieces)return
    const {model,pieces,turns}=won
    const view=angle??(model.personal?model.view:displayView(pieces,model.view))
    edit(screenRecipe(turns),rulerView(pieces[0],view),!!angle)
  }
  function back(){setLesson(undefined)}
  return <>
    {warning && <button class="warning" onClick={()=>setSettings(true)}>{warning}</button>}
    {lesson && current ? isScreen(lesson) ?
      <ScreenPlay key={current.id} model={current} progress={lesson} change={start} back={back} finish={finish}/> :
      <Lesson key={current.id} model={current} progress={lesson} change={start} back={back} finish={()=>finish()} />
      :editing ? <Editor source={editing} back={()=>setEditing(undefined)} save={store} number={library.works.length+1}/> :
      <>
        <header class="site-header">
          <div class="header-inner">
            <button class="brand" onClick={()=>navigate('home')} aria-label="百变魔尺首页">
              <img src="./mark.svg" alt=""/>百变魔尺
            </button>
            <nav aria-label="主导航">
              {tabs.map(([id,name,Icon])=><button key={id} aria-current={page===id||id==='gallery'&&(page==='archive'||page==='home')?'page':undefined} onClick={()=>navigate(id)}>
                <Icon/>{name}
              </button>)}
            </nav>
            <button class="circle settings-button" onClick={()=>setSettings(true)} aria-label="本机与备份"><Gear/></button>
          </div>
        </header>
        {(page==='home'||page==='gallery') && offline===updateReady && !warning && <UpdateNotice saved={saving.current}/>}
        {page==='home' && <Home {...handlers} model={favorite} paused={!!(dialog||settings||won)}
          select={m=>{playSound('pick');setFeatured(m.id)}} gallery={()=>navigate('gallery')}/>}
        {page==='gallery' && <Gallery {...handlers} archive={()=>navigate('archive')} back={()=>navigate('home')}/>}
        {page==='archive' && <Archive library={library} choose={setDialog} back={()=>navigate('gallery')}/>}
        {page==='quest' && <Quest {...handlers}/>}
        {page==='studio' && <Studio library={library} choose={setDialog} create={()=>edit([])}/>}
      </>}
    {settings && <Settings library={library} status={offline} close={()=>setSettings(false)}
      replace={async l=>{
        await writeLibrary(l)
        saving.current=undefined
        setLibrary(l);setWarning('');setUnreadable(false);setLesson(undefined);setFeatured(undefined)
      }}/>}
    {!editing && dialog && <Preview key={dialog.id} model={dialog} {...handlers} challenge={page==='quest'} close={()=>setDialog(undefined)}
      remix={dialog.personal?angle=>edit(dialog.moves,angle??dialog.view,!!angle):undefined}/>}
    {!editing && won && <Success {...won} library={library} remix={won.turns?editWin:undefined}
      home={()=>{setWon(undefined);navigate(won.pieces?'home':'gallery')}}
      again={m=>{
        if(won.challenge)navigate('quest')
        else if(page==='quest')navigate('gallery')
        setWon(undefined);setDialog(m)
      }}/>}
  </>
}

render(<App/>,document.getElementById('app')!)
