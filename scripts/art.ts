import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { Vector3 as V } from 'three'
import { catalog } from '../src/data/catalog.ts'
import { COLORS, COUNT, frames, vertices } from '../src/model/snake.ts'
import type { Piece } from '../src/model/snake.ts'
import { shape } from '../src/model/pair.ts'
import { basis, bounds, toView, orientation } from '../src/model/view.ts'
import type { View } from '../src/model/view.ts'
import { surfaces, GAP, COLUMN, ROW, TILE } from '../src/view/surface.ts'

const S = TILE
const svg = (w:number,h:number,s:string) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`
function mix(c:string, t:number) {
  const parts = c.slice(1).match(/../g)!.map(x => parseInt(x,16))
  return 'rgb(' + parts.map(v=> Math.round(v*(1-Math.abs(t))+(t>0?255*t:0))).join(',')+')'
}
function tile(i: number, col: number) {
  const base = COLORS[i], key = 'a'+i+col
  const tri = col===0, cap=col===2, h = col===1 ? S*Math.SQRT2 : S
  const outline = (d:number) => {
    const a=S-d,b=h-d, v=S-d*(1+Math.SQRT2)
    return tri ? `M${d} ${d}H${v}L${d} ${v}Z` : `M${d} ${d}H${a}V${b}H${d}Z`
  }
  const stops = (arr: number[]) => arr.map((t,k) => `<stop offset="${k/(arr.length-1)}" stop-color="${mix(base,t)}"/>`).join('')
  const path = (inset:number, fill:string, stroke:string,width:number,opacity=1)=>`<path d="${outline(inset)}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" opacity="${opacity}"/>`
  return `<g id="${key}">
    <defs>
      <linearGradient id="b${key}" x1="0" y1="0" x2="0.78" y2="1">${stops([.46,.04,-.31,.05,-.36])}</linearGradient>
      <linearGradient id="i${key}" x1="0.1" y1="0" x2="0.58" y2="0.9">${stops([.29,.11,0,-.09,.07])}</linearGradient>
      <linearGradient id="l${key}" x1="0" y1="0" x2="0.46" y2="0.87">
        <stop offset="0" stop-color="white" stop-opacity=".31"/><stop offset=".45" stop-color="white" stop-opacity=".025"/>
        <stop offset=".457" stop-color="white" stop-opacity=".15"/><stop offset="1" stop-color="white" stop-opacity="0"/>
      </linearGradient>
    </defs>
    ${path(1,'url(#b'+key+')',mix(base,-.47),2.8)}
    ${path(6,'none','white',2.5,.58)}
    ${path(11,'url(#i'+key+')',mix(base,-.12),1.6)}
    ${path(13,'none','white',2,.22)}
    ${tri ? `<path d="M15 56L54 52 66 62 52 77 15 81Z M56 15L52 54 62 66 77 52 81 15Z" fill="${mix(base,-.19)}" opacity=".29"/>
    <circle cx="61" cy="61" r="16" fill="none" stroke="white" stroke-width="2.5" opacity=".18"/>` : cap ?
    `<circle cx="96" cy="96" r="64" fill="#f3f5ff" stroke="${mix(base,-.25)}" stroke-width="3"/>
    <path d="M57 111L86 74 110 100 135 82" fill="none" stroke="${base}" stroke-width="14" stroke-linejoin="round" stroke-linecap="round"/>` :
    `<g fill="white" stroke="${mix(base,-.4)}" stroke-width="2.5" opacity=".17">
    <circle cx="96" cy="66" r="26"/><circle cx="96" cy="205" r="26"/></g>`}
    ${path(8,'url(#l'+key+')','none',0)}
    <path d="M4 ${tri?S-14:h-7}V7Q4 4 7 4H${tri?S-14:S-8}" stroke="white" stroke-linecap="round" stroke-width="3.1" fill="none" opacity=".83"/>
  </g>`
}
const symbols = COLORS.map((_,i)=>[0,1,2].map(k=>tile(i,k)).join('')).join('')
function texture() {
  const use = COLORS.map((_,i)=>[0,1,2].map(k=>`<use xlink:href="#a${i}${k}" x="${k*COLUMN+GAP}" y="${i*ROW+GAP}"/>`).join('')).join('')
  return Buffer.from(svg(3*COLUMN,6*ROW,'<defs>'+symbols+'</defs>'+use))
}
function thumbnail(p:Piece[],view:View,split=false) {
  const {normal: n} = basis(view)
  // Tilt a flat chain slightly. A head-on view of a layered shape can be
  // deliberate: even a small tilt opens gaps in its silhouette.
  if (p.every(part=>Math.abs(part.enter.dot(n))<.001 && Math.abs(part.leave.dot(n))<.001))
    view=toView(orientation(view).multiply(orientation([1,0,-.105,0,1,.18])))
  const b=bounds(p.flatMap(vertices),view)
  const scale=880/Math.max(b.width,b.height)
  const x=(v:V)=>(b.right.dot(v)-b.x0)*scale+4
  const y=(v:V)=>(b.y1-b.up.dot(v))*scale+4
  let out=''
  for(const f of surfaces(p,b.right,b.up,b.normal)){
    if (split) {
      const tone=f.i<COUNT?'#14ac97':'#ffad38'
      const points=f.points.map(v=>x(v)+','+y(v)).join(' ')
      out+='<polygon points="'+points+'" fill="'+mix(tone,(f.shade-1)*.6)+'" stroke="'+mix(tone,-.4)+'" stroke-width="3" stroke-linejoin="round"/>'
      continue
    }
    const [a,r,,v]=f.points
    const t=f.tri?f.points[2]:v
    const matrix=[(x(r)-x(a))/f.w,(y(r)-y(a))/f.w,(x(t)-x(a))/f.h,(y(t)-y(a))/f.h,x(a),y(a)]
    const shape=f.tri?`M0 0H${f.w}L0 ${f.h}Z`:`M0 0H${f.w}V${f.h}H0Z`
    out+=`<g transform="matrix(${matrix.join(' ')})">
      <path d="${shape}" fill="${COLORS[f.i%6]}" stroke="${mix(COLORS[f.i%6],-.3)}" stroke-width="1.2"/>
      <use xlink:href="#a${f.i%6}${(f.sx-GAP)/COLUMN}"/>
      <path d="${shape}" fill="${f.shade>1?'white':'black'}" opacity="${Math.abs(1-f.shade)}"/>
    </g>`
  }
  return Buffer.from(svg(Math.ceil(b.width*scale+8),Math.ceil(b.height*scale+8),'<defs>'+symbols+'</defs>'+out))
}

await mkdir('public/shapes',{recursive:true})
for (const size of [180,192,512]) {
  const logo=await sharp('public/mark.svg',{density:960}).resize(Math.round(size*.71)).png().toBuffer()
  await sharp({ create: { width:size, height:size, channels:3, background:'#fcfbf7' } })
    .composite([{input:logo,gravity:'center'}]).png()
    .toFile('public/'+(size===180?'apple-touch-icon':'icon-'+size)+'.png')
}
await sharp(texture()).webp({lossless:true}).toFile('public/plastic.webp')
for(const m of catalog) {
  if(!m.moves.length) continue
  const pieces=shape(frames(m.moves).at(-1)!,m.pair)
  await sharp(thumbnail(pieces,m.view)).resize(640,560,{fit:'inside'}).webp({quality:91,alphaQuality:95}).toFile('public/shapes/'+m.id+'.webp')
  if(m.pair) await sharp(thumbnail(pieces,m.view,true)).resize(480,420,{fit:'inside'}).webp({quality:92,alphaQuality:95}).toFile('public/clues/'+m.card+'.webp')
}
