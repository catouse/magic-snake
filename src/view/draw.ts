import { Box2, Vector3 as V } from 'three'
import type { Move, Piece } from '../model/snake.ts'
import { color, hinge, QUARTER } from '../model/snake.ts'
import { basis, faces } from '../model/view.ts'
import type { View } from '../model/view.ts'
import { FIXED_OPACITY, lighting } from './light.ts'
import { surfaces } from './surface.ts'
import type { Face } from './surface.ts'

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
  const pixelsPerUnit=(z:number)=>scale/(1-z/distance)
  const project = (p: V) => {
    delta.subVectors(p,origin)
    const z=delta.dot(b.normal)
    const k=pixelsPerUnit(z)
    return new V(cx+delta.dot(b.right)*k, cy-delta.dot(b.up)*k, z)
  }
  return { ...b, project, eye, pixelsPerUnit }
}

// Crop the verified counting angle in screen space. Moving the camera to
// the centre of the selected stretch can hide a seam behind a nearer fold.
export function countShot(overview:Shot, region:V[], zoom=1):Shot {
  const {width,height}=overview
  const {project}=projection({...overview,scale:1})
  const bounds=new Box2()
  for(const point of region)bounds.expandByPoint(project(point))
  const {min,max}=bounds
  const scale=Math.max(1,Math.min((width-44)/(max.x-min.x),(height-44)/(max.y-min.y),height*.52,178))*zoom
  const x=(width-min.x-max.x)*scale/2, y=(height-min.y-max.y)*scale/2
  return {...overview,scale,pan:{x,y}}
}

// On a broad triangular face, project the dot onto the visible edge of
// the seam. Both picking and the counting cue use this exact point.
export function seamMarker(point:V,part:Piece,camera:ReturnType<typeof projection>){
  const face=new V().crossVectors(part.enter,part.leave)
  const front=face.dot(camera.normal)
  if(Math.abs(front)>.8)point.addScaledVector(face,Math.sign(front)*.5)
  return camera.project(point)
}

export function countHint(hits:V[],covered:Set<number>,start:number,first:number,width:number,height:number){
  const a=hits[start-1],b=hits[first-1]
  if(covered.has(start) || covered.has(first) ||
    [a,b].some(p=>p.x<8 || p.y<8 || p.x>width-8 || p.y>height-8))return
  const gap=Math.hypot(b.x-a.x,b.y-a.y)
  if(gap<3)return
  const dx=(b.x-a.x)/gap,dy=(b.y-a.y)/gap
  // Prefer the first dot itself. In a tight fold, move the whole cue
  // beside the seam, keeping the arrow parallel to the projected fold.
  for(const radius of [0,24,36,48,60]){
    if(!radius && gap<40)continue
    const tail=radius?32:gap-13
    for(let i=0;i<(radius?12:1);i++){
      const angle=i*Math.PI/6
      const along=radius*Math.sin(angle),side=radius*Math.cos(angle)*(dx>=0?-1:1)
      const x=b.x-dy*side+dx*along,y=b.y+dx*side+dy*along
      const tx=x-dx*tail,ty=y-dy*tail
      if(x<14 || x>width-14 || y<14 || y>height-14 || tx<6 || tx>width-6 || ty<6 || ty>height-6)continue
      // Leave the other dots clear of both the number and arrow shaft.
      if(hits.some((p,k)=>{
        if(covered.has(k+1) || (!radius && (p===a || p===b)))return false
        const u=x-p.x,v=y-p.y
        const t=Math.max(16,Math.min(tail,u*dx+v*dy))
        return u*u+v*v<20**2 || (u-dx*t)**2+(v-dy*t)**2<14**2
      }))continue
      return {x,y,dx,dy,tail,offset:!!radius}
    }
  }
}

// Clip the edge a..b to the region behind each drawn face. The face plane
// sets the depth, and each side and the eye form a plane bounding the view.
function hiddenIntervals(a:V, b:V, list:Face[], normal:V, eye?:V) {
  const hidden:[number,number][]=[]
  const side=new V(), ray=new V()
  let lo=0, hi=1
  function clip(n:V, p:V, offset=1e-9) {
    const limit=n.dot(p)+offset
    const x=n.dot(a)-limit, y=n.dot(b)-limit
    if (x>=0 && y>=0) return false
    if (x>=0) lo=Math.max(lo,x/(x-y))
    if (y>=0) hi=Math.min(hi,x/(x-y))
    return lo<hi
  }
  face: for (const {points,normal:n} of list) {
    lo=0;hi=1
    // A face cannot hide its own rim. Adjacent faces share their edges.
    if (!clip(n,points[0],-1e-7)) continue
    let p=points[points.length-1]
    for (const q of points) {
      side.subVectors(q,p).cross(eye ? ray.subVectors(eye,p) : normal)
      if (!clip(side,p)) continue face
      p=q
    }
    if (lo===0 && hi===1) return [[0,1]]
    hidden.push([lo,hi])
  }
  return hidden.sort((x,y)=>x[0]-y[0])
}

