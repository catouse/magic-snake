import { playable } from '../src/data/catalog.ts'
import { shape } from '../src/model/pair.ts'
import { COLORS, frames, geometry, straight, vertices } from '../src/model/snake.ts'
import { cameraDistance, displayView, faces, framing } from '../src/model/view.ts'
import { COLUMN, GAP, ROW, TILE } from '../src/view/surface.ts'
import { webgl } from '../src/view/webgl.ts'

// Loaded only by scripts/art.ts, never by the app. Draw transparent PNGs
// at higher resolution before resampling once for the offline library.
const canvas=document.createElement('canvas')
const gl=canvas.getContext('webgl2',{alpha:true,antialias:true})
if (!gl) throw new Error('WebGL 2 required to render the gallery')
const painter=webgl(canvas,gl)

export function thumbnail(id:string) {
  const m=playable.find(model=>model.id===id)!
  const parts=shape(frames(m.moves).at(-1)!,m.pair)
  const view=displayView(parts,m.view)
  const points=parts.flatMap(vertices), distance=cameraDistance(points)
  const {width,height,center}=framing(points,view,distance)
  const scale=960/Math.max(width,height)
  painter.draw(parts,{
    view,distance,scale,origin:center,
    width:Math.ceil(width*scale)+8,height:Math.ceil(height*scale)+8
  },0)
  return canvas.toDataURL()
}

// Photograph each face straight on. The two canvas renderers map a tile
// from the first corner towards the second and last corners of each face.
export function texture() {
  const parts=geometry(straight())
  const sheet=document.createElement('canvas')
  sheet.width=COLUMN*3
  sheet.height=ROW*COLORS.length
  const ctx=sheet.getContext('2d')!
  ctx.imageSmoothingQuality='high'
  for (const [i,color] of COLORS.entries()) {
    for (const [col,side] of [0,2,i===0?3:4].entries()) {
      // Only the two ends of the ruler have an exposed, marked cap.
      if (col===2 && i!==0 && i!==COLORS.length-1) continue
      const index=col===2 ? (i===0?0:parts.length-1) : i+COLORS.length
      const {points}=faces(parts[index])[side]
      const [a,b]=points, d=points.at(-1)!
      const r=b.clone().sub(a).normalize(), u=d.clone().sub(a).normalize()
      const height=TILE*d.distanceTo(a)
      painter.draw(parts,{
        view:[r.x,r.y,r.z,u.x,u.y,u.z],origin:b.clone().lerp(d,.5),distance:42,
        width:TILE*2,height:Math.round(height*2),scale:TILE*2
      },0)
      ctx.save()
      ctx.translate(col*COLUMN+GAP,i*ROW+GAP)
      if (side===0) {
        ctx.beginPath()
        ctx.moveTo(0,0);ctx.lineTo(TILE,0);ctx.lineTo(0,TILE);ctx.closePath()
        ctx.clip()
      }
      ctx.fillStyle=color
      ctx.fillRect(0,0,TILE,height)
      ctx.translate(0,height)
      ctx.scale(1,-1)
      ctx.drawImage(canvas,0,0,TILE,height)
      ctx.restore()
    }
  }
  return sheet.toDataURL()
}
