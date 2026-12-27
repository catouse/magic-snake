import {
  Color, CylinderGeometry, DataTexture, DepthTexture, Frustum, InstancedBufferAttribute, InstancedMesh,
  LessEqualCompare, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial,
  PerspectiveCamera, RepeatWrapping, Scene, ShaderMaterial, Sphere, SRGBColorSpace, Texture,
  Vector2, Vector3 as V, Vector4, WebGLRenderer, WebGLRenderTarget
} from 'three'
import type { Piece } from '../model/snake.ts'
import { COLORS, COUNT, SHORT_COUNT, vertices } from '../model/snake.ts'
import { basis } from '../model/view.ts'
import { surfaces, ROW, COLUMN, GAP, TILE } from './surface.ts'
import { KEY_LIGHT, lighting } from './light.ts'
import { atlas, type Shot } from './draw.ts'
import { prismGeometry, prismMatrix } from './prism.ts'
import { vertexShader, fragmentShader, undercoat, bakedShader } from './acrylic.ts'

const pigments=COLORS.map(hex=>new Color(hex))

// Keep the full shader for ordinary missed frames. A lower display refresh
// rate alone (e.g. a steady 30 Hz) must not switch the toy to the flat atlas.
export class MotionBudget {
  readonly still:number
  scale:number
  baked:boolean
  private samples=0
  private late=0
  private stalled=0
  private smooth=0

  constructor(software=false) {
    this.still=this.scale=software ? 1 : 2
    this.baked=software
  }

  sample(ms:number) {
    if (ms<5 || ms>750) return
    if (this.still===2 && this.scale<2) this.smooth=ms<=22 ? this.smooth+1 : 0
    if (this.scale<1) return
    if (ms>(this.scale===2 ? 24 : 35)) this.late++
    if (ms>80) this.stalled++
    this.samples++
    if (this.late>=3 || this.stalled>=2) {
      // Even two large stalls only reduce the pixel count. Require fresh
      // evidence at 1x before replacing live transmission with a texture.
      if (this.baked) this.scale=.75
      else if (this.scale===1) this.baked=true
      else this.scale=this.stalled>=2 ? 1 : this.scale-.5
    } else if (this.samples<10) return
    this.samples=this.late=this.stalled=0
  }

  // After a sustained smooth run, try more detail on the next gesture
  // or fold. Never raise the GPU load midway through the current one.
  settle() {
    if (this.smooth<60) return
    this.scale=this.baked ? 1 : this.scale+.5
    this.baked=false
    this.samples=this.late=this.stalled=this.smooth=0
  }
}

// Filter the mould grain in object space. Without mipmaps the tiny highlights
// would sparkle on every frame of a slow turn.
function grain() {
  const bytes=new Uint8Array(128*128*4)
  let seed=739
  for (let i=0;i<bytes.length;i++) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    bytes[i]=seed>>>24
  }
  const noise=new DataTexture(bytes,128,128)
  noise.wrapS=noise.wrapT=RepeatWrapping
  noise.generateMipmaps=true
  noise.magFilter=LinearFilter
  noise.minFilter=LinearMipmapLinearFilter
  noise.needsUpdate=true
  return noise
}

// Match the pixel scale of the control overlay on the plane through the
// origin. Keep the actual vertices in 3D so depth and UVs interpolate correctly.
export function setCamera(camera: PerspectiveCamera, shot: Shot) {
  const {right,up,normal}=basis(shot.view)
  camera.position.copy(shot.origin).addScaledVector(normal,shot.distance)
  camera.quaternion.setFromRotationMatrix(camera.matrix.makeBasis(right,up,normal))
  const {width,height,pan}=shot
  const focal=shot.scale*shot.distance
  camera.fov=2*Math.atan(height/(2*focal))*180/Math.PI
  // Move the frame, not the eye. Near and far pieces follow the fingers equally.
  camera.setViewOffset(width,height,-(pan?.x??0),-(pan?.y??0),width,height)
  return {right,up,normal,eye:camera.position,focal}
}

