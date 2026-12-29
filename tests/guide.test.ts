import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { playable } from '../src/data/catalog.ts'
import { countRange, countView, gripPoint, obscured, turnView } from '../src/model/guide.ts'
import { COUNT, SHORT_COUNT, frames, geometry, hinge, locate, rotated, straight, vertices } from '../src/model/snake.ts'
import { basis, cameraDistance, displayView, framing } from '../src/model/view.ts'
import { countHint, countShot, projection, seamMarker } from '../src/view/draw.ts'

const rulers=playable.flatMap(m=>[
  {name:m.name,moves:m.moves,count:COUNT},
  ...(m.pair?[{name:m.name+' 短尺',moves:m.pair.moves,count:SHORT_COUNT}]:[])
])

test('sight lines distinguish the solid and empty halves of a prism', () => {
  const shape = geometry(straight())
  const eye = new V(0,0,1)
  assert.ok(obscured(shape, 6, new V(-.25,.25,-2), eye))
  assert.ok(!obscured(shape, 6, new V(.25,-.25,-2), eye))
  assert.ok(!obscured(shape, 6, new V(-.25,.25,1), eye))
  assert.ok(!obscured(shape, 1, new V(-.25,.25,-2), eye))
})

test('a single view shows every seam on the way to each built-in turn', () => {
  for (const model of rulers) {
    const poses = frames(model.moves,model.count)
    model.moves.forEach(([j],i)=>{
      const pose = poses[i], parts = geometry(pose), previous = model.moves[i-1]?.[0]
      const view=countView(pose,j,previous)
      const points=parts.flatMap(vertices), lens=cameraDistance(points)
      const {center}=framing(points,view,lens)
      const {eye,project}=projection({view,origin:center,distance:lens,scale:1,width:744,height:580})
      const { start, direction, distance } = locate(j,previous,pose)
      assert.equal(start + direction*distance, j)
      const visible: V[] = []
      for (let h=0;h<=distance;h++) {
        const k = start + h*direction
        if (!k || k===model.count) continue
        const label = `${model.name}, step ${i+1}, seam ${k}`
        const { pivot } = hinge(parts,k)
        assert.ok(!obscured(parts,k,pivot,eye!.clone().sub(pivot).normalize()),label)
        const mark=project(pivot).setZ(0)
        for (const p of visible) assert.ok(p.distanceTo(mark)>=.24,label)
        visible.push(mark)
      }
    })
  }
})

test('screen close-ups retain every visible counting path in portrait and landscape',()=>{
  let checked=0,hints=0,short=0,half=0
  for(const ruler of rulers){
    const poses=frames(ruler.moves,ruler.count)
    ruler.moves.forEach(([j],i)=>{
      const pose=poses[i], previous=ruler.moves[i-1]?.[0]
      const pieces=geometry(pose),points=pieces.flatMap(vertices)
      const view=displayView(pieces,countView(pose,j,previous))
      const distance=cameraDistance(points)
      const origin=framing(points,view,distance).center
      const ref=locate(j,previous,pose)
      const first=ref.start===previous && ref.distance>1 ? ref.start+ref.direction : undefined
      if(first){
        hints++
        if(ruler.count===SHORT_COUNT)short++
        if(Math.abs(ruler.moves[i][1])===2)half++
      }
      const region=pieces.slice(...countRange(ref,ruler.count)).flatMap(vertices)
      for(const [width,height] of [[1076,455],[706,755],[296,300]]){
        const shot=countShot({view,origin,distance,width,height,scale:1},region)
        const camera=projection(shot),{project,eye}=camera
        for(let k=0;k<=ref.distance;k++){
          const seam=ref.start+k*ref.direction
          if(!seam || seam===ruler.count)continue
          const label=ruler.name+' '+(i+1)+' / '+seam+' at '+width
          const {pivot}=hinge(pieces,seam)
          const {x,y}=project(pivot)
          assert.ok(x>=20 && x<=width-20 && y>=20 && y<=height-20,label)
          assert.ok(!obscured(pieces,seam,pivot,eye!.clone().sub(pivot).normalize()),label)
        }
        if(!first)continue
        const covered=new Set<number>()
        const hits=pieces.slice(1).map((_,k)=>{
          const {pivot}=hinge(pieces,k+1)
          if(obscured(pieces,k+1,pivot,eye!.clone().sub(pivot).normalize()))covered.add(k+1)
          return seamMarker(pivot,pieces[k],camera)
        })
        const label=ruler.name+' '+(i+1)+' / '+first+' at '+width
        const hint=countHint(hits,covered,ref.start,first,width,height)
        assert.ok(hint,label)
        const {x,y,dx,dy}=hint
        const a=hits[ref.start-1],b=hits[first-1]
        assert.ok((b.x-a.x)*dx+(b.y-a.y)*dy>0,label)
        assert.ok(Math.abs((b.x-a.x)*dy-(b.y-a.y)*dx)<1e-6,label)
        if(ruler.name==='阶梯' && i===8)assert.ok(dx<0,label)
        if(ruler.name==='短剑' && i===22)assert.ok(dy>.99,label)
        hits.forEach((p,k)=>{
          if(!covered.has(k+1) && (hint.offset || p!==b))assert.ok(Math.hypot(p.x-x,p.y-y)>=20,label)
        })
        covered.add(first)
        assert.equal(countHint(hits,covered,ref.start,first,width,height),undefined,label)
      }
      checked++
    })
  }
  assert.equal(checked,1795)
  assert.deepEqual({hints,short,half},{hints:887,short:37,half:291})
})

test('the default camera keeps key points in sight throughout every built-in turn', () => {
  for (const model of rulers) {
    const poses = frames(model.moves,model.count)
    model.moves.forEach((move,i)=>{
      const label = `${model.name}, step ${i+1}`
      const j = move[0], parts = geometry(poses[i])
      const view=turnView(parts,move)
      const { normal } = basis(view)
      assert.deepEqual(parts,geometry(poses[i]),label)
      const { pivot, axis } = hinge(parts,j)
      const points=parts.flatMap(vertices), lens=cameraDistance(points)
      const wide=framing(points,view,lens).center.addScaledVector(normal,lens)
      const eye=pivot.clone().addScaledVector(normal,lens)
      assert.ok(!obscured(parts,j,pivot,wide.sub(pivot).normalize()),label+' aligned seam')
      const hold = gripPoint(parts,j)
      assert.ok(Math.abs(normal.dot(axis)) > .2, label)
      for (let k=0;k<=16;k++) {
        const shape = rotated(parts,move,k/16)
        const p = shape[j]
        const moving = p.center.clone().addScaledVector(p.enter,-1/6).addScaledVector(p.leave,1/6)
        for (const [key,point] of Object.entries({pivot, hold, moving})) {
          const ray=eye.clone().sub(point).normalize()
          assert.equal(obscured(shape,j,point,ray),false,`${label}, ${key} at ${k}/16`)
        }
      }
    })
  }
})
