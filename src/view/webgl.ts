import {
  BufferAttribute, BufferGeometry, DoubleSide, MeshBasicMaterial, Mesh,
  OrthographicCamera, Scene, SRGBColorSpace, Texture, WebGLRenderer
} from 'three'
import type { Piece } from '../model/snake.ts'
import { COUNT, SHORT_COUNT } from '../model/snake.ts'
import { surfaces } from './surface.ts'
import { atlas, projection } from './draw.ts'
import type { Shot } from './draw.ts'

export function webgl(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
  const renderer = new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
  const scene = new Scene()
  const camera = new OrthographicCamera(0,1,1,0,.1,250)
  camera.position.z = 100
  const art = atlas()
  const map = new Texture(art)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = Math.min(4,renderer.capabilities.getMaxAnisotropy())
  map.flipY = false
  const geometry = new BufferGeometry()
  // At most one triangle and two rectangular faces point at the camera.
  // Six vertices per face also leaves room for the exposed axle on a turn.
  const capacity = (COUNT+SHORT_COUNT)*3*6
  const position = new BufferAttribute(new Float32Array(capacity*3),3)
  const uv = new BufferAttribute(new Float32Array(capacity*2),2)
  const tint = new BufferAttribute(new Float32Array(capacity*3),3)
  geometry.setAttribute('position',position)
  geometry.setAttribute('uv',uv)
  geometry.setAttribute('color',tint)
  const material = new MeshBasicMaterial({ map, vertexColors: true, side: DoubleSide })
  const mesh = new Mesh(geometry,material)
  mesh.frustumCulled = false
  scene.add(mesh)
  let last=0, samples=0, slow=0, limit=2
  return {
    draw(parts: Piece[], shot: Shot, j: number) {
      if (!art.naturalWidth || gl.isContextLost()) return
      if (!map.version) map.needsUpdate = true
      const { width, height } = shot
      // On a slow renderer, trim only the model's pixel budget. The arrows,
      // seams and grip label live on a separate, full-resolution canvas.
      if (limit>1) {
        const now=performance.now(), interval=now-last
        last=now
        if (interval>180) samples=slow=0
        else if (interval>5) {
          if (interval>35) slow++
          if (++samples===10) {
            if (slow>=3) {limit=1;canvas.style.filter='none'}
            samples=slow=0
          }
        }
      }
      const ratio = Math.min(limit,window.devicePixelRatio, Math.sqrt(2600000 / (width*height)))
      const w = Math.round(width*ratio), h = Math.round(height*ratio)
      if (canvas.width !== w || canvas.height !== h) renderer.setSize(w,h,false)
      const { right, up, normal, project } = projection(shot)
      const list = surfaces(parts,right,up,normal,j)
      let cursor = 0
      for (const f of list) {
        const pts=f.points.map(project)
        const brightness = Math.pow(f.inner ? .75 : f.shade,2.2)
        for (const index of f.tri ? [0,1,2] : [0,1,2,0,2,3]) {
          const p = pts[index]
          position.setXYZ(cursor,p.x/width,1-p.y/height,p.z)
          tint.setXYZ(cursor,brightness,brightness,brightness)
          const dx = index === 1 || index === 2 && !f.tri ? f.w : 0
          const dy = index >= 2 ? f.h : 0
          uv.setXY(cursor,(f.sx+(f.inner?60:dx))/art.width,(f.sy+(f.inner?60:dy))/art.height)
          cursor++
        }
      }
      position.needsUpdate = uv.needsUpdate = tint.needsUpdate = true
      geometry.setDrawRange(0,cursor)
      renderer.render(scene,camera)
    },
    dispose() {
      map.dispose()
      material.dispose()
      geometry.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
}
