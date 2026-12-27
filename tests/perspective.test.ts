import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Quaternion, Vector3 as V } from 'three'
import { playable } from '../src/data/catalog.ts'
import { turnView } from '../src/model/guide.ts'
import { shape } from '../src/model/pair.ts'
import { frames, geometry, hinge, rotated, straight, vertices } from '../src/model/snake.ts'
import { cameraDistance, displayView, framing, orientation, START_VIEW, toView } from '../src/model/view.ts'
import { projection, seamOutline, turnArrow } from '../src/view/draw.ts'
import { surfaces } from '../src/view/surface.ts'
import { setCamera } from '../src/view/webgl.ts'

test('whichever end turns towards the child gets larger, with equal ends when flat',()=>{
  const parts=geometry(straight()), points=parts.flatMap(vertices)
  const distance=cameraDistance(points)
  function heights(yaw:number) {
    const view=toView(orientation(START_VIEW).multiply(new Quaternion().setFromAxisAngle(new V(0,1,0),yaw)))
    const origin=framing(points,view,distance).center
    const {project}=projection({view,origin,distance,scale:40,width:1093,height:433})
    return [parts[0],parts.at(-1)!].map(part=>{
      const y=vertices(part).map(p=>project(p).y)
      return Math.max(...y)-Math.min(...y)
    })
  }
  const [left,right]=heights(0)
  assert.ok(Math.abs(left-right)<1e-6)
  const [blueNear,greenFar]=heights(-.945)
  const [blueFar,greenNear]=heights(.945)
  assert.ok(blueNear>left && left>blueFar && blueNear>1.5*greenFar)
  assert.ok(greenNear>right && right>greenFar && greenNear>1.5*blueFar)
})

test('the WebGL lens and the overlay project every corner to the same pixel',()=>{
  const camera=new PerspectiveCamera(45,1,1,250)
  const width=704, height=832
  for (const model of playable) {
    const parts=shape(frames(model.moves).at(-1)!,model.pair)
    const points=parts.flatMap(vertices), distance=cameraDistance(points)
    const view=displayView(parts,model.view)
    const box=framing(points,view,distance)
    const scale=Math.min(width/box.width,height/box.height)
    const shot={view,origin:box.center,distance,scale,width,height}
    const {project,eye}=projection(shot)
    setCamera(camera,shot)
    camera.updateMatrixWorld()
    assert.ok(camera.position.distanceTo(eye!)<1e-6,model.name)
    for (const p of points) {
      const {x,y,z}=p.clone().project(camera)
      const pixel=project(p)
      assert.ok(Math.max(Math.abs(x),Math.abs(y))<=1+1e-6 && Math.abs(z)<1,model.name)
      assert.ok(Math.abs(pixel.x-(1+x)*width/2)<1e-6 && Math.abs(pixel.y-(1-y)*height/2)<1e-6,model.name)
    }
  }
})

test('a pan moves the model and markers equally at every depth, then clears on reset',()=>{
  const camera=new PerspectiveCamera(45,1,1,250)
  const points=geometry(straight()).flatMap(vertices)
  const view=toView(orientation(START_VIEW).multiply(new Quaternion().setFromAxisAngle(new V(0,1,0),.9)))
  const distance=cameraDistance(points)
  const base={width:704,height:832,view,origin:framing(points,view,distance).center,distance,scale:74}
  const original=projection(base)
  for (const pan of [{x:93,y:-108},{x:-61.5,y:48.25},undefined]) {
    const shot={...base,pan}
    const {project}=projection(shot)
    setCamera(camera,shot)
    camera.updateMatrixWorld()
    for (const p of points) {
      const expected=original.project(p)
      expected.x+=pan?.x??0
      expected.y+=pan?.y??0
      assert.ok(project(p).distanceTo(expected)<1e-6)
      const {x,y}=p.clone().project(camera)
      assert.ok(Math.abs((1+x)*shot.width/2-expected.x)<1e-6)
      assert.ok(Math.abs((1-y)*shot.height/2-expected.y)<1e-6)
    }
  }
})

