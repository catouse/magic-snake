import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { playable, stepCount } from '../src/data/catalog.ts'
import { collision, replay, simplify } from '../src/model/collision.ts'
import { lessonSteps } from '../src/model/lesson.ts'
import { targetShape } from '../src/model/match.ts'
import { assemble, combine, shape } from '../src/model/pair.ts'
import { endPose, practiceStep, screenRecipe, turnProblem, undoMove, validScreen } from '../src/model/play.ts'
import { geometry, next, straight, vertices, COUNT, SHORT_COUNT } from '../src/model/snake.ts'
import type { Move, Piece, Turn } from '../src/model/snake.ts'
import { basis, bestView, displayView, rulerView } from '../src/model/view.ts'
import { backup, complete, emptyLibrary, hasProgress, personal, restore, saveProgress } from '../src/storage.ts'

const get=(id:string)=>playable.find(m=>m.id===id)!
const clicks=(moves:Move[])=>moves.flatMap(([j,d])=>
  Array<Move>(Math.abs(d)).fill([j,Math.sign(d) as Turn]))
const reverse=(moves:Move[],size=COUNT):Move[]=>moves.map(([j,d])=>[size-j,d])
const fish=get('card-1')

// Check the occupied volume in the original frame independently. Each of
// the 24 interior sample points lies off all possible wedge boundaries.
function volume(parts:Piece[]){
  const points=new Set<string>()
  for(const {center,enter,leave} of parts){
    assert.equal(Math.abs(enter.dot(leave)),0)
    assert.equal(enter.length(),1)
    assert.equal(leave.length(),1)
    for(const [x,y,z] of [[1,2,3],[2,3,1],[3,1,2]])
      for(const a of [-x,x])for(const b of [-y,y])for(const c of [-z,z]){
        const q=new Vector3(a,b,c)
        if(q.dot(enter)<q.dot(leave))points.add(q.addScaledVector(center,8).toArray().join(','))
      }
  }
  assert.equal(points.size,12*parts.length)
  return [...points].sort()
}

test('all guided steps split into safe clicks and the second click keeps the same direction',()=>{
  let total=0,steps=0
  for(const m of playable){
    steps+=stepCount(m)
    function walk(moves:Move[],size:number){
      const history:Move[]=[]
      let pose=straight(size)
      for(const [index,move] of moves.entries()){
        const before=pose
        for(const click of clicks([move])){
          const step=practiceStep(moves,history)!
          assert.equal(step.index,index,m.id)
          assert.deepEqual(step.move,move)
          assert.equal(step.halfway,before!==pose)
          assert.equal(turnProblem(pose,click,step),null,m.id+' '+index)
          if(step.direction) assert.equal(turnProblem(pose,undoMove(click),step),'direction')
          history.push(click)
          pose=next(pose,click)
          total++
        }
        assert.deepEqual(pose,next(before,move))
      }
      assert.equal(practiceStep(moves,history),undefined)
      return history
    }
    const turns=walk(m.moves,COUNT)
    const short=m.pair && walk(m.pair.moves,SHORT_COUNT)
    assert.ok(validScreen(m,{id:m.id,mode:'practice',turns,short}))
  }
  assert.equal(steps,1807)
  assert.equal(total,2393)
})

test('a half turn can use either clear path but a blocked second click is caught before the first',()=>{
  const first=practiceStep(fish.moves,[])!
  assert.equal(turnProblem(straight(),[4,1],first),'joint')
  for(const d of [1,-1] as const) {
    assert.equal(turnProblem(straight(),[5,d],first),null)
    const resumed=practiceStep(fish.moves,[[5,d]])!
    assert.equal(resumed.direction,d)
    assert.equal(resumed.halfway,true)
  }
  const stairs=get('card-4')
  const turns=clicks(stairs.moves.slice(0,18))
  const pose=endPose(turns)
  const step=practiceStep(stairs.moves,turns)!
  const wrong:Move=[25,-1]
  assert.equal(collision(pose,wrong),null)
  const contact=collision(next(pose,wrong),wrong)
  assert.ok(contact)
  assert.deepEqual(turnProblem(pose,wrong,step),contact)
  assert.equal(turnProblem(pose,wrong),null,'a free turn need only clear this click')
  assert.equal(turnProblem(pose,[25,1],step),null)
  assert.equal(validScreen(stairs,{id:stairs.id,mode:'practice',turns:[...turns,wrong]}),false)
})

