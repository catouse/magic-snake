import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { Vector3 as V } from 'three'
import { catalog } from '../src/data/catalog.ts'
import { COLORS, COUNT, frames, vertices } from '../src/model/snake.ts'
import type { Piece } from '../src/model/snake.ts'
import { shape } from '../src/model/pair.ts'
import { bounds, displayView } from '../src/model/view.ts'
import type { View } from '../src/model/view.ts'
import { lighting } from '../src/view/light.ts'
import { surfaces, GAP, COLUMN, ROW, TILE } from '../src/view/surface.ts'

const S = TILE
const svg = (w:number,h:number,s:string) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`
function mix(c:string, t:number) {
  const parts = c.slice(1).match(/../g)!.map(x => parseInt(x,16))
  return 'rgb(' + parts.map(v=> Math.round(v*(1-Math.abs(t))+(t>0?255*t:0))).join(',')+')'
}
function tile(i:number,col:number) {
  const base=COLORS[i], key='a'+i+col
  const tri=col===0, cap=col===2, h=col===1?S*Math.SQRT2:S
  const outline=(d:number)=>{
    const a=S-d,b=h-d,v=S-d*(1+Math.SQRT2)
    return tri?`M${d} ${d}H${v}L${d} ${v}Z`:`M${d} ${d}H${a}V${b}H${d}Z`
  }
  const line=(d:number,fill:string,stroke:string,width:number,opacity=1)=>
    `<path d="${outline(d)}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" opacity="${opacity}"/>`
  const stops=(arr:number[])=>arr.map((t,k)=>`<stop offset="${k/(arr.length-1)}" stop-color="${mix(base,t)}"/>`).join('')
  const joint=(y:number)=>`
    <g transform="translate(96 ${y})">
      <rect x="-34" y="-36" width="68" height="72" rx="14" fill="white" opacity=".085" transform="rotate(9)"/>
      <ellipse rx="32" ry="37" fill="url(#pin${key})"/>
      ${[-61,61].map(x=>`<circle cx="${x}" r="11" fill="${mix(base,-.45)}" stroke="white" stroke-width="2" opacity=".21"/>`).join('')}
    </g>`
  return `<g id="${key}">
    <defs>
      <radialGradient id="i${key}" cx="${tri?'36%':'49%'}" cy="${tri?'39%':'50%'}" r="${tri?'54%':'69%'}">
        ${stops([.12,.065,0,-.06,-.18])}
      </radialGradient>
      <radialGradient id="pin${key}" fx="46%" fy="41%">
        <stop offset="0" stop-color="white" stop-opacity=".32"/>
        <stop offset=".38" stop-color="white" stop-opacity=".22"/>
        <stop offset=".59" stop-color="${mix(base,-.49)}" stop-opacity=".33"/>
        <stop offset="1" stop-color="${base}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    ${line(0,mix(base,-.28),mix(base,-.46),3)}
    ${line(6,base,mix(base,.36),2)}
    ${line(11,`url(#i${key})`,mix(base,-.26),3)}
    ${tri?`<g transform="translate(96 96) rotate(-45)">
      <path d="M-11 -6V-40H11V-6 M-74 -6V-46H-61V-6 M61 -6V-46H74V-6" transform="translate(0,-9)" fill="white" opacity=".18"/>
      <path d="M-6 -19V-42H6V-19" fill="${mix(base,-.3)}" opacity=".15"/>
    </g>`:cap?`
    <circle cx="96" cy="96" r="64" fill="#f3f5ff" stroke="${mix(base,-.25)}" stroke-width="3"/>
    <path d="M57 111L86 74 110 100 135 82" fill="none" stroke="${base}" stroke-width="14" stroke-linejoin="round" stroke-linecap="round"/>`:
    joint(h*.258)+joint(h*.742)}
    ${line(14,'none','white',1.5,.13)}
  </g>`
}
const symbols = COLORS.map((_,i)=>[0,1,2].map(k=>tile(i,k)).join('')).join('')
function texture() {
  const use = COLORS.map((_,i)=>[0,1,2].map(k=>`<use xlink:href="#a${i}${k}" x="${k*COLUMN+GAP}" y="${i*ROW+GAP}"/>`).join('')).join('')
  return Buffer.from(svg(3*COLUMN,6*ROW,'<defs>'+symbols+'</defs>'+use))
}
function thumbnail(p:Piece[],view:View,split=false) {
  view=displayView(p,view)
  const b=bounds(p.flatMap(vertices),view)
  const scale=880/Math.max(b.width,b.height)
  const x=(v:V)=>(b.right.dot(v)-b.x0)*scale+4
  const y=(v:V)=>(b.y1-b.up.dot(v))*scale+4
  const {shade}=lighting(p,b.right,b.up,b.normal)
  let out=''
  for(const f of surfaces(p,b.normal)){
    if (split) {
      // Keep the two-colour assembly key independent of the plastic finish.
      const tint=.96+f.normal.dot(b.up)*.13-f.normal.dot(b.right)*.09
      const tone=f.i<COUNT?'#14ac97':'#ffad38'
      const points=f.points.map(v=>x(v)+','+y(v)).join(' ')
      out+='<polygon points="'+points+'" fill="'+mix(tone,(tint-1)*.6)+'" stroke="'+mix(tone,-.4)+'" stroke-width="3" stroke-linejoin="round"/>'
      continue
    }
    const value=shade(f)
    const [a,r,,v]=f.points
    const t=f.tri?f.points[2]:v
    const matrix=[(x(r)-x(a))/f.w,(y(r)-y(a))/f.w,(x(t)-x(a))/f.h,(y(t)-y(a))/f.h,x(a),y(a)]
    const shape=f.tri?`M0 0H${f.w}L0 ${f.h}Z`:`M0 0H${f.w}V${f.h}H0Z`
    out+=`<g transform="matrix(${matrix.join(' ')})">
      <path d="${shape}" fill="${COLORS[f.i%6]}" stroke="${mix(COLORS[f.i%6],-.3)}" stroke-width="1.2"/>
      <use xlink:href="#a${f.i%6}${(f.sx-GAP)/COLUMN}"/>
      <path d="${shape}" fill="${value>1?'white':'black'}" opacity="${Math.abs(1-value)}"/>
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
