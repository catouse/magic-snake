import test from 'node:test'
import assert from 'node:assert/strict'
import { playable } from '../src/data/catalog.ts'
import { turnView } from '../src/model/guide.ts'
import { lessonSteps } from '../src/model/lesson.ts'
import { geometry, hinge, rotated, vertices } from '../src/model/snake.ts'
import { cameraDistance, framing, orientation, START_VIEW } from '../src/model/view.ts'
import { projection } from '../src/view/draw.ts'
import { overviewScale, reorient } from '../src/view/reorient.ts'

const landscape={width:1093,height:433}, portrait={width:704,height:832}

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
