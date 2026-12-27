import {
  Color, CylinderGeometry, DataTexture, DepthTexture, InstancedBufferAttribute, InstancedMesh,
  LessEqualCompare, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial,
  PerspectiveCamera, RepeatWrapping, Scene, ShaderMaterial, SRGBColorSpace, Texture,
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
  const axle=new Mesh(new CylinderGeometry(.19,.19,1,16),new MeshBasicMaterial({color:0xc9d6d1}))
  const axis=new V(0,1,0)
  scene.add(mesh,axle)
  let probe=0, samples=0, slow=0, limit=2
  return {
    draw(parts: Piece[], shot: Shot, j: number) {
      if (gl.isContextLost()) return
      const { width, height } = shot
      // The time until the next frame includes the cost of a slow GPU
      // without counting pauses between finger movements.
      if (limit>1 && !probe) {
        const start=performance.now()
        probe=requestAnimationFrame(()=>{
          probe=0
          const interval=performance.now()-start
          if (interval<5 || interval>1000) return
          if (interval>35) slow++
          if (slow>=3) limit=1
          if (++samples===10) samples=slow=0
        })
      }
      // On slower devices the baked shell needs only eight triangles.
      // The separate overlay keeps its full resolution.
      if (limit===1 && mesh.material===material && atlas().naturalWidth) {
        canvas.style.filter='none'
        texture.image=atlas()
        texture.needsUpdate=true
        const compact=prismGeometry(true)
        for (const key of ['dye','flags','frontLight','backLight','plateLight']) {
          compact.setAttribute(key,geometry.getAttribute(key))
        }
        mesh.geometry=compact
        mesh.material=baked
      }
      const ratio = Math.min(limit,window.devicePixelRatio, Math.sqrt(2600000 / (width*height)))
      const w = Math.round(width*ratio), h = Math.round(height*ratio)
      if (canvas.width !== w || canvas.height !== h) renderer.setSize(w,h,false)
      const { right, up, normal, eye, focal } = setCamera(camera,shot)
      // Write the working pieces first so that a faded blocker can reveal
      // the active hinge. Other pieces are drawn nearest first.
      const { visibility, exposure, working, depths }=lighting(parts,right,up,normal,j,eye)
      const order=parts.map((_,i)=>i).sort((a,b)=>Number(working(b))-Number(working(a)) || depths[b]-depths[a])
      mesh.count=parts.length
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
      if (mesh.geometry!==geometry) mesh.geometry.dispose()
      geometry.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
}
