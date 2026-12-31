import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, CirclePlay, Eye, Lightbulb, RotateCcw, ScanLine, Undo2, UnfoldHorizontal, X } from 'lucide-preact'
import { stepCount } from '../data/catalog.ts'
import type { Model } from '../data/catalog.ts'
import { observation } from '../data/clues.ts'
import { geometry, color, colorName, locate, frames, COUNT, SHORT_COUNT } from '../model/snake.ts'
import type { Move, Piece } from '../model/snake.ts'
import { countRange, countView, turnView } from '../model/guide.ts'
import { PLAY_VIEW, bestView, displayView } from '../model/view.ts'
import { combine, shortView } from '../model/pair.ts'
import { targetShape } from '../model/match.ts'
import { endPose, practiceStep, turnProblem, undoMove } from '../model/play.ts'
import type { ScreenProgress } from '../model/play.ts'
import { Stage } from '../view/Stage.tsx'
import { playSound } from '../sound.ts'
import { blockedText, CanvasArt, Dialog } from './Common.tsx'
import { CountSeams, guideText } from './Lesson.tsx'

interface PlayProps {
  model:Model
  progress:ScreenProgress
  back:()=>void
  change:(p:ScreenProgress)=>void
  finish:(pieces:Piece[])=>void
}

// Enlarged, unfolded copy of the joints for dense shapes and covered seams.
// The starting dot matches the one on the 3D model. Never mark the answer.
function Seams({count,anchor,selected,pick,direction}:{
  count:number,anchor?:number,selected:number,pick:(j:number)=>void,direction:number
}){
  const rail=useRef<HTMLDivElement>(null)
  const [edges,setEdges]=useState({left:false,right:true})
  function sync(){
    const el=rail.current
    if(!el)return
    setEdges({left:el.scrollLeft>2,right:el.scrollLeft<el.scrollWidth-el.clientWidth-2})
  }
  useLayoutEffect(()=>{
    const el=rail.current!
    const point=(anchor??0)*44+32
    el.scrollLeft=point-(direction>0?58:el.clientWidth-58)
    sync()
    const observer=new ResizeObserver(sync)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[anchor,direction,count])
  function shift(d:number){
    const el=rail.current!
    el.scrollBy({left:d*(el.clientWidth-64),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  }
  return <div class="seams">
    <button class="circle" aria-label="往深蓝头看" disabled={!edges.left} onClick={()=>shift(-1)}><ChevronLeft/></button>
    <div class="rail" ref={rail} onScroll={sync}>
      <div style={{width:count*44+64}}>
        <svg aria-hidden="true" width={count*44+64} height="56">
          {Array.from({length:count},(_,i)=>{
            const x=10+i*44
            return <path key={i} d={'M'+x+' '+(i%2?6:50)+'h88l-44 '+(i%2?44:-44)+'z'} fill={color(i)} stroke="white" strokeWidth="2.5" strokeLinejoin="round"/>
          })}
        </svg>
        {Array.from({length:count-1},(_,i)=>
          <button key={i} style={{left:10+44*(i+1)}} aria-label={'第 '+(i+1)+' 道缝'} aria-pressed={selected===i+1}
            onClick={()=>pick(i+1)}><i/></button>)}
        {anchor!==undefined && <span class="start-dot" style={{left:32+anchor*44}}/>}
      </div>
    </div>
    <button class="circle" aria-label="往绿头看" disabled={!edges.right} onClick={()=>shift(1)}><ChevronRight/></button>
  </div>
}

function Demonstration({sequence,start,size,close}:{
  sequence:Move[],start:number,size:number,close:()=>void
}){
  const [index,setIndex]=useState(start)
  const [replay,setReplay]=useState(0)
  const poses=useMemo(()=>frames(sequence,size),[sequence,size])
  const [j,d]=sequence[index],pose=poses[index]
  return <Dialog label="看示范" className="preview demo" onClose={close}>
    <h2>第 {index+1} / {sequence.length} 步</h2>
    <Stage step={index} pose={pose} move={sequence[index]} replay={replay} label={'示范第 '+(index+1)+' 步'}/>
    <p>{guideText(pose,j,sequence[index-1]?.[0])}，{Math.abs(d)===2?'转半圈':'转一格'}</p>
    <div class="demo-steps">
      <button class="tool" disabled={index===0} onClick={()=>setIndex(index-1)}><ChevronLeft/>上一步</button>
      <button class="tool" onClick={()=>setReplay(n=>n+1)}><RotateCcw/>重播</button>
      <button class="tool" disabled={index===sequence.length-1} onClick={()=>setIndex(index+1)}>下一步<ChevronRight/></button>
    </div>
    <button class="primary" onClick={close}>继续拼</button>
  </Dialog>
}

type Popup = 'count'|'demo'|'target'|'restart'
type Motion = {from:ScreenProgress,move:Move}

export function ScreenPlay({model,progress,change,back,finish}:PlayProps){
  const [motion,setMotion]=useState<Motion>()
  const [picked,setPicked]=useState(0)
  const [error,setError]=useState('')
  const [blocked,setBlocked]=useState<[number,number]>()
  const [popup,setPopup]=useState<Popup>()
  const [hint,setHint]=useState(false)
  const [unfold,setUnfold]=useState(false)
  const repeat=useRef(false)
  const [joining,setJoining]=useState(false)
  const [reset,setReset]=useState(0)
  // Persist the legal landing pose immediately. The animation uses the
  // previous pose, so closing during a turn never leaves a floating joint.
  const p=motion?.from??progress
  const pair=model.pair, guided=p.mode==='practice', short=!!p.short
  const size=short?SHORT_COUNT:COUNT
  const history=p.short??p.turns
  const recipe=short?pair!.moves:model.moves
  const poses=useMemo(()=>frames(recipe,size),[recipe,size])
  const goal=poses.at(-1)!
  const match=useMemo(()=>targetShape(goal),[goal])
  const pose=useMemo(()=>endPose(history,size),[history,size])
  const step=guided?practiceStep(recipe,history):undefined
  const result=useMemo(()=>step?undefined:match(pose),[pose,match,!!step])
  const matched=!motion && result
  const swapped=!!pair && !!matched && !short
  const join=!!pair && !!matched && short
  const finished=useMemo(()=>{
    if(!pair || !short || !result)return result
    const long=targetShape(endPose(model.moves))(endPose(p.turns))
    return long && combine(long,result,pair)
  },[short,result,p.turns,model])
  useLayoutEffect(()=>{
    if(!pair && matched)finish(matched)
  },[matched,pair])
  const stageGoal=pair?.joinView??model.view
  const view=useMemo(()=>pair && short ? shortView(pair,stageGoal):stageGoal,[short,pair,stageGoal])
  const currentStep=step?.index??recipe.length
  const n=join?stepCount(model):swapped?model.moves.length+1:
    (short?model.moves.length+1:0)+Math.min(currentStep+1,recipe.length)
  const selected=motion?.move[0]??(step && (step.halfway || step.previous===step.move[0])?step.move[0]:picked)
  const ready=!!selected && (!guided || step?.move[0]===selected)
  const undoing=!!motion && (progress.short??progress.turns).length<history.length
  const focus=guided && (ready || undoing)
  const cameraStep=undoing && !step?.halfway ? currentStep-1 : currentStep
  const ref=step && locate(step.move[0],step.previous,poses[step.index])
  const firstSeam=!selected && ref && ref.start===step?.previous && ref.distance>1 ? ref.start+ref.direction : undefined
  const range=useMemo(()=>ref && !ready?countRange(ref,size):undefined,[currentStep,size,ready,guided])
  const camera=useMemo(()=>{
    if(!guided)return PLAY_VIEW
    if(focus)return turnView(geometry(poses[cameraStep]),recipe[cameraStep])
    if(!step)return bestView(goal)
    const before=poses[step.index]
    const parts=geometry(before)
    return displayView(parts,countView(before,step.move[0],step.previous))
  },[guided,poses,cameraStep,focus])
  const name=pair?pair.names[short?1:0]:model.name
  const busy=!!motion || joining
  const canRepeat=!!motion && !!step && !step.direction && history.length<(progress.short??progress.turns).length

  function clear(){
    setError('');setBlocked(undefined)
  }
  function pick(j:number){
    if(busy || step?.halfway)return
    if(j)playSound(step && step.move[0]!==j?'stop':'pick')
    clear();setHint(false)
    setPicked(j)
    if(!step || step.move[0]===j)setUnfold(false)
    if(step && step.move[0]!==j){
      const diff=step.move[0]-j
      setError('再往'+(diff>0?'绿':'深蓝')+'头数 '+Math.abs(diff)+' 道缝')
    }
  }
  function save(turns:Move[],move:Move){
    clear();setHint(false)
    setUnfold(false)
    setMotion({from:progress,move})
    change(short?{...progress,short:turns}:{...progress,turns})
  }
  function turn(d:1|-1){
    if(canRepeat && motion?.move[1]===d)repeat.current=true
    if(busy || !ready)return
    const move:Move=[selected,d]
    const problem=turnProblem(pose,move,step)
    if(problem){
      playSound('stop')
      if(Array.isArray(problem)){
        setBlocked(problem)
        setError(blockedText(pose,move,history.length>0))
      }else setError(step?.halfway?'沿刚才的方向再转一格':'试试另一个箭头')
      return
    }
    save([...history,move],move)
  }
  function undo(){
    const last=history.at(-1)
    if(last && !busy)save(history.slice(0,-1),undoMove(last))
  }
  function land(){
    if(!motion)return
    if(repeat.current && canRepeat){
      // Both quarter-turns were checked before starting the first one.
      playSound('turn')
      repeat.current=false
      save([...(progress.short??progress.turns),motion.move],motion.move)
      return
    }
    setPicked(guided?0:motion.move[0])
    setMotion(undefined)
    playSound(undoing?'undo':'turn')
  }
  function restart(){
    clear();setPicked(0);setHint(false);setUnfold(false);setPopup(undefined);setReset(v=>v+1)
    change(short?{...p,short:[]}:{...p,turns:[]})
  }
  function close(){
    if(popup==='demo')setHint(false)
    setPopup(undefined)
  }
  const clue=step?guideText(poses[step.index],step.move[0],step.previous):''
  const instruction=ready?'握住'+colorName(selected-1)+'色，转动'+colorName(selected)+'色这边':
    step?clue:'选一道接缝，试着扭一扭'
  const tip=step?.halfway?'再往同一边转一格':step && Math.abs(step.move[1])===2?'转两格，就是半圈':'点箭头转一格'
  if(!pair && matched)return null
  return <main class="workspace screen-play">
    <header class="lesson-head">
      <button class="circle" aria-label="返回" onClick={back}><ArrowLeft/></button>
      <h1>{model.name}</h1>
      {guided ? <span class="step-text">第 {n} / {stepCount(model)} 步</span> : <span class="mode-label">屏幕闯关</span>}
      {pair && !join && <span class="part-name">{size} 段 · {name}</span>}
      <div class="spacer"/>
      {!!history.length && !joining &&
        <button class="tool restart" disabled={busy} onClick={()=>setPopup('restart')}><RotateCcw/>重来</button>}
    </header>
    {guided && <div class="timeline" aria-label={'第 '+n+' 步'}>
      {Array.from({length:stepCount(model)},(_,i)=><span key={i} class={i<n?'done':''}/>)}
    </div>}
    {pair && matched ? <h2>{swapped?'长尺拼好啦！':joining?'两把魔尺正在合拢':'把两部分合起来'}</h2> :
      <div class={guided?'prompt':'prompt challenge'}>
        <h2 aria-live="polite" class={error?'try-again':''}>{error||(hint ? observation(model,short):instruction)}</h2>
        {hint && <button class="circle" aria-label="收起提示" onClick={()=>setHint(false)}><X/></button>}
        {!guided && <button class="target" aria-label="观察目标" onClick={()=>setPopup('target')} disabled={busy}>
          <CanvasArt pose={goal} view={view}/><span><Eye/>看目标</span>
        </button>}
      </div>}
    <div key="board" class={pair && matched?'pair-stage':'board'}>
      {pair && matched ?
        <Stage key={reset} pose={pose} pieces={finished} view={stageGoal}
          pair={join?pair:undefined} joining={joining} label={model.name+(join?'合起来':'长尺')}
          onFinish={()=>{if(joining && finished)finish(finished)}}/> :
        <Stage key={reset} step={step?.index} pose={pose} view={camera} selected={selected} editor focus={focus}
          range={range} previous={ready?undefined:ref?.start} firstSeam={firstSeam} move={motion?.move} onPick={pick} onFinish={land}
          onTurn={ready?turn:undefined} canRepeat={canRepeat} blocked={blocked} label={model.name+'，点接缝选择转动的位置'}/>}
    </div>
    {pair && matched ?
      <footer class="join-actions">
        {!joining && <>
          <button class="secondary" onClick={undo}><Undo2/>撤销</button>
          <button class="primary" onClick={()=>{
            if(join)setJoining(true)
            else {playSound('pick');setPicked(0);setHint(false);clear();change({...p,short:[]})}
          }}>{join?'合起来':'换 24 段短尺'}<ChevronRight/></button>
        </>}
      </footer> : <>
      {!ready && unfold && <Seams count={size} anchor={ref?.start} direction={ref?.direction??1} selected={selected} pick={pick}/>}
      <footer class="screen-bar">
        <button class="secondary" disabled={!history.length || busy} onClick={undo}><Undo2/>撤销</button>
        {!ready?<button class="change-seam" disabled={busy} aria-expanded={unfold} onClick={()=>setUnfold(!unfold)}>
          <UnfoldHorizontal/>{unfold?'收起来':'展开选缝'}</button>:!guided ?
          <button class="change-seam" disabled={busy} onClick={()=>{pick(0);setUnfold(true)}}>换接缝</button> :
          <strong>{tip}</strong>}
        {step && !ready && ref?.distance ? <button class="secondary" onClick={()=>setPopup('count')}><ScanLine/>帮我数</button> :
          !guided && !hint ? <button class="secondary" disabled={busy} onClick={()=>{clear();setHint(true)}}><Lightbulb/>看提示</button> :
          <button class="secondary" disabled={busy} onClick={()=>setPopup('demo')}><CirclePlay/>看示范</button>}
      </footer>
    </>}
    {popup==='count' && step &&
      <CountSeams pose={pose} joint={step.move[0]} previous={step.previous} close={close}
        choose={()=>{pick(step.move[0]);close()}} replay={()=>setPopup('demo')}/>}
    {popup==='demo' && <Demonstration sequence={recipe} start={step?.index??0} size={size} close={close}/>}
    {popup==='target' && <Dialog className="preview" label="观察目标" onClose={close}>
      <h2>{name}</h2>
      <Stage pose={goal} view={view} tiltFlat label={name+'目标'}/>
      <button class="primary" onClick={close}>继续拼</button>
    </Dialog>}
    {popup==='restart' && <Dialog label="重新开始" onClose={close}>
      <h2>{short?'短尺从头再拼？':'从头再拼？'}</h2>
      <p>{short?'拼好的长尺会保留。':'这次扭过的接缝会回到起点。'}</p>
      <div class="pair">
        <button class="secondary" onClick={restart}>重新开始</button>
        <button class="primary" onClick={close}><Check/>继续拼</button>
      </div>
    </Dialog>}
  </main>
}
