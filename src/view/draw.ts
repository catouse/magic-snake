import { Vector3 as V } from 'three'
import type { Piece } from '../model/snake.ts'
import { color } from '../model/snake.ts'
import { basis } from '../model/view.ts'
import type { View } from '../model/view.ts'
import { FIXED_OPACITY, lighting } from './light.ts'
import { surfaces } from './surface.ts'

export interface Shot {
  view: View
  origin: V
  distance: number
  scale: number
  width: number
  height: number
  pan?: {x:number,y:number}
}

export function projection(shot: Shot) {
  const b = basis(shot.view)
  const { scale, origin, distance, width, height } = shot
  const cx=width/2+(shot.pan?.x??0), cy=height/2+(shot.pan?.y??0)
  const eye=Number.isFinite(distance) ? origin.clone().addScaledVector(b.normal,distance) : undefined
  const delta=new V()
  const project = (p: V) => {
    delta.subVectors(p,origin)
    const z=delta.dot(b.normal)
    const k=scale/(1-z/distance)
    return new V(cx+delta.dot(b.right)*k, cy-delta.dot(b.up)*k, z)
  }
  return { ...b, project, eye }
}

let artwork: HTMLImageElement
export function atlas() {
  if (!artwork) {
    artwork = new Image()
    artwork.src = './plastic.webp'
  }
  return artwork
}

export function snapshot(ctx: CanvasRenderingContext2D, parts: Piece[], shot: Shot, joint=0) {
  const art = atlas()
  const { right, up, normal, project, eye } = projection(shot)
  const { opacity, shade } = lighting(parts,right,up,normal,joint,eye)
  const ratio = ctx.canvas.width/shot.width
  ctx.resetTransform()
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height)
  for (const f of surfaces(parts,normal,joint,eye)) {
    const pts = f.points.map(project)
    const value=shade(f)
    // A projected rectangle is no longer a parallelogram. Map both
    // triangles to their actual corners on the 2D fallback canvas.
    const split=eye && !f.tri && art.naturalWidth && !f.inner
    const replace=opacity[f.i]>=FIXED_OPACITY
    for (let i=0;i<(split?2:1);i++) {
      const a=pts[i?2:0], b=pts[i?3:1], d=i?pts[1]:pts.at(-1)!
      ctx.save()
      ctx.scale(ratio,ratio)
      // Underpaint the shared diagonal to avoid a hairline where the two
      // antialiased clips meet. Translucent blockers must only blend once.
      ctx.beginPath()
      ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y)
      if (!f.tri && !i && (!split || replace)) ctx.lineTo(pts[2].x,pts[2].y)
      ctx.lineTo(d.x,d.y);ctx.closePath()
      ctx.clip()
      ctx.globalAlpha = opacity[f.i]
      // Only the pieces covering the working joint blend over it.
      if (replace) ctx.globalCompositeOperation='copy'
      if (art.naturalWidth && !f.inner) {
        ctx.transform((b.x-a.x)/f.w,(b.y-a.y)/f.w,(d.x-a.x)/f.h,(d.y-a.y)/f.h,a.x,a.y)
        if (i) {ctx.translate(f.w,f.h);ctx.scale(-1,-1)}
        ctx.drawImage(art,f.sx,f.sy,f.w,f.h,0,0,f.w,f.h)
      } else {
        ctx.fillStyle = color(f.i)
        ctx.fill()
      }
      ctx.globalCompositeOperation='source-over'
      ctx.fillStyle = value > 1 ? '#fff' : '#071530'
      ctx.globalAlpha *= Math.abs(1-value)
      ctx.fill()
      ctx.restore()
    }
  }
}

function fallback(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  return {
    draw(parts: Piece[], shot: Shot, j: number) {
      const ratio = Math.min(2, window.devicePixelRatio)
      const w = Math.round(shot.width*ratio), h = Math.round(shot.height*ratio)
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      snapshot(ctx,parts,shot,j)
    },
    dispose() {}
  }
}

// Keep the WebGL code out of the gallery. Each stage owns its context and
// draws only the newest frame if a drag or a turn began during loading.
export function painter(canvas: HTMLCanvasElement) {
  type Painter = ReturnType<typeof fallback>
  let driver: Painter | undefined
  let pending: Parameters<Painter['draw']> | undefined
  let disposed=false
  function ready(p: Painter) {
    driver=p
    if (pending) p.draw(...pending)
    pending=undefined
  }
  if (typeof WebGL2RenderingContext==='undefined') ready(fallback(canvas))
  else import('./webgl.ts').then(({webgl})=>{
    if (disposed) return
    const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})
    ready(gl?webgl(canvas,gl):fallback(canvas))
  },()=>{
    if (!disposed) ready(fallback(canvas))
  })
  return {
    draw(parts: Piece[], shot: Shot, j: number) {
      if (driver) driver.draw(parts,shot,j)
      else pending=[parts,shot,j]
    },
    dispose() {
      disposed=true
      pending=undefined
      driver?.dispose()
    }
  }
}