test('a blocked free turn can require a new seam or just a new direction',()=>{
  const history:Move[]=[[18,1],[19,1],[19,1]]
  const stuck=endPose(history), backedUp=endPose(history.slice(0,-1))
  for(const d of [1,-1] as const){
    assert.deepEqual(turnProblem(stuck,[20,d]),[18,21])
    assert.equal(turnProblem(backedUp,[20,d]),null)
  }
  const oneWay=endPose([[2,1],[3,-1],[4,1]])
  assert.deepEqual(turnProblem(oneWay,[1,-1]),[1,6])
  assert.equal(turnProblem(oneWay,[1,1]),null)
})

test('free play accepts a different order and a blue sword tip, but never a mirror-only match',()=>{
  const alternative:Move[]=[[31,2],[25,2],[11,2],[5,2],[18,2]]
  const match=targetShape(endPose(fish.moves))
  assert.ok(match(replay(alternative)!))
  assert.equal(match(replay(alternative.slice(0,-1))!),undefined)
  assert.equal(match(straight(SHORT_COUNT)),undefined)
  const sword=get('card-2')
  const goal=endPose(sword.moves)
  const check=targetShape(goal)
  const blue=check(replay(reverse(sword.moves))!)!
  assert.ok(blue[0].center.equals(geometry(goal).at(-1)!.center))
  // With an orthographic front view both poses have exactly the same
  // projection on XY. Their third coordinates are reflected.
  const mirror=goal.map(q=>(4-q)%4)
  const front=(parts:Piece[])=>parts.flatMap(vertices).map(p=>[p.x,p.y].join(',')).sort()
  assert.deepEqual(front(geometry(mirror)),front(geometry(goal)))
  assert.equal(check(mirror),undefined)
})

test('two legal 36-piece builds can divide the same solid along different internal diagonals',()=>{
  // Fold two neighbouring loops at the tip. An extra half turn at 28
  // exchanges the loops and changes how two complete cubes are divided.
  const loops:Move[]=[[30,2],[31,2],[33,2],[34,2]]
  const a=replay(clicks(loops))!
  const b=replay(clicks([[28,2],...loops]))!
  const wedges=(pose:number[])=>geometry(pose).map(({center,enter,leave})=>
    center.toArray().join(',')+'|'+leave.clone().sub(enter).toArray().join(',')).sort()
  assert.notDeepEqual(wedges(a),wedges(b))
  assert.deepEqual(volume(geometry(a)),volume(geometry(b)))
  assert.ok(targetShape(a)(b))
  assert.ok(targetShape(b)(a))
})

test('every reversed route preserves the solid and all six pairs join using the actual two rulers',()=>{
  function aligned(moves:Move[],size:number){
    const goal=endPose(moves,size)
    const check=targetShape(goal)
    const real=replay(reverse(moves,size),size)
    assert.ok(real)
    const parts=check(real)
    assert.ok(parts)
    const expected=volume(geometry(goal))
    assert.deepEqual(volume(parts),expected)
    assert.deepEqual(volume(check(goal)!),expected)
    for(let i=1;i<parts.length;i++){
      assert.ok(parts[i].enter.equals(parts[i-1].leave))
      assert.ok(parts[i].center.equals(parts[i-1].center.clone().add(parts[i].enter)))
    }
    return parts
  }
  let pairs=0
  for(const m of playable){
    const long=aligned(m.moves,COUNT)
    const pair=m.pair
    if(!pair)continue
    pairs++
    const short=aligned(pair.moves,SHORT_COUNT)
    const parts=combine(long,short,pair)
    const reference=shape(endPose(m.moves),pair)
    const corners=(pieces:Piece[])=>pieces.flatMap(vertices).map(v=>v.toArray().map(n=>Math.round(n*1e6)).join(',')).sort()
    assert.deepEqual(corners(parts),corners(reference),m.id)
    assert.ok(assemble(parts,pair,0)[COUNT].center.distanceTo(parts[COUNT].center)>.01)
    assert.deepEqual(assemble(parts,pair,1),parts)
    if(m.card===37){
      assert.ok(parts[0].center.equals(reference[COUNT-1].center))
      assert.ok(parts[COUNT].center.equals(reference.at(-1)!.center))
    }
  }
  assert.equal(pairs,6)
})

test('remixing combines only successive clicks on the same seam in the same direction',()=>{
  const turns=clicks(fish.moves)
  assert.deepEqual(screenRecipe(turns),fish.moves)
  assert.equal(turns.length,10)
  assert.deepEqual(screenRecipe([[5,-1],[5,-1],[5,-1],[5,1],[6,1]]),[[5,-2],[5,-1],[5,1],[6,1]])
  for(const j of [3,33]){
    const edits:Move[]=[[j,1],[j,1]]
    const saved=simplify([...screenRecipe(turns),...edits])
    assert.deepEqual(saved,[...fish.moves,...edits])
    assert.deepEqual(replay(saved),endPose([...turns,...edits]))
  }
  const stairs=endPose(get('card-4').moves)
  assert.deepEqual(collision(stairs,[9,1]),[5,10])
  assert.deepEqual(collision(stairs,[9,-1]),[6,12])
})

