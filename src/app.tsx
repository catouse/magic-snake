import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { BookOpen, Boxes, Settings2, Trophy } from 'lucide-preact'
import type { Model } from './data/catalog.ts'
import { complete, emptyLibrary, find, personal, readLibrary, saveProgress, writeLibrary } from './storage.ts'
import type { Library, Progress, Work } from './storage.ts'
import { activateUpdate, prepareOffline, updateReady } from './offline.ts'
import { Archive, Gallery, Preview, Quest, Success } from './ui/Gallery.tsx'
import { Lesson } from './ui/Lesson.tsx'
import { Editor, Studio } from './ui/Studio.tsx'
import { Settings } from './ui/Settings.tsx'
import './style.css'

const tabs = [['gallery','图鉴',BookOpen],['quest','闯关',Trophy],['studio','创作',Boxes]] as const
type Page = typeof tabs[number][0] | 'archive'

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
  const [page,setPage]=useState<Page>('gallery')
  const [dialog,setDialog]=useState<Model>()
  const [settings,setSettings]=useState(false)
  const [editing,setEditing]=useState(false)
  const [lesson,setLesson]=useState<Progress>()
  const [won,setWon]=useState<Model>()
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
  function start(p:Progress){
    setDialog(undefined)
    setLesson(p)
    update(saveProgress(library!,p))
  }
  function store(w:Work){
    update({...library!,works:[w,...library!.works]})
    setEditing(false)
    setDialog(personal(w))
  }
  const handlers={library,choose:setDialog,resume:start}
  const current=lesson&&find(library,lesson.id)
  return <>
    {warning && <button class="warning" onClick={()=>setSettings(true)}>{warning}</button>}
    {lesson && current ?
      <Lesson key={current.id} model={current} progress={lesson} change={start}
        back={()=>setLesson(undefined)}
        finish={()=>{
          update(complete(library,current.id))
          setLesson(undefined)
          setWon(current)
        }} />
      :editing ? <Editor back={()=>setEditing(false)} save={store} number={library.works.length+1}/> :
      <>
        <header class="site-header">
          <div class="header-inner">
            <button class="brand" onClick={()=>navigate('gallery')} aria-label="百变魔尺首页">
              <img src="./mark.svg" alt=""/>百变魔尺
            </button>
            <nav aria-label="主导航">
              {tabs.map(([id,name,Icon])=><button key={id} aria-current={page===id||id==='gallery'&&page==='archive'?'page':undefined} onClick={()=>navigate(id)}>
                <Icon/>{name}
              </button>)}
            </nav>
            <button class="circle settings-button" onClick={()=>setSettings(true)} aria-label="本机与备份"><Settings2/></button>
          </div>
        </header>
        {page==='gallery' && offline===updateReady && !warning && <UpdateNotice saved={saving.current}/>}
        {page==='gallery' && <Gallery {...handlers} archive={()=>navigate('archive')}/>}
        {page==='archive' && <Archive library={library} choose={setDialog} back={()=>navigate('gallery')}/>}
        {page==='quest' && <Quest {...handlers}/>}
        {page==='studio' && <Studio library={library} choose={setDialog} create={()=>setEditing(true)}/>}
      </>}
    {settings && <Settings library={library} status={offline} close={()=>setSettings(false)}
      replace={async l=>{
        await writeLibrary(l)
        saving.current=undefined
        setLibrary(l);setWarning('');setUnreadable(false);setLesson(undefined)
      }}/>}
    {dialog && <Preview key={dialog.id} model={dialog} {...handlers} close={()=>setDialog(undefined)}/>}
    {won && <Success model={won} library={library} home={()=>{setWon(undefined);navigate('gallery')}}
      again={m=>{setWon(undefined);setDialog(m)}}/>}
  </>
}

render(<App/>,document.getElementById('app')!)
