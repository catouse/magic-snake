import { Vector3 as V } from 'three'
import type { Piece } from '../model/snake.ts'
import { color } from '../model/snake.ts'
import { basis } from '../model/view.ts'
import type { View } from '../model/view.ts'
import { surfaces } from './surface.ts'
import type { Face } from './surface.ts'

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

function flat(ctx: CanvasRenderingContext2D, faces: Face[], project: (p: V) => V, ratio: number) {
  const art = atlas()
  ctx.resetTransform()
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height)
  for (const f of faces) {
    const pts = f.points.map(project)
    const [a, b] = pts, d = pts.at(-1)!
    ctx.save()
    ctx.scale(ratio,ratio)
    ctx.transform((b.x-a.x)/f.w,(b.y-a.y)/f.w,(d.x-a.x)/f.h,(d.y-a.y)/f.h,a.x,a.y)
    ctx.beginPath()
    ctx.moveTo(0,0); ctx.lineTo(f.w,0)
    if (!f.tri) ctx.lineTo(f.w,f.h)
    ctx.lineTo(0,f.h); ctx.closePath()
    ctx.fillStyle = color(f.i)
    ctx.fill()
    ctx.clip()
    if (art.naturalWidth && !f.inner) ctx.drawImage(art,f.sx,f.sy,f.w,f.h,0,0,f.w,f.h)
    ctx.fillStyle = f.shade > 1 ? '#fff' : '#000'
    ctx.globalAlpha = Math.abs(1-f.shade)
    ctx.fill()
    ctx.restore()
  }
}

export function snapshot(ctx: CanvasRenderingContext2D, parts: Piece[], shot: Shot) {
  const { right, up, normal, project } = projection(shot)
  flat(ctx,surfaces(parts,right,up,normal),project,ctx.canvas.width/shot.width)
}

function fallback(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  return {
    draw(parts: Piece[], shot: Shot, j: number) {
      const { right, up, normal, project } = projection(shot)
      const ratio = Math.min(2, window.devicePixelRatio)
      const w = Math.round(shot.width*ratio), h = Math.round(shot.height*ratio)
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      flat(ctx,surfaces(parts,right,up,normal,j),project,ratio)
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
