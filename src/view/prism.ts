import { BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 as V } from 'three'
import type { Piece } from '../model/snake.ts'

// One mould for the entire ruler. X runs along the long panel, Y into
// the wedge, Z between the triangles. The axle centres stay on the unit grid.
export function prismMatrix(part:Piece, matrix:Matrix4) {
  const {enter:a,leave:b,center}=part
  const x=new V().addVectors(a,b).multiplyScalar(Math.SQRT1_2)
  const y=new V().subVectors(b,a).multiplyScalar(Math.SQRT1_2)
  return matrix.makeBasis(x,y,new V().crossVectors(a,b)).setPosition(center)
}

export function prismGeometry(coarse=false) {
  // Sweep a round-over along the three edges of the inset right triangle.
  // Each point stays inside the ideal faces used by the folding guides.
  const radius=coarse?0:.015, inset=radius+.002
  const end=Math.SQRT1_2-inset*(1+Math.SQRT2)
  const tip=Math.SQRT1_2-inset*Math.SQRT2
  const outline:number[][]=[]
  function arc(x:number,y:number,start:number,sweep:number) {
    const steps=coarse?1:sweep*2
    for (let i=0;i<=steps;i++) {
      const a=(start+sweep*i/steps)*Math.PI/4
      outline.push([x,y,Math.cos(a),Math.sin(a)])
    }
  }
  arc(-end,inset,3,3)
  const right=outline.length
  arc(end,inset,-2,3)
  const top=outline.length
  arc(0,tip,1,2)
  const positions:number[]=[], normals:number[]=[], indices:number[]=[]
  const count=outline.length
  // Sweep from the back triangle to the front. The two equators form
  // the flat panels. At each pole all the samples of an arc coincide.
  const rings=coarse ? [-3,0,0,3] : [-3,-2,-1,0,0,1,2,3]
  rings.forEach((k,row)=>{
    const t=k*Math.PI/6, r=Math.cos(t), z=Math.sin(t)
    const offset=(row<rings.length/2?-1:1)*(.5-inset)
    for (const [x,y,u,v] of outline) {
      positions.push(x+radius*u*r,y+radius*v*r,offset+radius*z)
      normals.push(u*r,v*r,z)
    }
    if (!row || (coarse && row!==2)) return
    const prev=(row-1)*count
    for (let i=0;i<count;i++) {
      const a=prev+i,b=prev+(i+1)%count
      const edge=i===right-1 || i===top-1 || i===count-1
      if (coarse && !edge) continue
      if (row>1 || edge) indices.push(a,b,a+count)
      if (row<rings.length-1 || edge) indices.push(a+count,b,b+count)
    }
  })
  const last=count*(rings.length-1)
  indices.push(0,top,right,last,last+right,last+top)
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('normal',new Float32BufferAttribute(normals,3))
  geometry.setIndex(indices)
  return geometry
}
