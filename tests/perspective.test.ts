import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Quaternion, Vector3 as V } from 'three'
import { playable } from '../src/data/catalog.ts'
import { shape } from '../src/model/pair.ts'
import { frames, geometry, straight, vertices } from '../src/model/snake.ts'
import { cameraDistance, displayView, framing, orientation, START_VIEW, toView } from '../src/model/view.ts'
import { projection } from '../src/view/draw.ts'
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
