import { useMemo, useRef, useState } from 'preact/hooks'
import { ArrowLeft, ChevronLeft, ChevronRight, Plus, Redo2, RotateCcw, RotateCw, Save, Undo2 } from 'lucide-preact'
import { collision, simplify } from '../model/collision.ts'
import { colorName, frames, geometry } from '../model/snake.ts'
import type { Move, Turn } from '../model/snake.ts'
import type { View } from '../model/view.ts'
import type { Library, Work } from '../storage.ts'
import { personal } from '../storage.ts'
import { basis, bestView, START_VIEW } from '../model/view.ts'
import { Stage } from '../view/Stage.tsx'
import { CanvasArt, Dialog, Locator, PieceName, Tile } from './Common.tsx'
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

type EditorProps = { back:()=>void, save:(work:Work)=>void, number:number }
export function Editor({ back, save, number }: EditorProps) {
  const [moves,setMoves]=useState<Move[]>([])
  const [cursor,setCursor]=useState(0)
  const [joint,setJoint]=useState(18)
  const [reset,setReset]=useState(0)
  const [active,setActive]=useState<Move>()
  const [problem,setProblem]=useState('')
  const [confirm,setConfirm]=useState<'leave'|'restart'|null>(null)
  const [result,setResult]=useState<Work>()
  const [name,setName]=useState('我的作品 '+number)
  const chosenView=useRef<View>()
  const poses=useMemo(()=>frames(moves),[moves])
  const current=poses[cursor]
  const busy=!!active
  const start=useRef(current)
  function pick(j:number){
    if (!busy) { setJoint(j);setProblem('') }
  }
  function animate(m: Move){
    start.current=current
    setActive(m)
    setJoint(m[0])
    setProblem('')
  }
  function turn(d: Turn){
    if (busy) return
    // Looking at the back of a hinge reverses its apparent clockwise turn.
    const eye=basis(chosenView.current??START_VIEW).normal
    const reverse=geometry(current)[joint].enter.dot(eye)<-1e-6
    const m: Move = [joint,reverse ? -d as Turn : d]
    const blocked=collision(current,m)
    if(blocked){
      const [a,b]=blocked
      setProblem('会碰到'+colorName(a-1)+'色和'+colorName(b-1)+'色的部分，换个方向试试')
      return
    }
    animate(m)
    setMoves([...moves.slice(0,cursor),m])
    setCursor(cursor+1)
  }
  function undo(){
    if (!cursor||busy)return
    const [j,d]=moves[cursor-1]
    animate([j,-d as Turn])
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
      setProblem('魔尺已经回到起点啦，先扭出一个新造型吧')
      return
    }
    const id='work-'+(globalThis.crypto?.randomUUID?.()??Date.now())
    setResult({ id, name, moves:short, view:chosenView.current??bestView(current) })
  }
  function restart(){
    setMoves([]);setCursor(0);setActive(undefined);setJoint(18);setProblem('')
    setReset(n=>n+1)
    chosenView.current=undefined;setConfirm(null)
  }
  return <main class="workspace editor">
    <header class="lesson-head">
      <button class="circle" aria-label="返回" onClick={()=>moves.length?setConfirm('leave'):back()}><ArrowLeft/></button>
      <h1>自由创作</h1>
      <div class="spacer"/>
      <button class="tool" onClick={undo} disabled={!cursor||busy}><Undo2/>撤销</button>
      <button class="tool" onClick={redo} disabled={cursor===moves.length||busy}><Redo2/>重做</button>
      <button class="tool" onClick={()=>setConfirm('restart')} disabled={!moves.length||busy}>重来</button>
    </header>
    <Stage key={reset} pose={active?start.current:current} move={active} selected={joint} editor
      onFinish={()=>setActive(undefined)} onPick={pick} onView={v=>chosenView.current=v}
      label="自由创作，点接缝选择转动的位置"/>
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
      <button class="secondary" disabled={busy} onClick={()=>turn(1)}><RotateCcw/>左转一格</button>
      <button class="secondary" disabled={busy} onClick={()=>turn(-1)}><RotateCw/>右转一格</button>
      <button class="primary" disabled={!cursor||busy} onClick={prepare}><Save/>保存作品</button>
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
      <h2>{confirm==='leave'?'离开创作？':'从头再来？'}</h2>
      <p>这次没保存的转动会丢失。</p>
      <div class="pair">
        <button class="secondary" onClick={confirm==='leave'?back:restart}>{confirm==='leave'?'离开':'重新开始'}</button>
        <button class="primary" onClick={()=>setConfirm(null)}>继续创作</button>
      </div>
    </Dialog>}
  </main>
}
