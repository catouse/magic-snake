import { useRef, useState } from 'preact/hooks'
import { Download, HardDrive, Monitor, Moon, Sun, Upload, WifiOff } from 'lucide-preact'
import { backup, restore } from '../storage.ts'
import { setSoundEnabled, setSoundVolume, soundEnabled, soundVolume } from '../sound.ts'
import type { Library } from '../storage.ts'
import { Dialog } from './Common.tsx'

const appearances=[['system','跟随系统',Monitor],['light','浅色',Sun],['dark','深色',Moon]] as const
type Appearance=typeof appearances[number][0]

// Update only the document colours. An ongoing turn must not be interrupted.
function applyAppearance(){
  const root=document.documentElement
  root.dataset.theme=root.dataset.appearance || (matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')
  document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!.content=getComputedStyle(root).backgroundColor
}

export function watchAppearance(){
  const system=matchMedia('(prefers-color-scheme: dark)')
  applyAppearance()
  system.addEventListener('change',applyAppearance)
  return ()=>system.removeEventListener('change',applyAppearance)
}

function AppearancePicker(){
  const {dataset}=document.documentElement
  const [selected,setSelected]=useState(dataset.appearance || 'system')
  function choose(mode:Appearance){
    if(mode==='system')delete dataset.appearance
    else dataset.appearance=mode
    applyAppearance()
    setSelected(mode)
    try { localStorage.setItem('magic-snake-36:theme',mode) } catch { /* Keep this session usable. */ }
  }
  return <fieldset class="appearance">
    <legend>外观</legend>
    <div>
      {appearances.map(([mode,label,Icon])=><label key={mode}>
        <input type="radio" name="appearance" value={mode} checked={selected===mode} onChange={()=>choose(mode)}/>
        <Icon size={19}/>{label}
      </label>)}
    </div>
  </fieldset>
}

function SoundSettings(){
  const [enabled,setEnabled]=useState(soundEnabled)
  const [volume,setVolume]=useState(soundVolume)
  const percent=volume+'%'
  return <>
    <label class="switch-row">操作音效
      <input type="checkbox" role="switch" checked={enabled} onChange={e=>{
        setEnabled(e.currentTarget.checked)
        setSoundEnabled(e.currentTarget.checked)
      }}/>
    </label>
    <label class="scrub volume">音量
      <input type="range" min="0" max="100" step="1" value={volume} disabled={!enabled}
        aria-label="音效音量" aria-valuetext={percent} style={{'--played':percent}}
        onInput={e=>setVolume(e.currentTarget.valueAsNumber)}
        onChange={e=>setSoundVolume(e.currentTarget.valueAsNumber)}/>
      <span aria-hidden="true">{percent}</span>
    </label>
  </>
}

function download(library: Library) {
  const url=URL.createObjectURL(new Blob([backup(library)],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=url
  a.download='百变魔尺-'+new Date().toISOString().slice(0,10)+'.json'
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}

function counts(lib: Library) {
  return lib.works.length+' 件作品、'+lib.progress.length+' 个进度、'+lib.completed.length+' 个已完成造型'
}
export function Settings({ library, close, replace, status }: {
  library: Library, close:()=>void, replace:(l:Library)=>Promise<void>, status:string
}) {
  const input=useRef<HTMLInputElement>(null)
  const [preview,setPreview]=useState<Library>()
  const [msg,setMsg]=useState('')
  const [busy,setBusy]=useState(false)
  async function read(file: File){
    setMsg('');setBusy(true)
    try {
      setPreview(restore(await file.text()))
    }catch(e){setMsg(e instanceof Error?e.message:'文件读取失败，请重新选择。')}
    finally{ setBusy(false) }
  }
  async function confirm(){
    if(!preview||busy)return
    setBusy(true)
    try{
      await replace(preview)
      setPreview(undefined)
      setMsg('已恢复备份。')
    }catch{
      setMsg('本机无法保存，请检查剩余空间。原来的记录已保留。')
    }finally{setBusy(false)}
  }
  return <Dialog label="本机与备份" className="settings" onClose={()=>!busy&&close()}>
    {!preview ? <>
      <h2>本机与备份</h2>
      <AppearancePicker/>
      <SoundSettings/>
      <h3><HardDrive/>本机记录</h3>
      <p>{counts(library)}</p>
      <div class="pair">
        <button class="primary" onClick={()=>download(library)}><Download/>导出备份</button>
        <button class="secondary" disabled={busy} onClick={()=>input.current?.click()}><Upload/>恢复备份</button>
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={e=>{
          const file=e.currentTarget.files?.[0]
          if(file)read(file)
          e.currentTarget.value=''
        }}/>
      </div>
      <p class="subtle">记录只保存在本机。换设备或清理数据前，把备份存到「文件」。</p>
      <h3><WifiOff/>离线使用</h3>
      <p class="offline-state">{status}</p>
      <details>
        <summary>怎样安装到 iPad？</summary>
        <p>用 Safari 点「分享」，选择「添加到主屏幕」。找不到时点「查看更多」。如果看到「作为网页 App 打开」，请打开它，再点「添加」。</p>
        <p>从主屏幕联网打开一次，看到「已准备好离线使用」后就可以断网了。</p>
        <p>浏览器和主屏幕可能分别保存记录。要带上之前的作品，可先导出备份，再从主屏幕打开并恢复。</p>
      </details>
    </> : <>
      <h2>要覆盖本机记录吗？</h2>
      <h3>现在</h3><p>{counts(library)}</p>
      <h3>恢复后</h3><p>{counts(preview)}</p>
      <p>备份会替换这里的所有记录，未收录的作品和进度会丢失。</p>
      <div class="pair">
        <button class="secondary" disabled={busy} onClick={()=>setPreview(undefined)}>取消</button>
        <button class="primary" disabled={busy} onClick={confirm}>确认覆盖并恢复</button>
      </div>
    </>}
    {msg&&<p class="feedback" role="status">{msg}</p>}
  </Dialog>
}
