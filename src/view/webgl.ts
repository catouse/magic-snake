import {
  BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, ShaderMaterial, Vector2, Vector3,
  DepthTexture, LessEqualCompare, LinearFilter, PerspectiveCamera, Scene, SRGBColorSpace, Texture, WebGLRenderer, WebGLRenderTarget
} from 'three'
import type { Piece } from '../model/snake.ts'
import { COUNT, SHORT_COUNT } from '../model/snake.ts'
import { basis } from '../model/view.ts'
import { surfaces, TILE } from './surface.ts'
import { KEY_LIGHT, lighting } from './light.ts'
import { atlas } from './draw.ts'
import type { Shot } from './draw.ts'

// Each face carries its own tangent frame in screen space. Round the normals
// near the moulded rim without changing where two hinges actually meet.
const vertexShader = `
  attribute vec3 across, panel;
  attribute vec2 finish;
  varying vec3 N, U, V, local, viewPoint;
  varying vec2 texel, surface;
  void main() {
    N = normalMatrix * normal;
    U = normalMatrix * across;
    V = cross(N,U);
    local = panel;
    texel = uv;
    surface = finish;
    vec4 p = modelViewMatrix * vec4(position,1.);
    viewPoint = p.xyz;
    gl_Position = projectionMatrix * p;
  }
`
const fragmentShader = `
  uniform sampler2D plastic;
  uniform sampler2DShadow depthMap;
  uniform vec3 key;
  uniform vec2 focal, tile, viewport;
  uniform float offset, depthFactor;
  varying vec3 N, U, V, local, viewPoint;
  varying vec2 texel, surface;
  vec2 screen, unit;
  float bias, zUnit, facing;
  // Test nearby pixels against the plane of the receiver. A continuous
  // slope should not cast a shadow on itself.
  float occlusion(vec2 d) {
    float lift = max(.055,(bias-dot(d,N.xy))/facing);
    return 1.-texture(depthMap,vec3(screen+d*unit,gl_FragCoord.z-lift*zUnit));
  }
  float contactShadow() {
    if (offset==0.) return 0.;
    // Pixel scale and the depth-buffer slope both vary with eye distance.
    float inv = gl_FragCoord.w;
    unit = focal*inv;
    screen = gl_FragCoord.xy/viewport;
    zUnit = depthFactor*inv*inv;
    bias = offset/inv;
    facing = max(.1,-dot(N,viewPoint)*inv);
    // A working piece behind a translucent fold must stay legible.
    float visible = texture(depthMap,vec3(screen,gl_FragCoord.z-bias*zUnit));
    float blocked = occlusion(vec2(-.05,.08))+occlusion(vec2(-.11,.04))
                  + occlusion(vec2(-.07,.17))+occlusion(vec2(-.18,.14))
                  + occlusion(vec2(.014,.11))+occlusion(vec2(-.04,-.03))
                  + occlusion(vec2(.04,-.01))+occlusion(vec2(-.095,.25));
    return .097*visible*blocked;
  }
  float corner(float a,float b) {
    float h = max(0.,.075-abs(a-b));
    return min(a,b)-h*h/.3;
  }
  void main() {
    vec3 n = N;
    vec3 eye = normalize(-viewPoint);
    vec2 sampleUV = texel;
    float rim = 0.;
    float cut = 1.;
    if (local.z != 0.) {
      vec2 p = local.xy;
      vec2 farEdge = vec2(1.,abs(local.z))-p;
      float width = .044;
      float dist = corner(p.x,p.y);
      vec2 bend = smoothstep(vec2(0.),vec2(width),p)-1.;
      if (local.z < 0.) {
        float diagonal = (1.-p.x-p.y)*.707107;
        bend += .707107*(1.-smoothstep(0.,width,diagonal));
        dist = corner(dist,diagonal);
      } else {
        bend += 1.-smoothstep(vec2(0.),vec2(width),farEdge);
        dist = corner(dist,corner(farEdge.x,farEdge.y));
      }
      cut = smoothstep(-.007,.002,dist);
      rim = min(1.,length(bend));
      n = normalize(n + 1.25*(bend.x*U+bend.y*V));
      // The pins sit inside the translucent shell, behind the solid rim.
      if (local.z>1.) {
        vec2 slope = vec2(dot(eye,U),dot(eye,V));
        sampleUV -= tile*.09*slope*smoothstep(.095,.32,dist);
      }
    }
    float diffuse = max(0.,dot(n,key));
    vec3 sky = vec3(.345,.39,.46) + .14*max(n.y,0.) + .18*max(n.z,0.);
    vec3 lamp = sky + vec3(1.12,1.06,.98)*diffuse;
    vec3 base = texture2D(plastic, sampleUV).rgb;
    vec3 body = base * lamp * surface.x;
    vec3 r = reflect(-eye,n);
    float gloss = pow(max(0.,dot(r,key)),7.);
    float edge = pow(max(0.,1.-abs(dot(n,eye))),3.);
    float strip = 1.-smoothstep(.015,.24,abs(r.y-.26*r.x-.55));
    vec3 shine = vec3(.94,.97,1.) * (.22*gloss + .13*edge + .55*rim*diffuse + strip*(.085+rim*.3));
    gl_FragColor = vec4((body+shine*surface.x)*(1.-contactShadow()), cut*min(1.,surface.y*(1.+rim*.15)));
    #include <colorspace_fragment>
  }
`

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
  const normals = new BufferAttribute(new Float32Array(capacity*3),3)
  const across = new BufferAttribute(new Float32Array(capacity*3),3)
  const panel = new BufferAttribute(new Float32Array(capacity*3),3)
  const finish = new BufferAttribute(new Float32Array(capacity*2),2)
  geometry.setAttribute('position',position)
  geometry.setAttribute('uv',uv)
  geometry.setAttribute('normal',normals)
  geometry.setAttribute('across',across)
  geometry.setAttribute('panel',panel)
  geometry.setAttribute('finish',finish)
  const depth = new DepthTexture(1,1)
  depth.minFilter = depth.magFilter = LinearFilter
  depth.compareFunction = LessEqualCompare
  const target = new WebGLRenderTarget(1,1,{depthTexture:depth})
  const shadow = new MeshBasicMaterial({colorWrite:false,side:DoubleSide})
  const unit = new Vector2(), viewport = new Vector2()
  const material = new ShaderMaterial({
    vertexShader, fragmentShader, uniforms:{
      plastic:{value:map}, depthMap:{value:depth}, key:{value:KEY_LIGHT}, focal:{value:unit}, viewport:{value:viewport},
      tile:{value:new Vector2()}, offset:{value:0}, depthFactor:{value:camera.far*camera.near/(camera.far-camera.near)}
    },
    side:DoubleSide, transparent:true, forceSinglePass:true
  })
  const mesh = new Mesh(geometry,material)
  mesh.frustumCulled = false
  scene.add(mesh)
  let last=0, samples=0, slow=0, limit=2
  return {
    draw(parts: Piece[], shot: Shot, j: number) {
      if (!art.naturalWidth || gl.isContextLost()) return
      if (!map.version) {
        map.needsUpdate = true
        material.uniforms.tile.value.set(TILE/art.width,TILE/art.height)
      }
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
      const { right, up, normal, eye, focal } = setCamera(camera,shot)
      // Draw the working joint first. Depth writes then allow just the
      // nearest layer to show through, without stacking interior seams.
      const { opacity, exposure, working } = lighting(parts,right,up,normal,j,eye)
      const list = surfaces(parts,normal,j,eye).reverse()
      if (j) list.sort((a,b)=>Number(working(b.i))-Number(working(a.i)))
      const tangent = new Vector3()
      let cursor = 0
      for (const f of list) {
        const n=f.normal
        tangent.subVectors(f.points[1],f.points[0]).normalize()
        const light=f.points.map(p=>exposure(f.i,p,n))
        for (const index of f.tri ? [0,1,2] : [0,1,2,0,2,3]) {
          const p = f.points[index]
          position.setXYZ(cursor,p.x,p.y,p.z)
          normals.setXYZ(cursor,n.x,n.y,n.z)
          across.setXYZ(cursor,tangent.x,tangent.y,tangent.z)
          finish.setXY(cursor,light[index],opacity[f.i])
          const dx = index === 1 || index === 2 && !f.tri ? f.w : 0
          const dy = index >= 2 ? f.h : 0
          panel.setXYZ(cursor,dx/f.w,dy/f.w,f.inner?0:f.tri?-1:f.h/f.w)
          uv.setXY(cursor,(f.sx+(f.inner?24:dx))/art.width,(f.sy+(f.inner?24:dy))/art.height)
          cursor++
        }
      }
      for (const attr of [position,uv,normals,across,panel,finish]) attr.needsUpdate = true
      geometry.setDrawRange(0,cursor)
      // A small depth prepass is enough for soft, local contact shadows.
      if (limit>1) {
        const density=Math.min(1,720/Math.max(width,height))
        target.setSize(Math.round(width*density),Math.round(height*density))
        unit.set(focal/width,focal/height)
        viewport.set(w,h)
        material.uniforms.offset.value=1.6/(density*focal)
        scene.overrideMaterial=shadow
        renderer.setRenderTarget(target)
        renderer.render(scene,camera)
        renderer.setRenderTarget(null)
        scene.overrideMaterial=null
      } else material.uniforms.offset.value=0
      renderer.render(scene,camera)
      return list
    },
    dispose() {
      map.dispose()
      shadow.dispose()
      target.dispose()
      material.dispose()
      geometry.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
}
