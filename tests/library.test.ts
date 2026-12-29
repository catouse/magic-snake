import test from 'node:test'
import assert from 'node:assert/strict'
import { backup, complete, emptyLibrary, find, personal, restore, saveProgress } from '../src/storage.ts'
import type { Library, Work } from '../src/storage.ts'
import { decode } from '../src/data/recipes.ts'
import { playable, stepCount } from '../src/data/catalog.ts'
import { START_VIEW } from '../src/model/view.ts'
import { frames, geometry, straight } from '../src/model/snake.ts'
import type { Move, Turn } from '../src/model/snake.ts'
import { collision, intersects, replay, simplify } from '../src/model/collision.ts'

const work: Work = { id:'work-1',name:'我的转角',moves:decode('2+ 4= 8-'),view:START_VIEW }
const sample: Library = {
  works: [work], completed: ['card-11','work-1'],
  progress: [{id:'work-1',mode:'learn',step:2},{id:'card-1',mode:'guess',step:0}]
}

test('resume one course without losing others, count each completion only once', () => {
  const progress=saveProgress(sample,{id:'card-1',mode:'learn',step:5})
  assert.equal(progress.progress[0].step,5)
  assert.equal(progress.progress.length,2)
  assert.ok(!progress.completed.includes('card-1'))
  const finished=complete(progress,'card-1')
  const again=complete(saveProgress(finished,{id:'card-1',mode:'guess',step:0}),'card-1')
  assert.deepEqual(again,finished)
  assert.deepEqual(again.progress,[sample.progress[0]])
  assert.equal(again.completed.filter(id=>id==='card-1').length,1)
})

test('export and restore the complete library into an empty collection', () => {
  const empty=emptyLibrary()
  assert.deepEqual(restore(backup(empty)),empty)
  const restored=restore(backup(sample))
  assert.deepEqual(restored,sample)
  assert.deepEqual(find(restored,work.id),personal(work))
  assert.deepEqual(replay(restored.works[0].moves),frames(work.moves).at(-1))
  assert.equal(find(restored,'card-35'),undefined)
})

test('card 35 keeps the inferred ring and crown separate through backup and completion', () => {
  const ring=find(sample,'card-35a')!, crown=find(sample,'card-35b')!
  assert.deepEqual([ring,crown].map(m=>[m.card,m.name,m.inferred,stepCount(m)]),[
    [35,'戒指',true,19],[35,'王冠',true,13]
  ])
  const progress=saveProgress(sample,{id:ring.id,mode:'learn',step:5})
  const done=complete(saveProgress(progress,{id:crown.id,mode:'learn',step:13}),crown.id)
  const restored=restore(backup(done))
  assert.deepEqual(restored.progress,progress.progress)
  assert.deepEqual(restored.completed,[...sample.completed,crown.id])
})

test('reject corrupt backups and unsupported records before any replacement', () => {
  assert.throws(()=>restore('{无效'))
  const bad=[
    {version:99}, {format:'other'}, {completed:[work.id,work.id]}, {works:[work,work]},
    {works:[null]}, {works:[{...work,view:[0,0,0,0,0,0]}]}, {works:[{...work,id:'card-1'}]},
    {works:[{...work,moves:[]}]}, {works:[{...work,moves:[[0,1]]}]}, {works:[{...work,moves:[[1,3]]}]},
    {works:[{...work,moves:decode('5= 11= 18= 25=')}]}, {completed:['card-35']},
    {completed:['card-43']}, {progress:[sample.progress[1],sample.progress[1]]},
    {progress:[{...sample.progress[1],step:6}]}, {progress:[{...sample.progress[0],mode:'other'}]}
  ]
  const encoded=backup(sample)
  for (const change of bad) {
    assert.throws(()=>restore(JSON.stringify({...JSON.parse(encoded),...change})),/备份/)
    assert.equal(backup(sample),encoded)
  }
})

test('a retracted branch and complete cycles disappear, temporary moves survive', () => {
  const first=decode('1+ 3+ 5- 6+')
  const branch=[...first.slice(0,2),...decode('3- 7+ 8+ 7-')]
  const steps=simplify(branch)
  assert.deepEqual(steps,decode('1+ 7+ 8+ 7-'))
  assert.deepEqual(replay(steps),frames(branch).at(-1))
  const blocked=decode('5= 11= 18= 25=')
  assert.ok(collision(frames(blocked).at(-2)!,blocked.at(-1)!))
  assert.deepEqual(simplify(blocked),blocked)
})

test('dual and adapted lessons keep independent progress through backup and completion', () => {
  for (const m of playable.filter(m=>m.pair)) {
    const single=playable.find(item=>item.variantOf===m.id)!
    const previous=saveProgress(sample,{id:single.id,mode:'learn',step:2})
    for (const step of [m.moves.length+1,m.moves.length+2,stepCount(m)]) {
      const current=saveProgress(previous,{id:m.id,mode:'learn',step})
      assert.deepEqual(restore(backup(current)),current)
      const done=complete(current,m.id)
      assert.deepEqual(done.progress,previous.progress)
      assert.ok(!done.completed.includes(single.id))
      assert.deepEqual(restore(backup(done)),done)
    }
    assert.throws(()=>restore(backup(saveProgress(previous,{id:m.id,mode:'guess',step:stepCount(m)+1}))),/备份/)
  }
})

test('every long ruler is reversible and leads to a unique valid 36-piece model', () => {
  const keys=new Set<string>()
  for (const m of playable) {
    assert.ok(m.moves.length>0,m.name)
    const poses=frames(m.moves)
    const end=replay(m.moves)
    assert.deepEqual(end,poses.at(-1),m.name)
    assert.ok(!keys.has(end!.join('')),m.name)
    keys.add(end!.join(''))
    const parts=geometry(end!)
    assert.equal(parts.length,36)
    for(let i=0;i<parts.length;i++) for(let j=i+1;j<parts.length;j++)
      assert.equal(intersects(parts[i],parts[j]),false,m.name+' '+(i+1)+' / '+(j+1))
    const back: Move[]=m.moves.map(([j,d]):Move=>[j,-d as Turn]).reverse()
    assert.deepEqual(replay([...m.moves,...back]),straight(),m.name)
    assert.deepEqual(frames([...m.moves,...back]).slice(m.moves.length),poses.reverse(),m.name)
  }
})
