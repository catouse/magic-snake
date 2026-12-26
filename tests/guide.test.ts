import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { playable } from '../src/data/catalog.ts'
import { countView, gripPoint, obscured, turnView } from '../src/model/guide.ts'
import { COUNT, SHORT_COUNT, frames, geometry, hinge, locate, rotated, straight } from '../src/model/snake.ts'
import { basis } from '../src/model/view.ts'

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
      const { normal } = basis(countView(pose,j,previous))
      const { start, direction, distance } = locate(j,previous,pose)
      assert.equal(start + direction*distance, j)
      const visible: V[] = []
      for (let h=0;h<=distance;h++) {
        const k = start + h*direction
        if (!k || k===model.count) continue
        const label = `${model.name}, step ${i+1}, seam ${k}`
        const { pivot } = hinge(parts,k)
        assert.ok(!obscured(parts,k,pivot,normal),label)
        for (const p of visible) assert.ok(p.clone().sub(pivot).cross(normal).length()>=.24,label)
        visible.push(pivot)
      }
    })
  }
})

test('the default camera keeps key points in sight throughout every built-in turn', () => {
  for (const model of rulers) {
    const poses = frames(model.moves,model.count)
    model.moves.forEach((move,i)=>{
      const label = `${model.name}, step ${i+1}`
      const j = move[0], parts = geometry(poses[i])
      const { normal } = basis(turnView(parts,move))
      assert.deepEqual(parts,geometry(poses[i]),label)
      const { pivot, axis } = hinge(parts,j)
      const hold = gripPoint(parts,j)
      assert.ok(Math.abs(normal.dot(axis)) > .2, label)
      for (let k=0;k<=16;k++) {
        const shape = rotated(parts,move,k/16)
        const p = shape[j]
        const moving = p.center.clone().addScaledVector(p.enter,-1/6).addScaledVector(p.leave,1/6)
        for (const [key,point] of Object.entries({pivot, hold, moving})) {
          assert.equal(obscured(shape,j,point,normal),false,`${label}, ${key} at ${k}/16`)
        }
      }
    })
  }
})