test('the near rim swaps sides when viewing the two caps from behind',()=>{
  const parts=geometry(straight(2))
  const shot={origin:hinge(parts,1).pivot,width:600,height:400,distance:40,scale:140}
  for (const side of [1,-1]) {
    for (const tilt of [-.5,.5]) {
      const camera=projection({...shot,view:[1,0,0,0,side,tilt]})
      const {corners:[a,b,c,d],visible}=seamOutline(parts,1,camera)
      const near=side===1 ? [a,b] : [c,d]
      const end=tilt<0 ? [d,a] : [b,c]
      assert.equal(visible.length,2)
      for (const [p,q] of [near,end]) assert.ok(visible.some(([x,y])=>x.equals(p) && y.equals(q)))
    }
  }
})

test('at 45 degrees the turning square hides only the middle of the front edge',()=>{
  const parts=geometry(straight(2))
  const origin=hinge(parts,1).pivot
  const camera=projection({view:[1,0,0,0,1,-.5],origin,width:600,height:400,distance:40,scale:140,pan:{x:41,y:-52}})
  const {corners}=seamOutline(parts,1,camera)
  const turning=rotated(parts,[1,1],.5)
  const folded=seamOutline(turning,1,camera)
  assert.deepEqual(folded.corners,corners)
  const [[left,start],[end,right]]=folded.visible
  assert.deepEqual([left,right],corners.slice(0,2))
  // Intersect the rotated square |x| + |z| = sqrt(1/2) with z = 1/2.
  const half=Math.SQRT1_2-.5
  assert.ok(start.distanceTo(camera.project(new V(-half,.5,.5)))<.001)
  assert.ok(end.distanceTo(camera.project(new V(half,.5,.5)))<.001)
})

test('a side view through the open joint shows the rim on either side of the axle',()=>{
  const parts=geometry(straight(2)), origin=hinge(parts,1).pivot
  parts[1].center.y+=.2
  const camera=projection({view:[1,0,0,0,1,-.1],origin,width:600,height:400,scale:140,distance:40})
  const {corners:[,,c,d],visible}=seamOutline(parts,1,camera)
  const back=visible.filter(([a,b])=>a.y===c.y && b.y===d.y)
  assert.equal(back.length,2)
  assert.ok(back[0][0].equals(c) && back[1][1].equals(d))
  assert.ok(back[1][0].x<300 && back[0][1].x>300)
})

test('both half-turns hide the tail, then the middle, then the arrowhead as the piece turns',()=>{
  const parts=geometry(straight()), origin=hinge(parts,5).pivot
  const distance=cameraDistance(parts.flatMap(vertices))
  for (const turns of [-2,2] as const) {
    const move=[5,turns] as const
    const camera=projection({view:turnView(parts,move),origin,width:1093,height:433,scale:83,distance,pan:{x:-32,y:18}})
    const at=(t:number)=>turnArrow(parts,move,t,15,camera,surfaces(rotated(parts,move,t),camera.normal,5,camera.eye))
    const start=at(0), mid=at(.5).arc, partial=at(.7).head, end=at(1)
    assert.ok(!start.arc.visible[0][0].equals(start.arc.points[0]))
    assert.equal(start.head.visible.length,2)
    assert.ok(mid.visible[0][0].equals(mid.points[0]) && mid.visible.at(-1)![1].equals(mid.points.at(-1)!))
    assert.ok(mid.visible.some(([a],i)=>i>0 && !a.equals(mid.visible[i-1][1])))
    assert.equal(partial.visible.length,2)
    assert.notEqual(partial.visible[0][0].equals(partial.points[0]),partial.visible[1][1].equals(partial.points[2]))
    assert.equal(end.head.visible.length,0)
    assert.ok(!end.arc.visible.at(-1)![1].equals(end.arc.points.at(-1)!))
  }
})

test('the open arc ends at a forward-facing arrowhead of constant screen size',()=>{
  const parts=geometry(straight()), origin=hinge(parts,5).pivot
  for (const turns of [-2,-1,1,2] as const) {
    const move=[5,turns] as const
    for (const scale of [24,130]) {
      const camera=projection({view:turnView(parts,move),origin,width:740,height:440,distance:38,scale})
      const {arc,head}=turnArrow(parts,move,.4,14,camera,[])
      assert.equal(arc.visible.length,arc.points.length-1)
      const [left,tip,right]=head.points
      assert.deepEqual(tip,arc.points.at(-1))
      const forward=tip.clone().sub(arc.points.at(-2)!)
      for (const wing of [left,right]) {
        assert.ok(Math.abs(wing.distanceTo(tip)-14)<1e-6)
        assert.ok(tip.clone().sub(wing).dot(forward)>0)
      }
    }
  }
})
