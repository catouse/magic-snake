import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Eye, Lightbulb, ListOrdered, Pause, Play, Repeat, RotateCcw, RotateCw, ScanLine } from 'lucide-preact'
import type { Model } from '../data/catalog.ts'
import type { Progress } from '../storage.ts'
import { frames, geometry, locate, COUNT } from '../model/snake.ts'
import type { Move, Pose } from '../model/snake.ts'
import { basis, bestView } from '../model/view.ts'
import { countView } from '../model/guide.ts'
import { Stage } from '../view/Stage.tsx'
import { CanvasArt, Dialog, Locator, PieceName } from './Common.tsx'

interface LessonProps {
  model: Model
  progress: Progress
  change: (progress:Progress) => void
  finish: () => void
  back: () => void
}
function Steps({ model, poses, step, select, close }: {
  model: Model, poses: Pose[], step: number, select: (i: number)=>void, close:()=>void
}) {
  const list=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const box=list.current!
    const current=box.querySelector<HTMLElement>('[aria-current=step]')!
    box.scrollTop=current.offsetTop-(box.clientHeight-current.offsetHeight)/2
  },[step])
  return <Dialog label="选择步骤" className="steps" onClose={close}>
    <h2>选和手里一样的形状</h2>
    <div class="step-list" ref={list}>
      {poses.map((p,i)=><button key={i} aria-current={step===i?'step':undefined} onClick={()=>select(i)}>
        <CanvasArt pose={p} view={i===poses.length-1?model.view:bestView(p)}/>
        {i?'第 '+i+' 步':'从头开始'}
      </button>)}
    </div>
  </Dialog>
}

function guideText(pose:Pose,j:number,previous?:number) {
  const {start,distance,direction}=locate(j,previous,pose)
  if (!distance) return '还是这道缝'
  if (start===0 || start===COUNT) return '从'+(start?'绿':'深蓝')+'头数第 '+distance+' 道缝'
  return (start===previous?'从上次那道缝':'从圆点处')+'往'+(direction>0?'绿':'蓝')+'头数 '+distance+' 道'
}

function CountSeams({pose,joint,previous,close,replay}:{
  pose:Pose, joint:number, previous?:number, close:()=>void, replay:()=>void
}) {
  const {start,distance,direction}=locate(joint,previous,pose)
  const anchor=start>0 && start<COUNT ? start : undefined
  const [number,setNumber]=useState(1)
  const [paused,setPaused]=useState(false)
  const point=start+direction*number
  const done=point===joint
  const view=useMemo(()=>countView(pose,joint,previous),[pose,joint,previous])
  useEffect(()=>{
    if (done || paused) return
    const timer=window.setTimeout(()=>setNumber(n=>n+1),1050)
    const hide=()=>{if(document.hidden)setPaused(true)}
    document.addEventListener('visibilitychange',hide)
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',hide)}
  },[number,paused,done])
  return <Dialog label="数一数" onClose={close} className="preview count">
    <h2>{guideText(pose,joint,previous)}</h2>
    <Stage pose={pose} view={view} selected={point} previous={anchor} label="转动前的魔尺"/>
    <div class="count-line">
      <button class="circle" disabled={number===1} onClick={()=>{setPaused(true);setNumber(number-1)}} aria-label="退一道"><ChevronLeft/></button>
      <strong>第 {number} / {distance} 道</strong>
      <PieceName i={point-1}/><PieceName i={point}/>
      <button class="circle" disabled={done} onClick={()=>{setPaused(true);setNumber(number+1)}} aria-label="数下一道"><ChevronRight/></button>
    </div>
    <Locator joint={point} previous={anchor}/>
    <div class="pair">
      <button class="secondary" onClick={()=>{if(done)setNumber(1);setPaused(!done && !paused)}}>
        {done?<><RotateCcw/>再数一次</>:paused?<><Play/>接着数</>:<><Pause/>暂停</>}
      </button>
      <button class="primary" onClick={replay}><Play/>看怎么转</button>
    </div>
  </Dialog>
}

function Instruction({ pose, move, previous, count, reverse }: { pose:Pose, move: Move, previous?: Move, count?:()=>void, reverse?:boolean }) {
  const [j,d]=move
  const guide=guideText(pose,j,previous?.[0])
  const {start}=locate(j,previous?.[0],pose)
  return <div class="instruction">
    {count && j!==previous?.[0] ?
      <button class="guide" onClick={count} aria-label="数一数">{guide}<ScanLine size={20}/></button> :
      <div>{guide}</div>}
    <div class="action-copy">
      <PieceName i={j-1}/>握住
      <span class="divider"/>
      <PieceName i={j}/>{(d>0)!==!!reverse?<RotateCcw/>:<RotateCw/>}{Math.abs(d)===2?'转半圈':'转一格'}
    </div>
    {!count && start>0 && start<COUNT && start!==previous?.[0] && <Locator joint={j} previous={start}/>}
  </div>
}

