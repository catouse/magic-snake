import test from 'node:test'
import assert from 'node:assert/strict'
import { playable } from '../src/data/catalog.ts'
import { countRange, countView, turnView } from '../src/model/guide.ts'
import { lessonSteps } from '../src/model/lesson.ts'
import { geometry, hinge, locate, rotated, vertices } from '../src/model/snake.ts'
import { cameraDistance, displayView, framing, orientation, START_VIEW } from '../src/model/view.ts'
import { countShot, projection } from '../src/view/draw.ts'
import { foldAmount, overviewScale, queueFold, refocus, reorient } from '../src/view/reorient.ts'
import type { Fold } from '../src/view/reorient.ts'

const landscape={width:1093,height:433}, portrait={width:704,height:832}

test('backtrack from the visible angle and cancel only the unplayed part when changing direction',()=>{
  const [setup,first,second]=lessonSteps(playable.find(m=>m.card===1)!)
  const straight=geometry(setup.pose), bent=geometry(first.pose)
  const folds:Fold[]=[]
  let left=queueFold(folds,0,bent,second.move!,.5,0)
  const unwind=left
  left=queueFold(folds,left,straight,first.move!,1,0)
  assert.equal(folds.length,2)
  assert.equal(foldAmount(folds[1],left-folds[0].ms),.5)
  assert.equal(foldAmount(folds[1],0),0)
  assert.equal(foldAmount(folds[0],folds[0].ms),1)
  // Next while the current hinge is still unwinding cancels the
  // earlier hinge entirely, retaining just the unfinished motion.
  left=queueFold(folds,left-unwind/2,straight,first.move!,0,1)
  assert.equal(folds.length,1)
  assert.equal(left,unwind/2)
  assert.equal(foldAmount(folds[0],left),.25)
  // Changing direction partway through that same hinge starts exactly
  // where it was painted, even after several reversals.
  for(const goal of [1,0,1,0] as const){
    left*=.7
    const at=foldAmount(folds[0],left)
    left=queueFold(folds,left,bent,second.move!,1-goal,goal)
    assert.equal(folds.length,1)
    assert.equal(foldAmount(folds[0],left),at)
    assert.equal(foldAmount(folds[0],0),goal)
  }
})

test('track the same seam through a change of crop, scale and angle in screen practice',()=>{
  const steps=lessonSteps(playable.find(m=>m.card===1)!)
  for(const size of [landscape,portrait]) for(const i of [1,2]) {
    const {pose,move}=steps[i], j=move![0], next=steps[i+1].move![0]
    const before=geometry(steps[i-1].pose), parts=geometry(pose), points=parts.flatMap(vertices)
    const pivot=hinge(parts,j).pivot, distance=cameraDistance(points)
    const from={...size,view:turnView(before,move!),origin:pivot,distance:cameraDistance(before.flatMap(vertices)),scale:110}
    const view=displayView(parts,countView(pose,next,j))
    const region=parts.slice(...countRange(locate(next,j,pose),parts.length)).flatMap(vertices)
    const to=countShot({...size,view,origin:framing(points,view,distance).center,distance,scale:1},region)
    const path=refocus(from,to,pivot,points)
    assert.deepEqual(path.frame(0,to),from)
    assert.deepEqual(path.frame(path.duration,to),to)
    let previous=orientation(from.view), whole=false
    const a=projection(from).project(pivot), b=projection(to).project(pivot)
    const frames=Math.ceil(path.duration*60/1000)
    for(let k=1;k<=frames;k++){
      const t=k/frames, shot=path.frame(t*path.duration,to), camera=projection(shot)
      const q=orientation(shot.view)
      assert.ok(previous.angleTo(q)<.1,'no discontinuous rotation at 60 Hz')
      previous=q
      if(i===1){
        const p=camera.project(pivot), expected=a.clone().lerp(b,t*t*(3-2*t))
        assert.ok(Math.hypot(p.x-expected.x,p.y-expected.y)<.01,'the last seam leads to the counting dots')
      }else{
        const visible=points.filter(v=>{
          const p=camera.project(v)
          return p.x>=0 && p.y>=0 && p.x<=size.width && p.y<=size.height
        })
        assert.ok(visible.length,'never lose the ruler between ends')
        if(visible.length===points.length)whole=true
      }
    }
    if(i===2)assert.ok(whole,'show both ends before crossing to the other side')
  }
})

