import { useMemo, useRef, useState } from 'preact/hooks'
import { ArrowLeft, ChevronLeft, ChevronRight, Plus, Redo2, Save, Undo2 } from 'lucide-preact'
import { collision, simplify } from '../model/collision.ts'
import { frames } from '../model/snake.ts'
import type { Move, Turn } from '../model/snake.ts'
import type { View } from '../model/view.ts'
import type { Library, Work } from '../storage.ts'
import { personal } from '../storage.ts'
import { bestView } from '../model/view.ts'
import { Stage } from '../view/Stage.tsx'
import { playSound } from '../sound.ts'
import { blockedText, CanvasArt, Dialog, Locator, PieceName, Tile } from './Common.tsx'
import type { Choose } from './Common.tsx'

export function Studio({ library, choose, create }: { library: Library, choose: Choose, create:()=>void }) {
  return <main class="main">
    <div class="section-head"><h1>我的作品</h1></div>
    <div class="grid">
      <button class="new-work" onClick={create}><Plus/>自由创作</button>
      {library.works.map((w,i)=><Tile key={w.id} model={personal(w)} choose={choose} library={library} index={i}/>)}
    </div>
  </main>
}

export type EditorSource = { moves:Move[], view?:View, adjusted:boolean }
type EditorProps = { source:EditorSource, back:()=>void, save:(work:Work)=>void, number:number }
export function Editor({ source, back, save, number }: EditorProps) {
  // The imported route is a fixed prefix. Only edits after it can be
  // undone, but a saved tutorial still starts at the straight ruler.
  const base=source.moves.length, initialJoint=source.moves.at(-1)?.[0]??18
  const title=base?'改一改':'自由创作'
  const [moves,setMoves]=useState(source.moves)
  const [cursor,setCursor]=useState(base)
  const [joint,setJoint]=useState(initialJoint)
  const [reset,setReset]=useState(0)
  const [active,setActive]=useState<{move:Move,undoing:boolean}>()
  const [contact,setContact]=useState<[number,number]>()
  const [problem,setProblem]=useState('')
  const [confirm,setConfirm]=useState<'leave'|'restart'|null>(null)
  const [result,setResult]=useState<Work>()
  const [name,setName]=useState('我的作品 '+number)
  const chosenView=useRef(source.adjusted?source.view:undefined)
  const poses=useMemo(()=>frames(moves),[moves])
  const current=poses[cursor]
  const canUndo=cursor>base
  const edited=moves.length>base
  const busy=!!active
  const start=useRef(current)
  function clearWarning(){
    setProblem('');setContact(undefined)
  }
  function pick(j:number){
    if (!busy) { playSound('pick');setJoint(j);clearWarning() }
  }
  function animate(m: Move,undoing=false){
    start.current=current
    setActive({move:m,undoing})
    setJoint(m[0])
    clearWarning()
  }
  function turn(d: Turn){
    if (busy) return
    const m: Move = [joint,d]
    const blocked=collision(current,m)
    if(blocked){
      playSound('stop')
      setContact(blocked)
      setProblem(blockedText(current,m,canUndo,blocked))
      return
    }
    animate(m)
    setMoves([...moves.slice(0,cursor),m])
    setCursor(cursor+1)
  }
  function undo(){
    if (!canUndo||busy)return
    const [j,d]=moves[cursor-1]
    animate([j,-d as Turn],true)
    setCursor(cursor-1)
  }
  function redo(){
    if (cursor>=moves.length||busy)return
    animate(moves[cursor])
    setCursor(cursor+1)
  }
  function prepare(){
    const short=simplify(moves.slice(0,cursor))
    if (!short.length) {
      playSound('stop')
      setProblem(base?'魔尺已经摆直啦，先扭出一个新造型吧':'魔尺已经回到起点啦，先扭出一个新造型吧')
      return
    }
    const id='work-'+(globalThis.crypto?.randomUUID?.()??Date.now())
    setResult({ id, name, moves:short, view:chosenView.current??bestView(current) })
  }
  function restart(){
    setMoves(source.moves);setCursor(base);setActive(undefined);setJoint(initialJoint);clearWarning()
    setReset(n=>n+1)
    chosenView.current=source.adjusted?source.view:undefined;setConfirm(null)
  }
  return <main class="workspace editor">
    <header class="lesson-head">
      <button class="circle" aria-label="返回" onClick={()=>edited?setConfirm('leave'):back()}><ArrowLeft/></button>
      <h1>{title}</h1>
      <div class="spacer"/>
      <button class="tool" onClick={undo} disabled={!canUndo||busy}><Undo2/>撤销</button>
      <button class="tool" onClick={redo} disabled={cursor===moves.length||busy}><Redo2/>重做</button>
      <button class="tool" onClick={()=>setConfirm('restart')} disabled={!edited||busy}>重来</button>
    </header>
    <Stage key={reset} pose={active?start.current:current} view={source.view} move={active?.move} selected={joint} editor blocked={contact}
      onFinish={()=>{playSound(active?.undoing?'undo':'turn');setActive(undefined)}} onPick={pick} onTurn={turn} onView={v=>chosenView.current=v}
      label={title+'，点接缝选择转动的位置'}/>
    <div class="edit-controls">
      <div class={'notice'+(problem?' problem':'')} aria-live="polite">
        {problem||<>点接缝，握住<PieceName i={joint-1}/>转动<PieceName i={joint}/></>}
      </div>
      <div class="picker">
        <button class="circle" onClick={()=>pick(joint-1)} disabled={busy||joint===1} aria-label="上一道缝"><ChevronLeft/></button>
        <Locator joint={joint} pick={pick}/>
        <button class="circle" onClick={()=>pick(joint+1)} disabled={busy||joint===35} aria-label="下一道缝"><ChevronRight/></button>
      </div>
    </div>
    <footer class="playbar">
      <button class="primary" disabled={!canUndo||busy} onClick={prepare}><Save/>{base?'另存为新作品':'保存作品'}</button>
    </footer>
    {result && <Dialog onClose={()=>setResult(undefined)} label="保存作品" className="save">
      <h2>保存作品</h2>
      <CanvasArt pose={current} view={result.view}/>
      <p>生成 {result.moves.length} 步教程{cursor>result.moves.length?'，已省去 '+(cursor-result.moves.length)+' 步重复尝试':''}</p>
      <form onSubmit={e=>{e.preventDefault();if(name.trim())save({...result,name:name.trim()})}}>
        <input maxLength={24} aria-label="作品名" value={name} onFocus={e=>e.currentTarget.select()} onInput={e=>setName(e.currentTarget.value)}/>
        <button type="submit" class="primary" disabled={!name.trim()}>保存</button>
      </form>
    </Dialog>}
    {confirm && <Dialog label="放弃这次创作" onClose={()=>setConfirm(null)}>
      <h2>{confirm==='leave'?'离开创作？':base?'回到原来的造型？':'从头再来？'}</h2>
      <p>这次没保存的转动会丢失。</p>
      <div class="pair">
        <button class="secondary" onClick={confirm==='leave'?back:restart}>{confirm==='leave'?'离开':'重新开始'}</button>
        <button class="primary" onClick={()=>setConfirm(null)}>继续创作</button>
      </div>
    </Dialog>}
  </main>
}
