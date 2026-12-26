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
  scale: number
  width: number
  height: number
}

export function projection(shot: Shot) {
  const b = basis(shot.view)
  const { scale, origin, width, height } = shot
  const dx = width/2 - origin.dot(b.right)*scale
  const dy = height/2 + origin.dot(b.up)*scale
  const project = (p: V) => new V(dx+p.dot(b.right)*scale, dy-p.dot(b.up)*scale, p.dot(b.normal))
  return { ...b, project }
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
  const { right, up, normal, project } = projection(shot)
  const { opacity, shade } = lighting(parts,right,up,normal,joint)
  const ratio = ctx.canvas.width/shot.width
  ctx.resetTransform()
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height)
  for (const f of surfaces(parts,normal,joint)) {
    const pts = f.points.map(project)
    const [a, b] = pts, d = pts.at(-1)!
    ctx.save()
    ctx.scale(ratio,ratio)
    ctx.transform((b.x-a.x)/f.w,(b.y-a.y)/f.w,(d.x-a.x)/f.h,(d.y-a.y)/f.h,a.x,a.y)
    ctx.beginPath()
    ctx.moveTo(0,0); ctx.lineTo(f.w,0)
    if (!f.tri) ctx.lineTo(f.w,f.h)
    ctx.lineTo(0,f.h); ctx.closePath()
    ctx.clip()
    ctx.globalAlpha = opacity[f.i]
    // Replace the clipped area to avoid showing seams from a hidden layer.
    // Only the translucent pieces covering the working joint blend over it.
    if (opacity[f.i]>=FIXED_OPACITY) ctx.globalCompositeOperation='copy'
    if (art.naturalWidth && !f.inner) ctx.drawImage(art,f.sx,f.sy,f.w,f.h,0,0,f.w,f.h)
    else {
      ctx.fillStyle = color(f.i)
      ctx.fill()
    }
    const value=shade(f)
    ctx.globalCompositeOperation='source-over'
    ctx.fillStyle = value > 1 ? '#fff' : '#071530'
    ctx.globalAlpha *= Math.abs(1-value)
    ctx.fill()
    ctx.restore()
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
