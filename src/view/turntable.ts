import { Quaternion, Vector3 } from 'three'
import type { Model } from '../data/catalog.ts'
import { shape } from '../model/pair.ts'
import { frames, vertices } from '../model/snake.ts'
import { cameraDistance, displayView, framing, orientation, toView } from '../model/view.ts'
import type { Shot } from './draw.ts'

const up=new Vector3(0,1,0)

// Start at the same angle as the gallery portrait. Both rulers of an
// assembly turn together, with the camera orbiting their common centre.
export function turntable(model:Model){
  const parts=shape(frames(model.moves).at(-1)!,model.pair)
  const front=model.personal?model.view:displayView(parts,model.view)
  const start=orientation(front)
  const points=parts.flatMap(vertices)
  const distance=cameraDistance(points)
  const initial=framing(points,front,distance)
  function shot(angle:number,width:number,height:number):Shot{
    const view=toView(start.clone().multiply(new Quaternion().setFromAxisAngle(up,-angle)))
    const box=framing(points,view,distance)
    // Pull back only if necessary. A thin model should not balloon when
    // seen edge-on, even on a tall phone screen.
    const scale=.99*Math.min(width/Math.max(initial.width,box.width),height/Math.max(initial.height,box.height))
    return {view,origin:box.center,distance,scale,width,height}
  }
  return {parts,shot}
}
