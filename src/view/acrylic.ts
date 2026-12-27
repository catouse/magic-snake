// The mould is shared. Its normals and all the features behind its surface
// move in the same local coordinate system, including during a hinge turn.
export const vertexShader = /* glsl */ `
  // dye.w is the piece index. flags hold joint visibility, the two
  // terminal labels and whether this piece is on the stationary side.
  attribute vec4 dye, flags, frontLight, backLight, plateLight;
  varying vec4 resin, ends;
  varying vec3 P, M, N, viewPoint, localEye;
  varying float light;
  #ifdef BAKED
    uniform sampler2D atlas;
    uniform vec4 grid;
    uniform vec3 key;
    varying vec3 tile;
    varying float shine;
  #endif
  void main() {
    mat4 mv = modelViewMatrix * instanceMatrix;
    P = position;
    M = normal;
    N = mat3(mv) * normal;
    viewPoint = (mv * vec4(position,1.)).xyz;
    localEye = -viewPoint * mat3(mv);
    resin = dye;
    ends = flags;
    // Corner exposure includes shadows from adjacent and folded pieces.
    vec2 uv = vec2(.5) + .707107*vec2(-P.x-P.y,P.x-P.y);
    vec3 bary = vec3(1.-uv.x-uv.y,uv);
    float tri = dot(bary, P.z>0. ? frontLight.xyz : backLight.xyz);
    vec2 row = mix(plateLight.zw,plateLight.xy,P.z+.5);
    float panel = mix(row.x,row.y,P.x*.707107+.5);
    float cap = M.x>0. ? frontLight.w : backLight.w;
    light = mix(mix(cap,panel,max(0.,-M.y)),tri,abs(M.z));
    #ifdef BAKED
      // The compact shell has planar faces. Compute their atlas mapping
      // and soft reflections at the corners once per face.
      float column=0., painted=1.;
      if (abs(M.z)>.7) {
        if (M.z<0.) uv=uv.yx;
      } else if (M.y<0.) {
        column=1.;
        uv=vec2(.5-P.z,.707107+P.x);
      } else {
        column=2.;
        uv=vec2(.5-P.z,.5+(abs(P.x)-P.y)*.707107);
        if (M.x>0.) uv=uv.yx;
        painted=M.x<0.?ends.y:ends.z;
      }
      vec2 coord=vec2(column,mod(resin.w,6.))*grid.xy+grid.z+uv*grid.w;
      tile=vec3(coord/vec2(textureSize(atlas,0)),painted);
      vec3 eye=normalize(-viewPoint);
      float rim=1.-clamp(dot(eye,N),0.,1.);
      shine=light*(.076*pow(max(0.,dot(reflect(-eye,N),key)),7.)+.09*pow(rim,4.));
      light*=.51+.07*N.y+.93*max(0.,dot(N,key)+.18);
    #endif
    gl_Position = projectionMatrix * vec4(viewPoint,1.);
  }
`

// Peel away exactly one surface. The depth comparison uses the same
// camera, grid and vertex positions in both passes.
export const undercoat = /* glsl */ `
  uniform sampler2DShadow depthMap;
  varying vec4 resin;
  varying vec3 N;
  void main(){
    vec2 uv=gl_FragCoord.xy/vec2(textureSize(depthMap,0));
    if (texture(depthMap,vec3(uv,gl_FragCoord.z-.000001))>.5) discard;
    gl_FragColor=vec4(resin.rgb*(.45+.16*N.y+.18*N.z),1.);
  }
`

