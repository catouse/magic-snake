import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { playSound } from '../sound.ts'
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Eye, Gauge, Lightbulb, ListOrdered, Pause, Play, Repeat, Rotate3D, RotateCcw, RotateCw, ScanLine } from 'lucide-preact'
import type { Model } from '../data/catalog.ts'
import type { Progress } from '../storage.ts'
import { geometry, locate, SHORT_COUNT } from '../model/snake.ts'
import type { Move, Pose } from '../model/snake.ts'
import { lessonSteps } from '../model/lesson.ts'
import type { Step } from '../model/lesson.ts'
import { basis, bestView } from '../model/view.ts'
import { countView } from '../model/guide.ts'
import { Stage } from '../view/Stage.tsx'
import type { Phase } from '../view/Stage.tsx'
import { CanvasArt, Dialog, Locator, PieceName } from './Common.tsx'

interface LessonProps {
  model: Model
  progress: Progress
  change: (progress:Progress) => void
  finish: () => void
  back: () => void
}

const speeds=[.5,.75,1,1.5,2]
const playbackKey='magic-snake-36:playback'
const cues:Partial<Record<Phase,string>>={
  turning:'先转整把魔尺',
  waiting:'把手里的魔尺摆成这样',
  approaching:'看这道缝'
}

function readPlayback(){
  try {
    const saved=JSON.parse(localStorage.getItem(playbackKey)??'null')
    if (speeds.includes(saved?.speed) && typeof saved?.pauseAfterTurn==='boolean')
      return {speed:Number(saved.speed),pauseAfterTurn:Boolean(saved.pauseAfterTurn)}
  } catch { /* Storage can be unavailable in private browsing. */ }
  return {speed:1,pauseAfterTurn:true}
}