test('slide between seams even at the same angle, starting from a manually panned shot',()=>{
  const parts=geometry(lessonSteps(playable.find(m=>m.card===1)!)[3].pose), points=parts.flatMap(vertices)
  const pivot=hinge(parts,25).pivot
  const from={...landscape,view:START_VIEW,origin:pivot,distance:cameraDistance(points),scale:50,pan:{x:95,y:-47}}
  const to={...landscape,view:from.view,origin:pivot,distance:from.distance,scale:110}
  const path=refocus(from,to,pivot,points)
  const mid=path.frame(path.duration/2,to)
  assert.deepEqual(path.frame(0,to),from)
  assert.equal(mid.scale,80)
  assert.ok(orientation(mid.view).angleTo(orientation(to.view))<1e-6)
  assert.deepEqual(mid.pan,{x:47.5,y:-23.5})
  assert.deepEqual(path.frame(path.duration,to),to)
  const taller={...to,height:to.height+72}
  const first=path.frame(0,taller)
  assert.equal(first.height,taller.height,'the folded-up seam picker frees space immediately')
  assert.deepEqual(projection(first).project(pivot),projection(from).project(pivot))
})

test('pull back from the last seam, rotate the rigid ruler, then approach the new seam',()=>{
  const steps=lessonSteps(playable.find(m=>m.card===1)!)
  const view=turnView(geometry(steps[0].pose),steps[1].move!)
  const parts=geometry(steps[1].pose), points=parts.flatMap(vertices)
  const from={...landscape,view,distance:42,origin:hinge(parts,steps[1].move![0]).pivot,scale:94}
  const dest={...landscape,view:turnView(parts,steps[2].move!),distance:cameraDistance(points),origin:hinge(parts,steps[2].move![0]).pivot,scale:83}
  const path=reorient(from,dest.view,points,true)!
  assert.ok(path.pullBack>0 && path.aligned<path.duration)
  assert.deepEqual(path.frame(0,dest),from)
  assert.equal(path.frame(path.pullBack,dest).view,view)
  const mid=path.frame((path.pullBack+path.aligned)/2,dest)
  assert.ok(Math.abs(orientation(view).angleTo(orientation(mid.view))-Math.PI/2)<1e-6)
  // Equal magnification does not imply that the last seam was centred
  // on the ruler. Recentring also needs a smooth transition.
  const offset={...from,scale:path.frame(path.pullBack,dest).scale}
  const pan=reorient(offset,dest.view,points,true)!
  assert.deepEqual(pan.frame(0,dest),offset)
  const shifted={...from,pan:{x:92,y:-64}}
  const next=reorient(shifted,dest.view,points,true)!
  assert.deepEqual(next.frame(0,dest),shifted)
  assert.deepEqual(next.frame(next.pullBack/2,dest).pan,{x:46,y:-32})
  assert.equal(next.frame(next.pullBack,dest).pan,undefined)
  const aligned=path.frame(path.aligned,dest)
  assert.equal(aligned.view,dest.view)
  assert.ok(framing(points,aligned.view,aligned.distance).width*aligned.scale>1000,'the child needs a full-size ruler after the vertical sweep')
  assert.deepEqual(path.frame(path.aligned+100,dest),aligned)
  assert.equal(path.frame(path.aligned,dest,1.5).scale,aligned.scale*1.5)
  assert.equal(path.frame(path.aligned,{...dest,view}).view,view,'inspect the ruler while waiting')
  const distance=(time:number)=>projection(path.frame(time,dest)).project(dest.origin)
    .distanceTo(projection(dest).project(dest.origin))
  assert.ok(distance(path.aligned)>distance(path.duration-140))
  assert.deepEqual(path.frame(path.duration,dest),dest)
  assert.equal(reorient(dest,dest.view,points,true),undefined)
  assert.equal(reorient(from,dest.view,points,false)!.pullBack,0)
})