export function Lesson({ model, progress, change, finish, back }: LessonProps) {
  const {step,mode}=progress
  const count=model.moves.length
  const guess=mode==='guess', ready=step===0
  const poses=useMemo(()=>frames(model.moves),[model.id])
  const [loop,setLoop]=useState(false)
  const [replay,setReplay]=useState(0)
  const [steps,setSteps]=useState(false)
  const [compare,setCompare]=useState(false)
  const [counting,setCounting]=useState(false)
  const [reverse,setReverse]=useState(false)
  const [hint,setHint]=useState(0)
  const hintView=useMemo(()=>hint===count ? model.view : bestView(poses[hint]),[hint,poses])
  const hintReverse=useMemo(()=>hint>0 && geometry(poses[hint-1])[model.moves[hint-1][0]].enter.dot(basis(hintView).normal)<0,[hintView,hint,poses])
  const move=model.moves[step-1]
  const previous=model.moves[step-2]?.[0]
  const start=move && locate(move[0],previous,poses[step-1]).start
  const anchor=start>0 && start<COUNT ? start : undefined
  const axis=useMemo(()=>move && geometry(poses[step-1])[move[0]].enter,[step,poses])
  const endView=useMemo(()=>step===count ? model.view : bestView(poses[step]), [poses,step])
  const comparison=step===count?'对照成品':'这步拼完'
  function jump(n:number) {
    setSteps(false)
    setHint(0)
    setReverse(false)
    setReplay(x=>x+1)
    change({id:model.id,step:n,mode:'learn'})
  }
  function challenge() {
    setLoop(false);setHint(0)
    change({...progress,mode:'guess'})
  }
  const showSteps=()=>setSteps(true)
  return <main class="workspace">
    <header class="lesson-head">
      <button class="circle" aria-label="返回" onClick={back}><ArrowLeft/></button>
      <h1>{model.name}</h1>
      {guess ? <span class="mode-label"><Eye/>看图挑战</span> :
        <button class="step-button" onClick={showSteps}>
          {ready?'准备':('第 '+step+' / '+count+' 步')}<ChevronDown size={18}/>
        </button>}
      <div class="spacer"/>
      {!guess && <button class="tool" onClick={()=>setLoop(!loop)} aria-pressed={loop}>
        <Repeat/>循环本步
      </button>}
      {guess && <button class="tool" onClick={showSteps}><ListOrdered/>选步骤</button>}
    </header>
    {!guess && <button class="timeline" onClick={showSteps} aria-label="查看全部步骤">
      {model.moves.map((_,i)=><span key={i} class={i<step?'done':''}/>)}
    </button>}
    {guess ? <>
      <Stage key="result" pose={poses[count]} view={model.view} label={model.name+'成品'}/>
      {hint>0 && <div class="hint">
        <button class="hint-pic" aria-label={'跟练第 '+hint+' 步'} onClick={()=>jump(hint)}><CanvasArt pose={poses[hint]} view={hintView}/></button>
        <div>
          <small>提示 {hint} / {count}</small>
          <Instruction pose={poses[hint-1]} move={model.moves[hint-1]} previous={model.moves[hint-2]} reverse={hintReverse}/>
        </div>
        <button class="circle" onClick={()=>setHint(hint-1)} aria-label="上一条提示"><ChevronLeft/></button>
        <button class="circle" onClick={()=>setHint(hint+1)} disabled={hint===count} aria-label="下一条提示"><ChevronRight/></button>
      </div>}
      <footer class="playbar">
        <button class="secondary" aria-pressed={hint>0} onClick={()=>setHint(hint?0:Math.max(1,step))}>
          <Lightbulb/>{hint?'收起提示':'看提示'}
        </button>
        <button class="secondary" onClick={()=>jump(hint||step)}><Play/>跟着拼</button>
        <button class="primary" onClick={finish}><Check/>我拼好啦</button>
      </footer>
    </>: ready ? <>
      <div class="setup-copy">
        <h2>先把魔尺摆直</h2>
        <p>三角面朝上，深蓝头放左边</p>
      </div>
      <div class="start-stage">
        <Stage key="start" pose={poses[0]} label="魔尺摆直"/>
        <div class="ends"><PieceName i={0}/><PieceName i={35}/></div>
      </div>
      <footer class="playbar setup">
        <button class="secondary" onClick={challenge}><Eye/>看图挑战</button>
        <button class="primary" onClick={()=>jump(1)}>摆好啦<ChevronRight/></button>
      </footer>
    </>:<>
      <div class="start-stage">
        <Stage key="learn" pose={poses[step-1]} move={move} previous={anchor} replay={replay} loop={loop}
          still={steps || compare || counting} onView={v=>setReverse(axis.dot(basis(v).normal)<0)}
          label={model.name+'第 '+step+' 步'}/>
        <button class="peek" onClick={()=>setCompare(true)}>
          <CanvasArt pose={poses[step]} view={endView}/>{comparison}
        </button>
      </div>
      <div class="locator-band">
        <Instruction pose={poses[step-1]} move={move} previous={model.moves[step-2]} reverse={reverse} count={()=>setCounting(true)}/>
        <Locator joint={move[0]} previous={anchor}/>
      </div>
      <footer class="playbar">
        <button class="secondary" onClick={()=>jump(step-1)}><ChevronLeft/>上一步</button>
        <button class="secondary" onClick={()=>{setReverse(false);setReplay(x=>x+1)}}><RotateCcw/>重播</button>
        <button class="primary" onClick={step===count?finish:()=>jump(step+1)}>
          {step===count?<><Check/>我拼好啦</>:<>下一步<ChevronRight/></>}
        </button>
      </footer>
    </>}
    {steps && <Steps model={model} poses={poses} step={step} select={jump} close={()=>setSteps(false)}/>}
    {counting && <CountSeams pose={poses[step-1]} joint={move[0]} previous={previous}
      close={()=>setCounting(false)} replay={()=>{setCounting(false);setReverse(false);setReplay(x=>x+1)}}/>}
    {compare && <Dialog label={comparison} onClose={()=>setCompare(false)} className="preview">
      <h2>{step===count?model.name+'成品':'第 '+step+' 步拼好后'}</h2>
      <Stage pose={poses[step]} view={endView} label={comparison}/>
      <button class="secondary" onClick={()=>setCompare(false)}>继续拼</button>
    </Dialog>}
  </main>
}