function Steps({ model, sequence, step, select, close }: {
  model: Model, sequence: Step[], step: number, select: (i: number)=>void, close:()=>void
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
      {sequence.map(({pose,view,move,pair},i)=><button key={i} aria-current={step===i?'step':undefined} onClick={()=>select(i)}>
        <CanvasArt pose={pose} pair={pair} view={view??bestView(pose)}/>
        {!i?'从头开始':pair?'两把合起来':!move?'换 24 段':
          (model.pair?(pose.length+1)+' 段 · ':'')+'第 '+i+' 步'}
      </button>)}
    </div>
  </Dialog>
}

export function guideText(pose:Pose,j:number,previous?:number) {
  const {start,distance,direction}=locate(j,previous,pose)
  if (!distance) return '还是这道缝'
  if (start===0 || start===pose.length+1) return '从'+(start?'绿':'深蓝')+'头数第 '+distance+' 道缝'
  return (start===previous?'从上次那道缝':'从圆点处')+'往'+(direction>0?'绿':'深蓝')+'头数 '+distance+' 道'
}

export function CountSeams({pose,joint,previous,close,replay,choose}:{
  pose:Pose, joint:number, previous?:number, close:()=>void, replay:()=>void, choose?:()=>void
}) {
  const {start,distance,direction}=locate(joint,previous,pose)
  const anchor=start>0 && start<=pose.length ? start : undefined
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
    <Locator joint={point} previous={anchor} count={pose.length+1}/>
    <div class="pair">
      <button class="secondary" onClick={()=>{if(done)setNumber(1);setPaused(!done && !paused)}}>
        {done?<><RotateCcw/>再数一次</>:paused?<><Play/>接着数</>:<><Pause/>暂停</>}
      </button>
      {choose && done ? <button class="primary" onClick={choose}><Check/>选这道缝</button> :
        <button class="primary" onClick={replay}><Play/>看怎么转</button>}
    </div>
  </Dialog>
}

function Instruction({ pose, move, previous, count, reverse, cue }: { pose:Pose, move: Move, previous?: Move, count?:()=>void, reverse?:boolean, cue?:string }) {
  const [j,d]=move
  const guide=guideText(pose,j,previous?.[0])
  const {start}=locate(j,previous?.[0],pose)
  return <div class="instruction">
    {count && j!==previous?.[0] ?
      <button class="guide" onClick={count} aria-label="数一数">{guide}<ScanLine size={20}/></button> :
      <div>{guide}</div>}
    {cue ? <div class="action-copy" role="status"><Rotate3D/>{cue}</div> : <div class="action-copy">
      <PieceName i={j-1}/>握住
      <span class="divider"/>
      <PieceName i={j}/>{(d>0)!==!!reverse?<RotateCcw/>:<RotateCw/>}{Math.abs(d)===2?'转半圈':'转一格'}
    </div>}
    {!count && start>0 && start<=pose.length && start!==previous?.[0] && <Locator joint={j} previous={start} count={pose.length+1}/>}
  </div>
}

export function Lesson({ model, progress, change, finish, back }: LessonProps) {
  const {step,mode}=progress
  const sequence=useMemo(()=>lessonSteps(model),[model])
  const count=sequence.length-1
  const {move,pose,pair:joining}=sequence[step]
  const before=sequence[step-1]
  const size=pose.length+1, short=size===SHORT_COUNT
  const guess=mode==='guess', ready=!move && !joining
  const pair=model.pair
  const title=guess || !pair ? model.name : joining ? '合起来' :
    <>{size} 段<span class="part-name"> · {pair.names[short?1:0]}</span></>
  const [loop,setLoop]=useState(false)
  const [replay,setReplay]=useState(0)
  const [steps,setSteps]=useState(false)
  const [compare,setCompare]=useState(false)
  const [counting,setCounting]=useState(false)
  const [reverse,setReverse]=useState(false)
  const [playback,setPlayback]=useState(readPlayback)
  const [settings,setSettings]=useState(false)
  const [paused,setPaused]=useState(false)
  const [phase,setPhase]=useState<Phase>('idle')
  const slider=useRef<HTMLInputElement>(null)
  const seek=useRef<(fraction:number)=>void>(null)
  const canPause=phase!=='idle' || loop
  const turning=phase==='turning' || phase==='waiting'
  const replayLabel=turning?'重看转向':'重播'
  const cue=cues[phase]
  const [hint,setHint]=useState(0)
  const clue=sequence[hint]
  const hintView=useMemo(()=>clue.view??bestView(clue.pose),[clue])
  const hintReverse=useMemo(()=>!!clue.move && geometry(sequence[hint-1].pose)[clue.move[0]].enter.dot(basis(hintView).normal)<0,[hintView,hint,sequence])
  const previous=before?.move?.[0]
  const start=move && locate(move[0],previous,before.pose).start
  const anchor=start && start<size ? start : undefined
  const axis=useMemo(()=>move && geometry(before.pose)[move[0]].enter,[step,sequence])
  const endView=useMemo(()=>sequence[step].view??bestView(pose), [sequence,step])
  const comparison=step===count?'对照成品':'这步拼完'
  const peek=<button class="peek" onClick={()=>setCompare(true)}>
    <CanvasArt pose={pose} pair={joining} view={endView}/>{comparison}
  </button>
  // Keep per-frame updates local to the range, without rendering the lesson.
  function showProgress(fraction:number) {
    const input=slider.current
    if (!input) return
    input.value=String(fraction*100)
    input.style.setProperty('--played',input.value+'%')
  }
  function configure(next:typeof playback) {
    setPlayback(next)
    try { localStorage.setItem(playbackKey,JSON.stringify(next)) } catch { /* Keep the current lesson usable. */ }
  }
  function replayStep() {
    setPaused(false)
    setReverse(false)
    setReplay(x=>x+1)
  }
  function jump(n:number) {
    if(n!==step)playSound(n>step?'turn':'undo')
    setSteps(false)
    setHint(0)
    replayStep()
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
      <h1>{title}</h1>
      {guess ? <span class="mode-label"><Eye/>看图挑战</span> :
        <button class="step-button" onClick={showSteps}>
          {step===0?'准备':('第 '+step+' / '+count+' 步')}<ChevronDown size={18}/>
        </button>}
      <div class="spacer"/>
      {!guess && <>
        <button class="tool speed" aria-label="播放速度" aria-description={playback.speed+' 倍'} aria-haspopup="dialog" onClick={()=>setSettings(true)}>
          <Gauge/>{playback.speed}×<ChevronDown/>
        </button>
        <button class="tool loop" onClick={()=>{setLoop(!loop);if (phase==='idle') setPaused(false)}} aria-label="循环本步" aria-pressed={loop}>
          <Repeat/><span>循环本步</span>
        </button>
      </>}
      {guess && <button class="tool" onClick={showSteps}><ListOrdered/>选步骤</button>}
    </header>
    {!guess && <button class="timeline" onClick={showSteps} aria-label="查看全部步骤">
      {sequence.slice(1).map((s,i)=><span key={i} class={i<step?'done':''} data-change={!s.move || undefined}/>)}
    </button>}
    {guess ? <>
      <Stage key="result" pose={sequence[count].pose} pair={pair} view={model.view} tiltFlat={!model.personal} label={model.name+'成品'}/>
      {hint>0 && <div class="hint">
        <button class="hint-pic" aria-label={'跟练第 '+hint+' 步'} onClick={()=>jump(hint)}><CanvasArt pose={clue.pose} pair={clue.pair} view={hintView}/></button>
        <div>
          <small>提示 {hint} / {count}{pair && clue.move?' · '+(clue.pose.length+1)+' 段':''}</small>
          {clue.move ? <Instruction pose={sequence[hint-1].pose} move={clue.move} previous={sequence[hint-1].move} reverse={hintReverse}/> :
            <div>{clue.pair?.instruction ?? '放好长尺，把 24 段短尺摆直。'}</div>}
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
    </>:<>
      {ready && <div class="setup-copy">
        <h2>{short?'放好长尺，换 24 段短尺':pair?'先把 36 段长尺摆直':'先把魔尺摆直'}</h2>
        <p>三角面朝上，深蓝头放左边</p>
      </div>}
      <div class={cue?'start-stage orienting '+phase:'start-stage'}>
        <Stage key={joining?'join':size} step={step} pose={move?before.pose:pose} pair={joining} joining={!!joining}
          view={joining && (joining.joinView??model.view)} move={move} previous={anchor} replay={replay} loop={loop}
          seekRef={seek} onProgress={showProgress}
          {...playback} paused={paused || steps || compare || counting || settings}
          onPhase={next=>{setPhase(next);if (next==='waiting') setPaused(true)}}
          onView={v=>axis && setReverse(axis.dot(basis(v).normal)<0)}
          label={ready?'魔尺摆直':model.name+'第 '+step+' 步'}/>
        {ready && <div class="ends"><PieceName i={0}/><PieceName i={size-1}/></div>}
        {phase==='waiting' && <span class="spin-tip">单指旋转，双指缩放或平移</span>}
        {ready && short && <button class="peek" onClick={()=>setCompare(true)}>
          <CanvasArt pose={before.pose} view={before.view!}/>对照长尺
        </button>}
        {move && peek}
      </div>
      {!ready && <div class="locator-band">
        <div class="scrub">
          <span>拖动回看</span>
          <input ref={slider} type="range" aria-label="本步播放进度" min="0" max="100" step="0.1"
            disabled={phase==='turning' || phase==='approaching'}
            onPointerDown={()=>setPaused(true)}
            onInput={e=>{setPaused(true);seek.current?.(e.currentTarget.valueAsNumber/100)}}/>
        </div>
        {move && <>
          <Instruction pose={before.pose} move={move} previous={before.move} reverse={reverse} cue={cue} count={()=>setCounting(true)}/>
          <Locator joint={move[0]} previous={anchor} count={size}/>
        </>}
      </div>}
      {joining && <div class="join-copy"><p>{joining.instruction}</p>{peek}</div>}
      {ready ? <footer class="playbar setup">
        {short ? <button class="secondary" onClick={()=>jump(step-1)}><ChevronLeft/>上一步</button> :
          <button class="secondary" onClick={challenge}><Eye/>看图挑战</button>}
        <button class="primary" onClick={()=>jump(step+1)}>摆好啦<ChevronRight/></button>
      </footer> : <footer class="playbar playback">
        <button class="secondary" onClick={()=>jump(step-1)}><ChevronLeft/>上一步</button>
        <button class="secondary replay" onClick={replayStep} aria-label={replayLabel}><RotateCcw/><span>{replayLabel}</span></button>
        {canPause && <button class={paused?'primary':'secondary'} onClick={()=>setPaused(!paused)}>
          {paused?<><Play/>{phase==='waiting'?'看怎么折':'继续'}</>:<><Pause/>暂停</>}
        </button>}
        <button class={paused && canPause?'secondary':'primary'} onClick={step===count?finish:()=>jump(step+1)}>
          {step===count?<><Check/>我拼好啦</>:<>{pair && step===model.moves.length?'换短尺':step===count-1 && pair?'合起来':'下一步'}<ChevronRight/></>}
        </button>
      </footer>}
    </>}
    {settings && <Dialog label="播放速度" onClose={()=>setSettings(false)} className="playback-settings">
      <h2>播放速度</h2>
      <div class="speeds">
        {speeds.map(speed=><button key={speed} class="tool" aria-pressed={playback.speed===speed}
          onClick={()=>{configure({...playback,speed});setSettings(false)}}>{speed}×</button>)}
      </div>
      <label class="switch-row">转到位后暂停
        <input type="checkbox" role="switch" checked={playback.pauseAfterTurn}
          onChange={e=>configure({...playback,pauseAfterTurn:e.currentTarget.checked})}/>
      </label>
    </Dialog>}
    {steps && <Steps model={model} sequence={sequence} step={step} select={jump} close={()=>setSteps(false)}/>}
    {counting && move && <CountSeams pose={before.pose} joint={move[0]} previous={previous}
      close={()=>setCounting(false)} replay={()=>{setCounting(false);if (turning) setPaused(false);else replayStep()}}/>}
    {compare && <Dialog label={ready?'对照长尺':comparison} onClose={()=>setCompare(false)} className="preview">
      <h2>{ready?pair?.names[0]:step===count?model.name+'成品':'第 '+step+' 步拼好后'}</h2>
      <Stage pose={ready?before.pose:pose} pair={joining} view={ready?before.view:endView}
        tiltFlat={step===count && !model.personal} label={ready?'对照长尺':comparison}/>
      <button class="secondary" onClick={()=>setCompare(false)}>继续拼</button>
    </Dialog>}
  </main>
}
