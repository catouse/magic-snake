import test from 'node:test'
import assert from 'node:assert/strict'
import { playable } from '../src/data/catalog.ts'
import { vertices } from '../src/model/snake.ts'
import { projection } from '../src/view/draw.ts'
import { turntable } from '../src/view/turntable.ts'

test('the full home rotation keeps all pieces in frame without enlarging an edge-on toy',()=>{
  for(const model of playable){
    const {parts,shot}=turntable(model)
    const points=parts.flatMap(vertices)
    assert.equal(parts.length,model.pair?60:36)
    for(const [w,h] of [[548,333],[605,478],[268,282]]){
      const front=shot(0,w,h)
      for(let i=0;i<48;i++){
        const camera=shot(i*Math.PI/24,w,h)
        assert.ok(camera.scale<=front.scale+1e-6,model.name)
        const {project}=projection(camera)
        for(const p of points){
          const {x,y}=project(p)
          assert.ok(x>0 && y>0 && x<w && y<h,model.name)
        }
      }
      const back=shot(Math.PI,w,h)
      assert.ok(projection(front).normal.dot(projection(back).normal)<-.999,model.name)
      assert.ok(front.origin.distanceTo(shot(2*Math.PI,w,h).origin)<1e-6,model.name)
    }
  }
})
