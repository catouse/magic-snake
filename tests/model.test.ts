import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { colorName, frames, geometry, hinge, locate, next, rotated, straight, vertices } from '../src/model/snake.ts'
import type { Move } from '../src/model/snake.ts'
import { collision, intersects, replay, simplify } from '../src/model/collision.ts'
import { decode } from '../src/data/recipes.ts'
import { START_VIEW, basis, bestView, orientation, toView } from '../src/model/view.ts'

const fish = decode('5= 11= 25= 31= 18=')
const stairs = decode('2= 4= 6- 8+ 10= 12= 7= 14= 16= 18= 20= 22= 24- 26+ 28= 30= 32= 34= 25=')
test('count from an end or a close previous seam in the correct direction',()=>{
  assert.deepEqual(locate(18),{start:0,distance:18,direction:1})
  assert.deepEqual(locate(35,31),{start:36,distance:1,direction:-1})
  assert.deepEqual(locate(11,5),{start:5,distance:6,direction:1})
  assert.deepEqual(locate(9,10),{start:10,distance:1,direction:-1})
  assert.deepEqual(locate(5,5),{start:5,distance:0,direction:0})
  for (let j=1;j<36;j++) for (let p=0;p<36;p++) {
    const {start,distance,direction}=locate(j,p)
    assert.equal(start+direction*distance,j)
    assert.ok(distance<=Math.min(j,36-j))
    if(start!==0 && start!==36) assert.equal(start,p)
  }
})
test('suggested cameras survive a rotation and keep the original pose intact',()=>{
  for(const pose of frames(stairs)){
    const copy=pose.slice()
    const view=bestView(pose)
    const roundtrip=toView(orientation(view))
    view.forEach((n,i)=>assert.ok(Math.abs(n-roundtrip[i])<1e-6))
    const {right,up,normal}=basis(view)
    assert.ok(right.length()>.999 && up.length()>.999 && normal.length()>.999)
    assert.deepEqual(pose,copy)
  }
})
test('straight side, bottom and top match all three reference views', () => {
  const parts = geometry(straight())
  const { right, up } = basis(START_VIEW)
  assert.equal(parts.length, 36)
  assert.deepEqual(parts.map((_, i) => colorName(i)), Array(6).fill(['深蓝','粉','浅蓝','橙','紫','绿']).flat())
  const bottom = [], top = []
  for (const [i, p] of parts.entries()) {
    assert.ok(Math.abs(p.center.dot(right) - i * Math.SQRT1_2) < 1e-8)
    const outward = p.enter.clone().sub(p.leave)
    if (outward.dot(up) > 0) top.push(colorName(i))
    else bottom.push(colorName(i))
  }
  assert.deepEqual(bottom, Array(6).fill(['深蓝','浅蓝','紫']).flat())
  assert.deepEqual(top, Array(6).fill(['粉','橙','绿']).flat())
})
test('hinges stay attached and the fixed side never drifts', () => {
  const pose = straight()
  for (const j of [1, 18, 35]) for (const d of [-2,-1,1,2] as const) {
    const move: Move = [j, d]
    const g = geometry(pose)
    const before = hinge(g, j)
    for (const t of [0, .13, .5, .91, 1]) {
      const snap = rotated(g, move, t)
      assert.ok(before.pivot.distanceTo(hinge(snap, j).pivot) < 1e-8)
      snap.forEach((p, i) => {
        if (i < j) assert.equal(g[i], p)
        if (i > 0) {
          const last = snap[i - 1]
          const exit = last.center.clone().addScaledVector(last.leave, .5)
          assert.ok(exit.distanceTo(p.center.clone().addScaledVector(p.enter, -.5)) < 1e-8)
        }
      })
    }
    const end = geometry(next(pose, move)).flatMap(vertices)
    rotated(g, move, 1).flatMap(vertices).forEach((v, i) => assert.ok(v.distanceTo(end[i]) < 1e-8))
    assert.deepEqual(next(next(pose, move), [j, -d as -2|-1|1|2]), pose)
  }
})
test('complementary halves may touch but a colliding sweep cannot pass', () => {
  const p = geometry(straight())[0]
  assert.equal(intersects(p, { center: new V(), enter: p.leave, leave: p.enter }), false)
  assert.equal(intersects(p, p), true)
  const pose = frames(decode('5= 11= 18='))[3]
  const move: Move = [25, 2]
  const end = geometry(next(pose, move))
  assert.ok(end.every((a, i) => end.slice(i+1).every(b => !intersects(a, b))))
  assert.deepEqual(collision(pose, move), [6,31])
  assert.ok(collision(next(pose, move), [25,-2]))
  const mid = rotated(geometry(pose), move, .95)
  assert.ok(intersects(mid[5], mid[30]))
})
test('both reference sequences replay exactly', () => {
  assert.equal(replay(fish)?.join(''), '00002000002000000200000020000020000')
  assert.equal(replay(stairs)?.join(''), '02020321020202020202020321020202020')
})
test('remove complete cycles only, keep temporary clearance moves', () => {
  const keep = decode('5+ 11= 5-')
  assert.deepEqual(simplify(decode('2+ 3- 3+ 2- 5+ 11= 5-')), keep)
  assert.deepEqual(simplify(decode('2+ 2+ 2+ 2+')), [])
  assert.deepEqual(simplify(stairs), stairs)
})