export function webgl(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
  const renderer = new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
  const scene = new Scene()
  const camera = new PerspectiveCamera(45,1,1,250)
  const noise=grain()
  const geometry=prismGeometry()
  const capacity=COUNT+SHORT_COUNT
  const attribute=(name:string)=>{
    const buffer=new InstancedBufferAttribute(new Float32Array(capacity*4),4)
    geometry.setAttribute(name,buffer)
    return buffer
  }
  const dye=attribute('dye'), flags=attribute('flags')
  const front=attribute('frontLight'), back=attribute('backLight'), plate=attribute('plateLight')
  const depth = new DepthTexture(1,1)
  depth.minFilter = depth.magFilter = LinearFilter
  depth.compareFunction = LessEqualCompare
  const target = new WebGLRenderTarget(1,1,{depthTexture:depth})
  const shadow = new MeshBasicMaterial({colorWrite:false})
  const behind=new WebGLRenderTarget(1,1,{generateMipmaps:true,minFilter:LinearMipmapLinearFilter})
  const transmit=new ShaderMaterial({
    vertexShader,fragmentShader:undercoat,uniforms:{depthMap:{value:depth}}
  })
  const unit = new Vector2(), viewport = new Vector2()
  const material = new ShaderMaterial({
    vertexShader, fragmentShader, uniforms:{
      grain:{value:noise}, depthMap:{value:depth}, key:{value:KEY_LIGHT}, focal:{value:unit}, viewport:{value:viewport},
      backgroundLight:{value:behind.texture}, offset:{value:0}, depthFactor:{value:camera.far*camera.near/(camera.far-camera.near)}
    },
    transparent:true
  })
  const texture=new Texture()
  texture.colorSpace=SRGBColorSpace
  texture.flipY=false
  const baked=new ShaderMaterial({
    vertexShader,fragmentShader:bakedShader,defines:{BAKED:1},transparent:true,uniforms:{
      atlas:{value:texture},grid:{value:new Vector4(COLUMN,ROW,GAP,TILE)},key:{value:KEY_LIGHT}
    }
  })
  const mesh=new InstancedMesh(geometry,material,capacity)
  mesh.frustumCulled=false
  const matrix=new Matrix4()
  const frustum=new Frustum()
  // Every corner is half a unit from the centre on each local cube axis.
  const bounds=new Sphere(new V(),Math.sqrt(.75))
  const axle=new Mesh(new CylinderGeometry(.19,.19,1,16),new MeshBasicMaterial({color:0xc9d6d1}))
  const axis=new V(0,1,0)
  scene.add(mesh,axle)
  // A CPU rasterizer can spend hundreds of milliseconds on a single
  // full-size frame. Avoid that first stalled drag. All GPUs (and unknown
  // renderers) start at full quality and follow measured frame times.
  const info=gl.getExtension('WEBGL_debug_renderer_info')
  const software=!!info && /SwiftShader|llvmpipe|software rasterizer/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
  const budget=new MotionBudget(software)
  let probe=0, reduced=false
  let compact:ReturnType<typeof prismGeometry>|undefined
  return {
    get reduced(){return reduced},
    draw(parts: Piece[], shot: Shot, j: number, moving=false) {
      if (gl.isContextLost()) return
      const { width, height } = shot
      // The time until the next frame includes the cost of a slow GPU
      // without counting pauses between finger movements.
      if (!moving) {
        if (probe) {cancelAnimationFrame(probe);probe=0}
        if (reduced) budget.settle()
      } else if (!probe && (!software || budget.scale>=1)) {
        const start=performance.now()
        probe=requestAnimationFrame(()=>{
          probe=0
          if (!document.hidden) budget.sample(performance.now()-start)
        })
      }
      // On slower devices the baked shell needs only eight triangles.
      // The separate overlay keeps its full resolution.
      if (moving && budget.baked && !compact && atlas().naturalWidth) {
        compact=prismGeometry(true)
        texture.image=atlas()
        texture.needsUpdate=true
        for (const key of ['dye','flags','frontLight','backLight','plateLight']) {
          compact.setAttribute(key,geometry.getAttribute(key))
        }
      }
      if (moving && budget.baked && compact && mesh.material===material) {
        canvas.style.filter='none'
        mesh.geometry=compact
        mesh.material=baked
      } else if (!moving && mesh.material===baked) {
        canvas.style.filter=''
        mesh.geometry=geometry
        mesh.material=material
      }
      // Returning to a held pose must always give the same detail, even
      // when the motion budget has changed since the first frame.
      const still=Math.min(budget.still,window.devicePixelRatio,Math.sqrt(2600000 / (width*height)))
      const ratio=moving ? Math.min(still,budget.scale) : still
      reduced=mesh.material===baked || ratio<still
      const w = Math.round(width*ratio), h = Math.round(height*ratio)
      if (canvas.width !== w || canvas.height !== h) renderer.setSize(w,h,false)
      const { right, up, normal, eye, focal } = setCamera(camera,shot)
      // Write the working pieces first so that a faded blocker can reveal
      // the active hinge. Other pieces are drawn nearest first.
      const { visibility, exposure, working, depths }=lighting(parts,right,up,normal,j,eye)
      // Keep off-screen neighbours in the lighting calculation. Only upload
      // instances that can reach a pixel of the panned, zoomed view.
      camera.updateMatrixWorld()
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      const order:number[]=[]
      for (let i=0;i<parts.length;i++) {
        bounds.center.copy(parts[i].center)
        if (frustum.intersectsSphere(bounds)) order.push(i)
      }
      order.sort((a,b)=>Number(working(b))-Number(working(a)) || depths[b]-depths[a])
      mesh.count=order.length
      order.forEach((i,k)=>{
        const p=parts[i], c=pigments[i%pigments.length]
        mesh.setMatrixAt(k,prismMatrix(p,matrix))
        dye.setXYZW(k,c.r,c.g,c.b,i)
        const first=i===0 || i===COUNT, last=i+1===parts.length || i+1===COUNT
        flags.setXYZW(k,visibility[i],Number(first),Number(last),Number(i<j-1))
        const v=vertices(p)
        const n=new V().crossVectors(p.enter,p.leave)
        const e=(index:number)=>exposure(i,v[index],n)
        front.setXYZW(k,e(0),e(1),e(2),exposure(i,p.center,p.leave))
        n.negate()
        back.setXYZW(k,e(3),e(4),e(5),exposure(i,p.center,p.enter.clone().negate()))
        n.subVectors(p.enter,p.leave).normalize()
        plate.setXYZW(k,e(1),e(2),e(4),e(5))
      })
      for (const a of [mesh.instanceMatrix,dye,flags,front,back,plate]) a.needsUpdate=true
      // A little of the connector is exposed when a return fold needs play.
      axle.visible=false
      if (j) {
        const a=parts[j-1], b=parts[j]
        const length=b.center.distanceTo(a.center)-1
        if (length>1e-6) {
          axle.visible=true
          axle.position.lerpVectors(a.center,b.center,.5)
          axle.scale.y=length+.02
          axle.quaternion.setFromUnitVectors(axis,a.leave)
        }
      }
      // Reuse the contact shadow depth to find the colour immediately
      // behind the nearest shell. The mip chain diffuses that second layer.
      if (mesh.material===material) {
        // Keep the blur levels even. Halving an odd-sized image can
        // drop the thin seam behind a shell as it crosses the image centre.
        const density=Math.min(1,768/Math.max(width,height))
        const size=(n:number)=>Math.max(128,Math.round(n*density/128)*128)
        target.setSize(size(width),size(height))
        unit.set(focal/width,focal/height)
        viewport.set(w,h)
        material.uniforms.offset.value=1.6/(density*focal)
        scene.overrideMaterial=shadow
        renderer.setRenderTarget(target)
        renderer.render(scene,camera)
        behind.setSize(target.width,target.height)
        scene.overrideMaterial=transmit
        const showAxle=axle.visible
        axle.visible=false
        renderer.setRenderTarget(behind)
        renderer.render(scene,camera)
        axle.visible=showAxle
        renderer.setRenderTarget(null)
        scene.overrideMaterial=null
      }
      renderer.render(scene,camera)
      if (j) return surfaces(parts,normal,j,eye)
    },
    dispose() {
      cancelAnimationFrame(probe)
      noise.dispose()
      axle.geometry.dispose()
      axle.material.dispose()
      mesh.dispose()
      shadow.dispose()
      target.dispose()
      transmit.dispose()
      behind.dispose()
      texture.dispose()
      baked.dispose()
      material.dispose()
      compact?.dispose()
      geometry.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
}
