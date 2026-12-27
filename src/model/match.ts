import { Matrix4, Vector3 as V } from 'three'
import { geometry } from './snake.ts'
import type { Piece, Pose } from './snake.ts'

// Only proper rotations of the snap grid. Reflecting an asymmetric model
// can give it the same silhouette without making it the same solid.
const axes=[new V(1,0,0),new V(0,1,0),new V(0,0,1)]
const identity=new Matrix4()
const directions=axes.concat(axes.map(a=>a.clone().negate()))
const rotations=directions.flatMap(x=>directions.filter(y=>!x.dot(y)).map(y=>
  new Matrix4().makeBasis(x,y,new V().crossVectors(x,y))))

// On each occupied unit cube, leave - enter points into the filled half.
// Two complementary wedges fill the cube regardless of the internal seam.
// Centers and half-plane normals remain exact integers after every click.
function cells(parts: Piece[]) {
  const cubes=new Map<string,{center:V, inside:V}>()
  for(const {center,enter,leave} of parts){
    const key=center.toArray().join(',')
    const other=cubes.get(key)
    if(other) other.inside.setScalar(0)
    else cubes.set(key,{center,inside:leave.clone().sub(enter)})
  }
  return [...cubes.values()]
}

function placement(cubes: ReturnType<typeof cells>, rotation: Matrix4) {
  const origin=new V(Infinity,Infinity,Infinity)
  const rotated=cubes.map(({center,inside})=>{
    const p=center.clone().applyMatrix4(rotation)
    origin.min(p)
    return {p,normal:inside.clone().applyMatrix4(rotation)}
  })
  const key=rotated.map(({p,normal})=>p.sub(origin).toArray().join(',')+'|'+normal.toArray().join(',')).sort().join(';')
  return {origin,key}
}

// Index the goal once. Each legal quarter-turn needs just one lookup.
// Return the actual pieces in the goal frame, retaining their colours and
// endpoint order for the success view and for the two-ruler assembly.
export function targetShape(target: Pose) {
  const reference=cells(geometry(target))
  const alignments=new Map<string,Matrix4>()
  for(const rotation of rotations) {
    const {key,origin}=placement(reference,rotation)
    if(!alignments.has(key)) alignments.set(key,rotation.clone().setPosition(origin.negate()).invert())
  }
  return (pose: Pose):Piece[] | undefined=>{
    if(pose.length!==target.length) return
    const pieces=geometry(pose)
    const cubes=cells(pieces)
    if(cubes.length!==reference.length) return
    const {key,origin}=placement(cubes,identity)
    const align=alignments.get(key)
    if(!align) return
    // Neighbouring wedges share axis vectors. Transform a copy of each
    // direction so a shared axis isn't rotated a second time.
    return pieces.map(({center,enter,leave})=>({
      center:center.sub(origin).applyMatrix4(align),
      enter:enter.clone().transformDirection(align),
      leave:leave.clone().transformDirection(align)
    }))
  }
}
