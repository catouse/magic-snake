import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { playable } from '../src/data/catalog.ts'
import { shape } from '../src/model/pair.ts'
import { frames, geometry, straight } from '../src/model/snake.ts'
import { basis, displayView } from '../src/model/view.ts'
import { lighting } from '../src/view/light.ts'
import { surfaces } from '../src/view/surface.ts'

const right=new V(1,0,0), up=new V(0,1,0), eye=new V(0,0,1)

test('only a foreground fold over a working piece becomes see-through',()=>{
  const parts=geometry(straight(4))
  const extra=parts[3], moving=parts[1]
  const sample=(x:number,z:number)=>{
    extra.center.copy(moving.center).add(new V(x,0,z))
    extra.enter=moving.enter
    extra.leave=moving.leave
    return lighting(parts,right,up,eye,1).opacity
  }
  const front=sample(0,2), behind=sample(0,-2), beside=sample(1,2)
  assert.ok(front[3]<.35 && behind[3]>.85 && beside[3]>.85)
  for (const alpha of [front,behind,beside]) assert.ok(alpha[0]>.95 && alpha[1]>.95)
  assert.ok(lighting(parts,right,up,eye).opacity.every(a=>a>.85))
})

test('viewing the active hinge through another piece does not depend on its tint or depth fade',()=>{
  const parts=geometry(straight(5))
  const target=parts[2]
  for (const i of [0,4]) {
    const blocker=parts[i]
    blocker.enter=target.enter
    blocker.leave=target.leave
    blocker.center.copy(target.center).addScaledVector(eye,2)
  }
  const {visibility,opacity}=lighting(parts,right,up,eye,2)
  assert.ok(visibility[0]<.3 && visibility[0]===visibility[4])
  assert.ok(opacity[0]<opacity[4])
  assert.equal(visibility[1],1)
  assert.equal(visibility[2],1)
  assert.ok(lighting(parts,right,up,eye).visibility.every(v=>v===1))
})

test('off-axis faces and transparent folds follow the line to the camera',()=>{
  const parts=geometry(straight(4))
  const blocker=parts[3], moving=parts[1]
  blocker.center.copy(moving.center).add(new V(1,0,4))
  blocker.enter=moving.enter
  blocker.leave=moving.leave
  const sample=(x:number)=>lighting(parts,right,up,eye,1,new V(x,1,12)).opacity[3]
  assert.ok(sample(0)>.85 && sample(3)<.35 && sample(6)>.85)
  // The blue end cap can be seen from the left even though its plane
  // is parallel to the optical axis.
  const cap=(x:number)=>surfaces(parts,eye,0,new V(x,0,12)).some(f=>f.i===0 && f.normal.x===-1)
  assert.ok(cap(-3) && !cap(3))
})

test('a face brightens when tilted toward the light and darkens inside a fold',()=>{
  const parts=geometry(straight(2))
  const face=surfaces(parts,eye).find(f=>f.i===0)!
  const tilt=(angle:number)=>lighting(parts.slice(0,1),right,up.clone().applyAxisAngle(right,angle),
    eye.clone().applyAxisAngle(right,angle)).shade(face)
  assert.ok(tilt(.7)>tilt(-.7)+.25)
  const sample=()=>lighting(parts,right,up,eye).exposure(0,new V(-.2,.2,.5),eye)
  parts[1].center.set(4,0,1)
  const open=sample()
  parts[1].center.set(0,0,1)
  assert.ok(sample()<open)
})

test('flat previews show thickness, layered models keep their card angle',()=>{
  for (const model of playable) {
    const parts=shape(frames(model.moves).at(-1)!,model.pair)
    const view=displayView(parts,model.view)
    if (model.id==='card-1') assert.notDeepEqual(view,model.view)
    if (model.id==='card-7' || model.pair) assert.deepEqual(view,model.view)
    const {right,up,normal}=basis(view)
    const light=lighting(parts,right,up,normal)
    for (const f of surfaces(parts,normal)) {
      assert.ok(light.shade(f)>0,model.name)
      for (const point of f.points) {
        const value=light.exposure(f.i,point,f.normal)
        assert.ok(value>0 && value<=1,model.name)
      }
    }
  }
})