function projectPath(path:V[], {project,eye,normal}:ReturnType<typeof projection>, list:Face[], closed=false) {
  const points=path.map(project)
  // Reject distant faces once for the entire arc, before doing exact
  // depth and edge tests on each of its 36 short segments.
  if (points.length>4) {
    const arc=new Box2().setFromPoints(points).expandByScalar(.001)
    const face=new Box2()
    list=list.filter(f=>arc.intersectsBox(face.setFromPoints(f.points.map(project))))
  }
  const visible: [V,V][]=[]
  const count=closed ? path.length : path.length-1
  for (let i=0;i<count;i++) {
    const k=(i+1)%path.length, a=path[i], b=path[k]
    const at=(t:number)=>t===0 ? points[i] : project(a.clone().lerp(b,t))
    let start=0
    for (const [lo,hi] of hiddenIntervals(a,b,list,normal,eye)) {
      if (lo-start>1e-6) visible.push([at(start),at(lo)])
      start=Math.max(start,hi)
    }
    if (1-start>1e-6) visible.push([at(start),points[k]])
  }
  return {points,visible}
}

// The fixed cap stays in place even when the other cap twists or slides.
export function seamOutline(parts:Piece[], joint:number, camera:ReturnType<typeof projection>,
  list=surfaces(parts,camera.normal,joint,camera.eye)) {
  const {points,visible}=projectPath(faces(parts[joint-1])[4].points,camera,list,true)
  return {corners:points,visible}
}

export function turnArrow(parts:Piece[], [joint,turns]:Move, amount:number, size:number,
  camera:ReturnType<typeof projection>, list:Face[]) {
  const {pivot,axis}=hinge(parts,joint)
  const center=pivot.add(axis)
  const point=(t:number)=>center.clone().addScaledVector(
    parts[joint].leave.clone().applyAxisAngle(axis,turns*QUARTER*t),1.18)
  const end=amount*.4+.6, start=end-.9/Math.abs(turns)
  const path=Array.from({length:37},(_,k)=>point(start+(end-start)*k/36))
  const arc=projectPath(path,camera,list)
  // Keep both wings in a camera-facing plane at the tip's depth. Their size
  // and direction on screen stay the same even when only one is covered.
  const tip=path.at(-1)!, a=arc.points.at(-1)!, last=camera.project(point(end-.045))
  const theta=Math.atan2(a.y-last.y,a.x-last.x)
  const length=size/camera.pixelsPerUnit(a.z)
  const wing=(angle:number)=>tip.clone().addScaledVector(camera.right,-length*Math.cos(angle))
    .addScaledVector(camera.up,length*Math.sin(angle))
  const head=projectPath([wing(theta-.64),tip,wing(theta+.64)],camera,list)
  return {arc,head}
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
  const list=surfaces(parts,normal,joint,eye)
  for (const f of list) {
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
  return list
}

function fallback(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  let reduced=false
  return {
    get reduced(){return reduced},
    draw(parts: Piece[], shot: Shot, j: number, moving:boolean): Face[] | undefined {
      if(moving!==reduced){
        reduced=moving
        canvas.style.filter=canvas.style.maskImage=moving?'none':''
      }
      const ratio = Math.min(moving?1:2, window.devicePixelRatio)
      const w = Math.round(shot.width*ratio), h = Math.round(shot.height*ratio)
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      return snapshot(ctx,parts,shot,j)
    },
    dispose() {}
  }
}

function context(canvas:HTMLCanvasElement){
  return canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})
}
export function softwareRenderer(gl: WebGL2RenderingContext) {
  const info=gl.getExtension('WEBGL_debug_renderer_info')
  return !!info && /SwiftShader|llvmpipe|software rasterizer/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
}

// A WebGL canvas cannot switch to 2D later. Probe once before claiming the
// actual model canvas. Software drivers can report full WebGL support even
// when rendering the face atlas directly is considerably faster.
let accelerated:boolean|undefined
function useWebgl(){
  if(accelerated!==undefined)return accelerated
  const probe=document.createElement('canvas')
  probe.width=probe.height=1
  const gl=context(probe)
  accelerated=!!gl && !softwareRenderer(gl)
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return accelerated
}

// Keep WebGL out of the gallery. The first stage can already show a 2D
// frame while its renderer loads. Later stages reuse the loaded module.
let makeWebgl:typeof import('./webgl.ts').webgl | undefined
export function painter(canvas: HTMLCanvasElement, refresh:()=>void) {
  type Painter = ReturnType<typeof fallback>
  let driver: Painter | undefined
  let disposed=false
  function create(){
    const gl=makeWebgl && context(canvas)
    return gl && makeWebgl ? makeWebgl(canvas,gl) : fallback(canvas)
  }
  if (!useWebgl())driver=fallback(canvas)
  else if (makeWebgl)driver=create()
  else import('./webgl.ts').then(module=>{makeWebgl=module.webgl},()=>{}).then(()=>{
    if(disposed)return
    driver=create()
    refresh()
  })
  return {
    get reduced(){return driver?.reduced},
    get pending(){return !driver},
    draw(parts: Piece[], shot: Shot, j: number, moving:boolean) {
      return driver?.draw(parts,shot,j,moving)
    },
    dispose() {
      disposed=true
      driver?.dispose()
    }
  }
}
