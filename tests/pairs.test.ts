import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { catalog, stepCount } from '../src/data/catalog.ts'
import { decode } from '../src/data/recipes.ts'
import { replay } from '../src/model/collision.ts'
import { lessonSteps } from '../src/model/lesson.ts'
import { assemble, shape } from '../src/model/pair.ts'
import { COUNT, SHORT_COUNT, frames, locate, straight, vertices } from '../src/model/snake.ts'
import type { Move, Piece, Turn } from '../src/model/snake.ts'
import { basis, faces } from '../src/model/view.ts'
import { surfaces } from '../src/view/surface.ts'

const paired=catalog.filter(m=>m.pair)
const eps=1e-7

test('six paired lessons start over with 23 seams and end with a separate assembly',()=>{
  assert.deepEqual(paired.map(m=>m.card),[37,38,39,40,41,42])
  assert.throws(()=>decode('24+',SHORT_COUNT))
  assert.deepEqual(locate(23,undefined,straight(SHORT_COUNT)),{start:24,distance:1,direction:-1})
  for (const model of paired) {
    const pair=model.pair!, steps=lessonSteps(model), swap=model.moves.length+1
    assert.equal(steps.length,stepCount(model)+1)
    assert.deepEqual(steps.slice(0,swap).map(s=>s.pose),frames(model.moves))
    assert.deepEqual(steps.slice(swap,-1).map(s=>s.pose),frames(pair.moves,SHORT_COUNT))
    assert.equal(steps[swap].move,undefined)
    assert.equal(steps.at(-1)!.pair,pair)
    assert.equal(steps.at(-1)!.move,undefined)
    assert.deepEqual(steps.at(-1)!.pose,steps[swap-1].pose)
    const back=pair.moves.map(([j,d]):Move=>[j,-d as Turn]).reverse()
    assert.deepEqual(replay([...pair.moves,...back],SHORT_COUNT),straight(SHORT_COUNT),model.name)
  }
})

test('the marked end caps meet and the excavator rests on its flat bottom row',()=>{
  for (const card of [37,39,42]) {
    const m=paired.find(m=>m.card===card)!
    const parts=shape(lessonSteps(m).at(-1)!.pose,m.pair)
    // Green to green on the rocket, blue to blue on the bubble toy,
    // green cab to blue arm on the excavator.
    const long=parts[card===39 ? 0 : COUNT-1]
    const short=parts[card===37 ? parts.length-1 : COUNT]
    const a=card===39 ? long.enter.clone().negate() : long.leave
    const b=card===37 ? short.leave : short.enter.clone().negate()
    assert.ok(a.dot(b)<-1+eps,m.name)
    assert.ok(long.center.clone().add(a).distanceTo(short.center)<eps,m.name)
    if (card===42) {
      // The front three wedges define the floor. Check the hidden back too.
      const down=new V(0,1,-1)
      const bottom=parts.map(p=>Math.max(...vertices(p).map(v=>v.dot(down))))
      for (const i of [2,4,6]) assert.ok(Math.abs(bottom[i]-Math.max(...bottom))<eps)
    }
  }
})

// Project each convex prism onto face normals and cross products of edges.
// The short prism translates from its final pose by t*offset. On every axis
// overlap is an interval in t. Their intersection tests the entire slide.
function slide(a: Piece,b: Piece,offset: V) {
  const edges=({enter,leave}: Piece)=>[enter,leave,enter.clone().add(leave),enter.clone().cross(leave)]
  const axes=[...faces(a),...faces(b)].map(f=>f.n)
  for (const u of edges(a)) for (const v of edges(b)) axes.push(u.clone().cross(v))
  const p=vertices(a),q=vertices(b)
  let start=0,end=1,finalGap=-Infinity,initialGap=-Infinity
  for (const axis of axes) {
    if (axis.lengthSq()<eps*eps) continue
    axis.normalize()
    const x=p.map(v=>v.dot(axis)), y=q.map(v=>v.dot(axis)), speed=offset.dot(axis)
    const lo=Math.min(...x)-Math.max(...y),hi=Math.max(...x)-Math.min(...y)
    finalGap=Math.max(finalGap,lo,-hi)
    initialGap=Math.max(initialGap,lo-speed,speed-hi)
    if (Math.abs(speed)<eps) {
      if (lo>=-eps || hi<=eps) end=-1
    } else {
      start=Math.max(start,Math.min(lo/speed,hi/speed))
      end=Math.min(end,Math.max(lo/speed,hi/speed))
    }
  }
  return {collision:end-start>eps, finalGap, initialGap}
}

test('all 36 × 24 pairs of pieces clear the full approach and the rulers touch at the end',()=>{
  for (const m of paired) {
    const pair=m.pair!, offset=new V(...pair.offset)
    const pieces=shape(lessonSteps(m).at(-1)!.pose,pair)
    const start=assemble(pieces,pair,0)
    assert.equal(start.length,COUNT+SHORT_COUNT)
    assert.deepEqual(assemble(pieces,pair,1),pieces)
    let gap=Infinity
    for (const [i,p] of pieces.entries()) {
      assert.ok(Math.abs(p.enter.length()-1)<eps && Math.abs(p.leave.length()-1)<eps && Math.abs(p.enter.dot(p.leave))<eps)
      const delta=start[i].center.clone().sub(p.center)
      assert.ok(delta.distanceTo(i<COUNT?new V():offset)<eps)
      if (i>0 && i!==COUNT) {
        const prev=pieces[i-1]
        assert.ok(prev.center.clone().add(prev.leave).distanceTo(p.center)<eps)
        assert.ok(prev.leave.distanceTo(p.enter)<eps)
      }
    }
    for (let i=0;i<COUNT;i++) for (let j=COUNT;j<pieces.length;j++) {
      const result=slide(pieces[i],pieces[j],offset)
      assert.ok(!result.collision && result.initialGap>eps && result.finalGap>=-eps,m.name+' '+(i+1)+' / '+(j-COUNT+1))
      gap=Math.min(gap,result.finalGap)
    }
    assert.ok(Math.abs(gap)<eps,m.name)
    const {right,up,normal}=basis(pair.joinView??m.view)
    assert.ok(offset.clone().cross(normal).length()>1,m.name)
    const all=surfaces(pieces,right,up,normal)
    const separate=[pieces.slice(0,COUNT),pieces.slice(COUNT)].flatMap(p=>surfaces(p,right,up,normal))
    assert.equal(all.length,separate.length,'expose both rulers’ end caps')
  }
})
