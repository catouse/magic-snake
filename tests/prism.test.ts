import assert from 'node:assert/strict'
import test from 'node:test'
import { Matrix4, Vector3 as V } from 'three'
import { geometry, rotated, vertices } from '../src/model/snake.ts'
import { prismGeometry, prismMatrix } from '../src/view/prism.ts'

function checkShell(coarse:boolean) {
  const mesh=prismGeometry(coarse)
  const positions=mesh.getAttribute('position'), normals=mesh.getAttribute('normal')
  const points=Array.from({length:positions.count},(_,i)=>new V().fromBufferAttribute(positions,i))
  // At a sharp edge two faces share a point but have separate normals.
  const keys=points.map(p=>p.toArray().map(n=>Math.round(n*1e6)).join(','))
  const edges=new Set<string>()
  for (const [i,p] of points.entries()) {
    assert.ok(Math.abs(p.z)<.5 && p.y>0 && Math.abs(p.x)+p.y<Math.SQRT1_2)
    assert.ok(Math.abs(new V().fromBufferAttribute(normals,i).length()-1)<1e-6)
  }
  const index=mesh.getIndex()!
  for (let i=0;i<index.count;i+=3) {
    const ids=[0,1,2].map(k=>index.getX(i+k))
    const [a,b,c]=ids.map(k=>points[k])
    const n=b.clone().sub(a).cross(c.clone().sub(a))
    assert.ok(n.dot(a.clone().sub(new V(0,.2,0)))>0)
    for (let k=0;k<3;k++) {
      const p=keys[ids[k]], q=keys[ids[(k+1)%3]]
      assert.ok(!edges.has(p+'/'+q))
      edges.add(p+'/'+q)
    }
  }
  for (const edge of edges) assert.ok(edges.has(edge.split('/').reverse().join('/')))
  if (coarse) assert.equal(index.count,8*3)
  mesh.dispose()
}

test('both shells are closed, face outwards and stay inside the folding envelope',()=>{
  checkShell(false)
  checkShell(true)
})

test('the mould keeps the same guide corners and hinge centres throughout a fold',()=>{
  const rest=geometry([1,2,3,1,0,2])
  const h=Math.SQRT1_2
  const corners=[.5,-.5].flatMap(z=>[new V(0,h,z),new V(-h,0,z),new V(h,0,z)])
  const matrix=new Matrix4()
  for (const t of [0,.17,.5,.84,1]) {
    for (const part of rotated(rest,[3,-2],t)) {
      prismMatrix(part,matrix)
      const target=vertices(part)
      corners.forEach((p,i)=>assert.ok(p.clone().applyMatrix4(matrix).distanceTo(target[i])<1e-8))
      const entry=new V(-h/2,h/2,0).applyMatrix4(matrix)
      const exit=new V(h/2,h/2,0).applyMatrix4(matrix)
      assert.ok(entry.distanceTo(part.center.clone().addScaledVector(part.enter,-.5))<1e-8)
      assert.ok(exit.distanceTo(part.center.clone().addScaledVector(part.leave,.5))<1e-8)
    }
  }
})