export const fragmentShader = /* glsl */ `
  uniform sampler2D grain, backgroundLight;
  uniform sampler2DShadow depthMap;
  uniform vec3 key;
  uniform vec2 focal, viewport;
  uniform float offset, depthFactor;
  varying vec4 resin, ends;
  varying vec3 P, M, N, viewPoint, localEye;
  varying float light;
  vec2 screen, unit;
  float bias, zUnit, facing;
  // Test nearby pixels against the plane of the receiver. A continuous
  // slope should not cast a shadow on itself.
  float occlusion(vec2 d) {
    float lift = max(.055,(bias-dot(d,N.xy))/facing);
    return 1.-texture(depthMap,vec3(screen+d*unit,gl_FragCoord.z-lift*zUnit));
  }
  float contactShadow() {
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

  float box(vec2 p, vec2 extent, float radius) {
    vec2 d = abs(p) - extent + radius;
    return length(max(d,0.)) + min(max(d.x,d.y),0.) - radius;
  }
  float mask(float d, float blur) {return 1.-smoothstep(-blur,blur,d);}
  float segment(vec2 p, vec2 a, vec2 b) {
    vec2 v=b-a;
    return length(p-a-v*clamp(dot(p-a,v)/max(.000001,dot(v,v)),0.,1.));
  }

  // A washer behind each of the two joint faces, viewed through the long
  // panel. The shaft projects further into the wedge on the entry side.
  vec3 hub(vec2 p, vec2 slope, float side, vec3 base, vec3 nylon, float frost) {
    vec2 center=vec2(side*.343,0.);
    vec2 washer=center-.276*slope;
    vec2 q=p-washer;
    q.x*=1.24;
    float a=side*(.035+.56*fract(resin.w*.368));
    vec2 v=mat2(cos(a),sin(a),-sin(a),cos(a))*q;
    float nut=box(v,vec2(.178,.195),.047);
    float blur=frost+.019+(side>0.?.018:0.);
    base*=1.-.40*mask(nut-.039,blur+.054);
    float falloff=clamp(.91-.83*q.x*side-.28*length(q),.5,1.);
    base=mix(base,nylon*falloff,(side<0.?.55:.36)*mask(nut,blur));
    vec2 tip=side<0. ? vec2(-.216,0.)-.168*slope : vec2(.287,0.)-.251*slope;
    vec2 axis=tip-washer;
    float len=max(.001,length(axis));
    vec2 dir=axis/len;
    vec2 uv=vec2(dot(p-tip,dir),dot(p-tip,vec2(-dir.y,dir.x)));
    float b=frost+(side<0.?.002:.028);
    if (side<0.) {
      float barrel=segment(p,washer,tip);
      float rib=cos(uv.x*181.+uv.y*(6.+uv.y*93.))*(1.-smoothstep(.008,.026,frost));
      float shade=.31+.069*rib+.21*smoothstep(.01,.095,uv.y)+.086*smoothstep(.055,.102,abs(uv.y));
      base=mix(base,base*shade,mask(barrel-.099,b+.012)*smoothstep(-len-.058,-len-.004,uv.x));
    }
    float cap=length(uv*vec2(1.+len*3.75,1.));
    float end=mask(cap-(side<0.?.11:.081),b);
    base=mix(base,nylon*(1.-1.41*uv.x+.86*uv.y-1.37*cap),end*(side<0.?.93:.51));
    if(side<0.) base+=.104*mask(abs(cap-.097)-.012,b)*smoothstep(-.01,.07,uv.y-uv.x);
    return base;
  }

  vec3 behindPanel(vec2 p, vec2 slope, vec3 base, vec3 dye, float aa) {
    vec3 nylon = .53*dye+.23*sqrt(dye)+.228;
    float frost=aa+.004+.005*length(slope);
    if (ends.y<.5) base=hub(p,slope,-1.,base,nylon,frost);
    if (ends.z<.5) base=hub(p,slope,1.,base,nylon,frost);
    // Four clear locating posts sit much closer to the shell.
    vec2 peg=abs(p+slope*.058)-.342;
    float d=length(peg);
    float r=length(abs(p+slope*.138)-.342);
    base*=1.-.32*mask(r-.048,aa+.024)-.26*mask(abs(d-.049)-.011,aa+.005);
    base+=(.21*dye+.10)*mask(abs(d-.058)-.006,aa+.006)*smoothstep(-.04,.06,peg.y-.4*peg.x);
    base+=(.16*dye+.051)*mask(length(peg+vec2(.015,.013))-.016,aa+.013);
    float notch=box(vec2(p.x,abs(p.y)-.428),vec2(.047,.017),.012);
    return mix(base,dye*.28,mask(notch,aa+.008)*.42);
  }

  vec3 behindTriangle(vec2 p, vec2 slope, vec3 base, vec3 dye, float aa) {
    // Side view of the posts and the circular retaining pin. The pin
    // behind the outer shell shifts with the refracted eye direction.
    vec2 q=p+slope*.134;
    vec2 u=vec2(abs(q.x)-.342,q.y-.098);
    float leg=box(u,vec2(.055,.096),.014);
    vec2 v=p+slope*.072-vec2(0.,.199);
    float pin=length(v);
    float a=mask(leg,.018+aa);
    vec2 core=p+slope*.43-vec2(0.,.31);
    float nut=length(vec2(abs(core.x)-.308,core.y));
    base=base*(1.-.49*mask(nut-.213,.16+aa))+(.34*dye+.018)*mask(nut-.107,.118+aa);
    base*=1.-.27*a;
    base+=mask(abs(leg)-.008,.016+aa)*(.18*dye+.013);
    base+=(.4*dye+.028)*a*smoothstep(-.055,.04,u.x);
    base*=1.-.68*mask(length(v+vec2(-.009,.019))-.079,.012+aa);
    base+=(.58*dye+.04)*mask(pin-.066,aa+.002);
    base+=(.46*dye+.49)*mask(abs(pin-.066)-.006,aa+.001)*(.32+.68*smoothstep(-.04,.05,v.y-v.x));
    base+=.21*mask(length(v-vec2(-.026,.028))-.017,.008+aa);
    return base;
  }

  vec3 cover(vec2 p, vec3 dye, float aa, bool label) {
    float radius=length(p);
    if (label) {
      float mark=min(segment(p,vec2(-.198,.076),vec2(-.052,-.112)),
        min(segment(p,vec2(-.052,-.112),vec2(.073,.021)),segment(p,vec2(.073,.021),vec2(.203,-.073))));
      vec3 ink=mix(vec3(.93,.94,.96),dye*.77,mask(mark-.037,aa));
      return mix(dye*.7,ink,mask(radius-.335,aa));
    }
    return dye*(.45+.26*mask(abs(radius-.325)-.032,aa))+.045*mask(radius-.23,aa);
  }
  // Distance to the first of the five walls in the direction of the
  // refracted view. Short paths at the tips admit more of the fill light.
  float thickness(vec3 d) {
    float z=(.5-sign(d.z)*P.z)/max(.001,abs(d.z));
    float y=P.y/max(.001,-d.y);
    vec2 leg=(.707107-P.y+vec2(P.x,-P.x))/max(vec2(.001),d.y+vec2(-d.x,d.x));
    return min(min(z,y),min(leg.x,leg.y));
  }

  // The polished outer wall refracts the next segment. The inner wall diffuses it
  // over a larger area as the optical path through the wedge gets longer.
  vec4 transmitted(vec3 eye, vec3 n, float path, float rough) {
    vec2 unit=focal*gl_FragCoord.w;
    float pixels=unit.x*float(textureSize(backgroundLight,0).x);
    vec2 bend=refract(-eye,n,.674).xy+eye.xy;
    vec2 uv=gl_FragCoord.xy/viewport+unit*bend*(.019+.21*path);
    // Four overlapping footprints soften the boundary between texels.
    // One large mip sample makes a narrow seam pulse during a slow pan.
    float spread=.042+.080*path+.014*rough;
    float lod=log2(max(1.,pixels*.395*spread));
    vec2 a=unit*.235*spread, b=vec2(a.x,-a.y);
    vec4 rear=.25*(textureLod(backgroundLight,uv+a,lod)+textureLod(backgroundLight,uv-a,lod)
                  +textureLod(backgroundLight,uv+b,lod)+textureLod(backgroundLight,uv-b,lod));
    return vec4((1.-rear.a)*vec3(.95,.97,1.)+rear.rgb,rear.a);
  }

  void main() {
    vec3 eye=normalize(-viewPoint), E=normalize(localEye);
    vec3 n=normalize(N), m=normalize(M);
    vec3 d=refract(-E,m,.674);
    float path=thickness(d);
    float nv=clamp(dot(eye,n),0.,1.);
    vec2 uv=vec2(P.x+P.y*.69,P.z+P.y*.72)+resin.w*.37;
    vec4 fine=texture2D(grain,uv*2.43)-.5;
    vec4 mist=texture2D(grain,uv*.62)-.5;
    float aa=min(.033,.51*length(fwidth(P)));
    float footprint=min(1.,.46*length(fwidth(n)));
    bool side=abs(m.z)>.707107;
    bool panel=!side && m.y<-.38;
    float wall=(.707107-P.y-abs(P.x))*.707107;
    float edge=side?min(wall,P.y):min(.5-abs(P.z),panel?wall:.5-abs((abs(P.x)-P.y)*.707107));
    float bevel=1.-smoothstep(.006,.035,edge);
    float ring=mask(abs(edge-.047)-.008,aa+.002);
    float film=smoothstep(.044,.067,edge);
    float rough=fine.x+.19*mist.x;
    float haze=texture2D(grain,uv*.037+.13).y-.5;
    vec3 dye=pow(resin.rgb,vec3(1.07));
    float nl=dot(key,n);
    float diffuse=max(0.,(nl+.21)/1.21);
    float wrap=.5+.5*n.y;
    vec3 lamp=mix(vec3(.535,.55,.57),vec3(.56,.62,.645),wrap)+vec3(.93,.86,.78)*diffuse;
    float thin=1.-smoothstep(.05,.76,path);
    vec3 base;
    vec3 glow=vec3(0.);
    float scatter=0.;
    if (side || panel) {
      vec2 slope=side?d.xy:d.xz;
      slope/=max(.62,side?abs(d.z):-d.y);
      vec2 q=side?P.xy:P.xz;
      vec4 through=transmitted(eye,n,path,rough);
      vec3 lightIn=through.rgb;
      // The far wall deepens the dye. Corners and retaining ribs collect
      // a narrow, more saturated band of transmitted light.
      float lens=length(q-vec2(0.,side?.235:0.)+.19*slope);
      vec3 tint=mix(dye,dye*dye,.48);
      vec3 cloud=dye*(.52+.38*thin)+.035*sqrt(dye);
      base=cloud+lightIn*(.54+.23*thin)*dye+.006*lightIn;
      base+=.105*dye*(mist.y*.20+haze);
      // At a grazing angle the inner lip shifts below the outer seam.
      vec2 a=q+.068*slope;
      float innerWall=side?min((.707107-a.y-abs(a.x))*.707107,a.y):min(.5-abs(a.y),(.707107-abs(a.x))*.707107);
      float surfaceLight=smoothstep(-.94,.81,nl-.52*q.x+.46*q.y);
      base*=.83+.45*smoothstep(.09,.58,lens);
      float density=smoothstep(.026,.225,innerWall);
      // The pale cyan shell lets the most light through. Near the perimeter
      // the thick double wall masks the colour of the piece underneath.
      float clear=smoothstep(.23,.42,min(dye.g,dye.b));
      float window=(.12+.27*clear)*density*through.a;
      base=mix(base,lightIn*(.26+.71*sqrt(dye))+.20*dye,window);
      base*=.73+.27*smoothstep(.03,.15,innerWall);
      base+=.067*tint*smoothstep(.16,.45,path);
      vec3 inner=side?behindTriangle(q,slope,base,dye,aa):behindPanel(q,slope,base,dye,aa);
      float edgeLight=.47+.42*dot(normalize(q+vec2(.001)),vec2(-.6,.8))+.12*haze;
      base=mix(tint*(.28+.56*edgeLight),inner,film);
      float line=mask(abs(edge-.031)-.01,aa+.002);
      base*=1.-.77*line;
      // Bright inner fillet and displaced coloured lip describe the shell
      // even when the rounded bevel spans less than a display pixel.
      float lip=mask(abs(innerWall-.076)-.008,aa+.007);
      glow+=ring*(.72*dye+.41)*(.36+edgeLight)*(.65+.72*surfaceLight);
      glow+=lip*(.42*sqrt(dye)+.075)*(.45+.62*surfaceLight);
      glow+=.48*tint*mask(abs(innerWall-.099)-.026,aa+.089);
      glow+=tint*(.092+.46*edgeLight)*mask(abs(innerWall-.065)-.008,aa+.024);
      glow+=dye*.164*mask(abs(innerWall-.103)-.004,aa+.065)*edgeLight;
      glow+=mask(abs(edge-.018)-.004,aa+.001)*tint*.35;
      scatter=(.002+.002*wrap+.003*diffuse)*(1.+.35*rough)*film;
    } else {
      vec2 q=vec2(P.z,(abs(P.x)-P.y)*.707107);
      base=cover(q,dye,aa,(m.x<0.?ends.y:ends.z)>.5);
    }
    vec3 body=base*lamp+vec3(scatter);
    body*=1.+(fine.y*.028+mist.z*.009+haze*.018)*film;
    vec3 r=reflect(-eye,n);
    float fresnel=pow(1.-nv,4.);
    vec2 room=r.xy+viewPoint.xy*.076;
    // Broaden subpixel reflections over the curved rim instead of
    // letting a highlight jump from pixel to pixel during a turn.
    float width=mix(.17,.114,bevel)+.38*footprint;
    float cloud=pow(max(0.,dot(r,key)),6.);
    float strip=1.-smoothstep(.04,width,abs(room.y-.38*room.x-.57));
    float fill=1.-smoothstep(.025,width,abs(room.x+.28*room.y-.92));
    float skylight=1.-smoothstep(.01,.47,abs(room.y-.39*room.x+.31));
    float sheen=.033*cloud+.12*strip+.10*fill+.012*skylight;
    vec3 reflection=vec3(.91,.96,1.)*(sheen*(.74+.31*rough)+.09*fresnel);
    float rim=bevel*(1.-.69*footprint);
    reflection+=rim*(.046+1.02*strip+.76*fill+.48*cloud+.28*fresnel);
    reflection+=bevel*(.013+.08*max(nl,0.));
    float glint=mask(abs(edge-.020)-.005,aa+.001);
    reflection+=glint*(.12+.62*max(nl,0.)+.38*strip);
    vec3 rgb=(body*light+(reflection+glow)*(.51+.49*light))*(1.-.59*contactShadow());
    // Coloured rims refract a narrow catchlight. Preserve its white core
    // while keeping the adjacent wall saturated at thumbnail scale.
    float peak=max(rgb.r,max(rgb.g,rgb.b));
    rgb=max(vec3(.0006),rgb*1.22-.09*min(peak,.9));
    rgb=mix(rgb,.68*rgb+vec3(.095,.103,.099),ends.w*.48);
    vec3 high=max(vec3(0.),rgb-.78);
    rgb=min(rgb,vec3(.78))+high/(1.+high*4.55);
    gl_FragColor=vec4(rgb,min(1.,ends.x*(1.+.15*bevel)));
    #include <colorspace_fragment>
  }
`

// On a slow GPU use the finish baked into the offline face atlas.
export const bakedShader = /* glsl */ `
  uniform sampler2D atlas;
  varying vec4 resin, ends;
  varying vec3 tile;
  varying float light, shine;
  void main() {
    vec3 base=mix(resin.rgb*.58,texture2D(atlas,tile.xy).rgb,tile.z);
    vec3 rgb=base*light+shine;
    rgb=mix(rgb,.72*rgb+vec3(.126,.137,.132),ends.w*.61);
    gl_FragColor=vec4(rgb,ends.x);
    #include <colorspace_fragment>
  }
`