test('every single-ruler win keeps the actual colours and view, can back out one click and replay after restore',()=>{
  let checked=0
  for(const m of playable.filter(m=>!m.pair)){
    const match=targetShape(endPose(m.moves))
    for(const route of [m.moves,reverse(m.moves)]){
      const turns=clicks(route)
      const source=screenRecipe(turns)
      const pose=endPose(turns),aligned=match(pose)!
      assert.deepEqual(replay(source),pose,m.id)
      const display=displayView(aligned,m.view)
      const view=rulerView(aligned[0],display)
      const a=basis(display),b=basis(view)
      geometry(pose).forEach(({center},i)=>{
        const p=aligned[i].center.clone().sub(aligned[0].center)
        for(const axis of ['right','up','normal'] as const)
          assert.ok(Math.abs(p.dot(a[axis])-center.dot(b[axis]))<1e-7,m.id+' piece '+i)
      })
      const undo=undoMove(turns.at(-1)!)
      assert.equal(source.at(-1)![0],undo[0])
      assert.equal(collision(pose,undo),null,m.id)
      const result=next(pose,undo)
      const original={id:'work-1',name:m.name,moves:source,view}
      const copy={id:'work-2',name:'改一改',moves:simplify([...source,undo]),view:bestView(result)}
      const saved=restore(backup({...emptyLibrary(),works:[original,copy]}))
      assert.deepEqual(saved.works[0].moves,original.moves)
      assert.ok(saved.works[0].view.every((v,i)=>v===view[i]),m.id)
      assert.deepEqual(lessonSteps(personal(saved.works[1])).at(-1)!.pose,result,m.id)
      checked++
    }
  }
  assert.equal(checked,148)
})

test('physical, guided and free bookmarks survive v1 import and v2 export, and light up just once',()=>{
  const id=fish.id
  assert.equal(hasProgress({id,mode:'practice',turns:[]}),false)
  assert.equal(hasProgress({id,mode:'challenge',turns:[]}),false)
  assert.equal(hasProgress({id,mode:'learn',step:0}),false)
  const physical={id,mode:'learn',step:3} as const
  const old=JSON.stringify({format:'magic-snake-36',version:1,...emptyLibrary(),progress:[physical]})
  const previous=restore(old)
  const guided=saveProgress(previous,{id,mode:'practice',turns:[[5,-1]]})
  const all=saveProgress(guided,{id,mode:'challenge',turns:[[24,1]]})
  assert.deepEqual(restore(backup(all)),all)
  assert.ok(all.progress.every(hasProgress))
  const done=complete(all,id,'learn')
  assert.deepEqual(done.progress,all.progress.slice(0,2))
  const other=complete(done,id,'practice')
  assert.deepEqual(other.progress,[all.progress[0]])
  assert.deepEqual(complete(other,id,'challenge'),{...emptyLibrary(),completed:[id]})
  const data=JSON.parse(backup(all))
  assert.throws(()=>restore(JSON.stringify({...data,version:1})),/备份/)
  for(const bad of [
    {turns:[[5,2]]},{turns:[[0,1]]},{turns:[[36,-1]]},{turns:null},{short:[]},
    {mode:'practice',turns:[[5,1],[5,-1]]},{mode:'practice',turns:[[3,-1]]},
    {turns:clicks([[5,2],[11,2],[18,2],[25,2]])}
  ]) assert.throws(()=>restore(JSON.stringify({...data,progress:[{...data.progress[0],...bad}]})),/备份/)
  assert.throws(()=>restore(JSON.stringify({...data,progress:[...data.progress,data.progress[0]]})),/备份/)
})

test('two-ruler play restores at the swap, halfway through the short ruler and immediately before joining',()=>{
  for(const {id,moves,pair} of playable){
    if(!pair)continue
    for(const mode of ['practice','challenge'] as const){
      const turns=clicks(mode==='practice'?moves:reverse(moves))
      const small=clicks(mode==='practice'?pair.moves:reverse(pair.moves,SHORT_COUNT))
      for(const short of [undefined,[],small.slice(0,Math.ceil(small.length/2)),small]){
        const data=saveProgress(emptyLibrary(),{id,mode,turns,...(short && {short})})
        assert.ok(hasProgress(data.progress[0]))
        assert.deepEqual(restore(backup(data)),data)
      }
      for(const p of [{turns:[],short:[]},{turns,short:[[24,-1] as Move]}])
        assert.throws(()=>restore(backup(saveProgress(emptyLibrary(),{id,mode,...p}))),/备份/)
    }
  }
})