test('all guided rotations keep the whole starting pose in frame in both orientations',()=>{
  for (const model of playable) {
    const steps=lessonSteps(model)
    let view=START_VIEW
    for (const [i,{move}] of steps.entries()) {
      if (!move) {view=START_VIEW;continue}
      const parts=geometry(steps[i-1].pose), points=parts.flatMap(vertices)
      const target=turnView(parts,move)
      const from={...landscape,view,distance:cameraDistance(points),origin:parts[0].center,scale:90}
      const path=reorient(from,target,points,true)
      const label=model.name+' '+i
      assert.equal(!!path,orientation(view).angleTo(orientation(target))>.01,label)
      view=target
      if (!path) continue
      for (const size of [landscape,portrait]) {
        const dest={...from,...size,view:target}
        let prev=orientation(from.view)
        for (let k=0;k<=24;k++) {
          const shot=path.frame(path.pullBack+(path.aligned-path.pullBack)*k/24,dest)
          const q=orientation(shot.view)
          assert.ok(prev.angleTo(q)<.23,label+' discontinuous rotation')
          prev=q
          const {project}=projection(shot)
          let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
          for (const p of points) {
            const {x,y,z}=project(p)
            assert.ok(shot.distance-z>1 && shot.distance-z<250,label)
            left=Math.min(left,x);right=Math.max(right,x)
            top=Math.min(top,y);bottom=Math.max(bottom,y)
          }
          assert.ok(left>=27 && right<=size.width-27 && top>=59 && bottom<=size.height-59,label)
          if (model.card===11 && i===6) assert.ok(Math.hypot(right-left,bottom-top)>220,'dinosaur tail seen end-on')
        }
        assert.ok(prev.angleTo(orientation(target))<1e-6,label)
      }
    }
  }
})

test('the alignment stop fits the entire upcoming fold without moving the camera',()=>{
  for (const model of playable) {
    const steps=lessonSteps(model)
    let view=START_VIEW
    for (const [i,{move}] of steps.entries()) {
      if (!move) {view=START_VIEW;continue}
      const parts=geometry(steps[i-1].pose), points=parts.flatMap(vertices)
      const target=turnView(parts,move), distance=cameraDistance(points)
      const from={...landscape,view,distance,origin:parts[0].center,scale:90}
      const path=reorient(from,target,points,true,distance)
      view=target
      if (!path) continue
      const label=model.name+' '+i
      // Check intermediate positions between the samples used for framing.
      const sweep=Array.from({length:33},(_,k)=>rotated(parts,move,k/32).flatMap(vertices))
      const stride=Math.abs(move[1])===2 ? 4 : 8
      const b=framing(sweep.filter((_,k)=>k%stride===0).flat(),view,distance)
      for (const size of [landscape,portrait]) {
        const {width,height}=size
        const dest={...size,view,distance,origin:b.center,scale:overviewScale(width,height,b.width,b.height)}
        const last=path.frame(path.aligned-1,dest,1,true)
        const stopped=path.frame(path.aligned,dest,1,true)
        assert.deepEqual(stopped,dest,label)
        const pivot=hinge(parts,move[0]).pivot
        const {project}=projection(stopped)
        assert.ok(projection(last).project(pivot).distanceTo(project(pivot))<.2,label+' jumps when stopping')
        for(const frame of sweep) for(const point of frame) {
          const {x,y}=project(point)
          assert.ok(x>=10 && x<=width-10 && y>=10 && y<=height-10,label)
        }
      }
    }
  }
})
